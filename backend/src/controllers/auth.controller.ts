import { Request, Response } from 'express';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import argon2 from 'argon2';
import { z } from 'zod';
import { generateSecret, generateURI, verify } from 'otplib';
import prisma from '../prisma.js';
import { config } from '../config.js';
import { logActivity } from '../utils/audit.js';
import {
  parse,
  emailSchema,
  hexSchema,
  uuidSchema,
  encryptedPayloadSchema,
  clientInfo,
  isExtensionClient,
} from '../utils/validation.js';

// Sessions end 30 days after login, however often the refresh token is rotated.
export const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export interface TokenPayload {
  userId: string;
  sessionId: string;
  tokenVersion: number;
}

// Generate JWT tokens
export const generateTokens = (userId: string, sessionId: string, tokenVersion: number) => {
  const accessToken = jwt.sign(
    { userId, sessionId, tokenVersion },
    config.jwtSecret,
    { expiresIn: '15m', algorithm: 'HS256' }
  );

  const refreshToken = jwt.sign(
    { userId, sessionId, tokenVersion },
    config.refreshJwtSecret,
    { expiresIn: '7d', algorithm: 'HS256' }
  );

  return { accessToken, refreshToken };
};

// Set token cookies
export const setCookies = (res: Response, accessToken: string, refreshToken: string) => {
  res.cookie('accessToken', accessToken, {
    httpOnly: true,
    secure: config.isProduction,
    sameSite: 'strict',
    maxAge: 15 * 60 * 1000, // 15 mins
  });

  res.cookie('refreshToken', refreshToken, {
    httpOnly: true,
    secure: config.isProduction,
    sameSite: 'strict',
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
  });
};

export const clearAuthCookies = (res: Response) => {
  res.clearCookie('accessToken');
  res.clearCookie('refreshToken');
};

export const isSessionExpired = (createdAt: Date) =>
  Date.now() - createdAt.getTime() > SESSION_MAX_AGE_MS;

// Key used only for fake salts, derived from the JWT secret so the JWT signing
// key itself is never used for anything but JWTs.
const fakeSaltKey = crypto
  .createHmac('sha256', config.jwtSecret)
  .update('nexlock:fake-salt-key')
  .digest();

// Precomputed hash so failed logins for unknown emails cost the same as real ones
const dummyHashPromise = argon2.hash(crypto.randomBytes(32).toString('hex'), {
  type: argon2.argon2id,
});

const totpCodeSchema = z.string().regex(/^\d{6}$/, 'Expected a 6-digit code');
const authHashSchema = hexSchema(64); // HMAC-SHA256 output from the client

// Returns the code's TOTP time step if it is valid, otherwise null
const verifyTotp = async (code: string, secret: string): Promise<number | null> => {
  const result = await verify({ token: code, secret });
  // verify() is typed for both HOTP and TOTP; only the TOTP result has timeStep
  if (!result.valid || !('timeStep' in result) || typeof result.timeStep !== 'number') return null;
  return result.timeStep;
};

// Accept each time step at most once per user, so an intercepted code cannot be
// reused within its 30-second window. The conditional update makes this atomic.
const consumeTotpStep = async (userId: string, timeStep: number): Promise<boolean> => {
  const updated = await prisma.user.updateMany({
    where: {
      id: userId,
      OR: [{ lastTotpStep: null }, { lastTotpStep: { lt: timeStep } }],
    },
    data: { lastTotpStep: timeStep },
  });
  return updated.count === 1;
};

// Everything the client needs after authenticating. privateKeyEnc is encrypted
// client-side with the user's EK; the server cannot read it.
export const authResponse = (user: {
  id: string;
  email: string;
  isTwoFactorEnabled: boolean;
  protectedSVK: string;
  publicKey: string | null;
  privateKeyEnc: string | null;
}) => ({
  user: {
    id: user.id,
    email: user.email,
    isTwoFactorEnabled: user.isTwoFactorEnabled,
    publicKey: user.publicKey,
    privateKeyEnc: user.privateKeyEnc,
  },
  protectedSVK: user.protectedSVK,
});

// Web app: tokens go into httpOnly cookies. Extension: they are returned in
// the response body instead (see isExtensionClient), and no cookie is set.
const deliverTokens = (req: Request, res: Response, accessToken: string, refreshToken: string) => {
  if (isExtensionClient(req)) return { accessToken, refreshToken };
  setCookies(res, accessToken, refreshToken);
  return {};
};

const createSessionAndSetCookies = async (req: Request, res: Response, userId: string) => {
  const { userAgent, ip } = clientInfo(req);
  const session = await prisma.session.create({
    data: {
      userId,
      // Shown in Settings -> Device sessions, so the extension is recognisable there
      deviceName: isExtensionClient(req) ? `NexLock extension · ${userAgent}`.slice(0, 512) : userAgent,
      ipAddress: ip,
    },
  });

  const { accessToken, refreshToken } = generateTokens(userId, session.id, session.tokenVersion);
  const tokens = deliverTokens(req, res, accessToken, refreshToken);
  return { session, tokens };
};

export const getSalt = async (req: Request, res: Response) => {
  try {
    const email = parse(res, emailSchema, req.query.email);
    if (!email) return;

    const user = await prisma.user.findUnique({
      where: { email },
    });

    if (user) {
      return res.json({ salt: user.userSalt });
    }

    // Deterministic fake salt, in the same format as a real one, so the response
    // does not reveal whether the email is registered.
    const fakeSalt = crypto
      .createHmac('sha256', fakeSaltKey)
      .update(email)
      .digest('hex')
      .substring(0, 32);
    return res.json({ salt: fakeSalt });
  } catch (error) {
    console.error('Get salt error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

const registerSchema = z.object({
  email: emailSchema,
  userSalt: hexSchema(32),
  passwordHash: authHashSchema,
  protectedSVK: encryptedPayloadSchema(1024),
});

export const register = async (req: Request, res: Response) => {
  try {
    const body = parse(res, registerSchema, req.body);
    if (!body) return;

    // Check if user already exists
    const existingUser = await prisma.user.findUnique({
      where: { email: body.email },
    });

    if (existingUser) {
      return res.status(409).json({ error: 'Email is already registered' });
    }

    // Double hash the password hash (AH) on the server side using Argon2
    const serverPasswordHash = await argon2.hash(body.passwordHash, {
      type: argon2.argon2id,
    });

    // Create user
    const user = await prisma.user.create({
      data: {
        email: body.email,
        userSalt: body.userSalt,
        passwordHash: serverPasswordHash,
        protectedSVK: body.protectedSVK,
      },
    });

    await createSessionAndSetCookies(req, res, user.id);
    await logActivity(user.id, 'REGISTER', `Account created from ${clientInfo(req).ip}`);

    return res.status(201).json(authResponse(user));
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

const loginSchema = z.object({
  email: emailSchema,
  passwordHash: authHashSchema,
  twoFactorCode: totpCodeSchema.optional(),
});

export const login = async (req: Request, res: Response) => {
  try {
    const body = parse(res, loginSchema, req.body);
    if (!body) return;

    const user = await prisma.user.findUnique({
      where: { email: body.email },
    });

    if (!user) {
      // Timing consistency for failed login
      await argon2.verify(await dummyHashPromise, body.passwordHash);
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    // Verify password hash
    const isValid = await argon2.verify(user.passwordHash, body.passwordHash);
    if (!isValid) {
      await logActivity(user.id, 'LOGIN_FAILED', `Wrong master password from ${clientInfo(req).ip}`);
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    // Check 2FA
    if (user.isTwoFactorEnabled) {
      if (!body.twoFactorCode) {
        return res.json({ requires2Factor: true });
      }

      if (!user.twoFactorSecret) {
        return res.status(500).json({ error: '2FA configured but secret missing' });
      }

      const timeStep = await verifyTotp(body.twoFactorCode, user.twoFactorSecret);
      if (timeStep === null) {
        await logActivity(user.id, 'LOGIN_2FA_FAILED', `Invalid 2FA code from ${clientInfo(req).ip}`);
        return res.status(401).json({ error: 'Invalid 2FA code' });
      }

      if (!(await consumeTotpStep(user.id, timeStep))) {
        await logActivity(user.id, 'LOGIN_2FA_REPLAY', `Reused 2FA code from ${clientInfo(req).ip}`);
        return res.status(401).json({ error: 'This 2FA code was already used. Wait for the next code.' });
      }
    }

    const { session, tokens } = await createSessionAndSetCookies(req, res, user.id);
    const via = isExtensionClient(req) ? ' from the browser extension' : '';
    await logActivity(user.id, 'LOGIN', `Password login${via}. Session ID: ${session.id}`);

    return res.json({ ...authResponse(user), ...tokens });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

export const refresh = async (req: Request, res: Response) => {
  try {
    // The extension sends its refresh token in the body; the web app uses the cookie
    const refreshTokenVal = isExtensionClient(req)
      ? (typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : undefined)
      : req.cookies.refreshToken;
    if (!refreshTokenVal) {
      return res.status(401).json({ error: 'Refresh token required' });
    }

    let decoded: TokenPayload;
    try {
      decoded = jwt.verify(refreshTokenVal, config.refreshJwtSecret, {
        algorithms: ['HS256'],
      }) as TokenPayload;
    } catch (err) {
      clearAuthCookies(res);
      return res.status(401).json({ error: 'Invalid or expired refresh token' });
    }

    // Check active session
    const session = await prisma.session.findUnique({
      where: { id: decoded.sessionId },
      include: { user: true },
    });

    if (!session || session.userId !== decoded.userId) {
      clearAuthCookies(res);
      return res.status(401).json({ error: 'Session invalidated' });
    }

    if (isSessionExpired(session.createdAt)) {
      await prisma.session.delete({ where: { id: session.id } });
      clearAuthCookies(res);
      return res.status(401).json({ error: 'Session expired. Please log in again.' });
    }

    // Rotate: each refresh token works once. The update only succeeds if the
    // presented token carries the current version, so two uses of the same
    // token cannot both succeed.
    const rotated = await prisma.session.updateMany({
      where: { id: session.id, tokenVersion: decoded.tokenVersion },
      data: { tokenVersion: { increment: 1 }, lastActive: new Date() },
    });

    if (rotated.count === 0) {
      // An already-used refresh token was presented: it was probably stolen.
      // Revoke the whole session so neither the thief nor the victim can keep using it.
      await prisma.session.deleteMany({ where: { id: session.id } });
      await logActivity(
        session.userId,
        'REFRESH_TOKEN_REUSE',
        `Reused refresh token detected from ${clientInfo(req).ip}; session ${session.id} revoked`
      );
      clearAuthCookies(res);
      return res.status(401).json({ error: 'Session invalidated' });
    }

    const { accessToken, refreshToken } = generateTokens(
      session.userId,
      session.id,
      decoded.tokenVersion + 1
    );
    const tokens = deliverTokens(req, res, accessToken, refreshToken);

    return res.json({ ...authResponse(session.user), ...tokens });
  } catch (error) {
    console.error('Refresh error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

// Current account state for an authenticated session. Lets the client restore
// a session on page load without spending a refresh token.
export const me = async (req: Request, res: Response) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user) return res.status(404).json({ error: 'User not found' });
    return res.json(authResponse(user));
  } catch (error) {
    console.error('Me error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

export const logout = async (req: Request, res: Response) => {
  try {
    const sessionId = req.sessionId;
    if (sessionId) {
      // Remove session from DB
      await prisma.session.deleteMany({
        where: { id: sessionId },
      });
    }

    if (req.user) {
      await logActivity(req.user.id, 'LOGOUT', `Session ID: ${sessionId}`);
    }

    clearAuthCookies(res);
    return res.json({ success: true, message: 'Logged out successfully' });
  } catch (error) {
    console.error('Logout error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

export const setup2FA = async (req: Request, res: Response) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) return res.status(404).json({ error: 'User not found' });

    // Never replace the secret of an active 2FA setup: that would lock the user
    // out of their authenticator and hand the new secret to whoever called this.
    if (user.isTwoFactorEnabled) {
      return res.status(409).json({ error: '2FA is already enabled. Disable it first to set it up again.' });
    }

    // Generate secret
    const secret = generateSecret();
    const otpauthUrl = generateURI({ issuer: 'NexLock', label: user.email, secret });

    // Save temporary secret (we will only activate 2FA when verified)
    await prisma.user.update({
      where: { id: userId },
      data: { twoFactorSecret: secret },
    });

    res.json({ secret, otpauthUrl });
  } catch (error) {
    console.error('Setup 2FA error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

export const verifyAndEnable2FA = async (req: Request, res: Response) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });

    const body = parse(res, z.object({ code: totpCodeSchema }), req.body);
    if (!body) return;

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.twoFactorSecret) {
      return res.status(400).json({ error: '2FA has not been setup yet' });
    }

    if (user.isTwoFactorEnabled) {
      return res.status(409).json({ error: '2FA is already enabled' });
    }

    const timeStep = await verifyTotp(body.code, user.twoFactorSecret);
    if (timeStep === null) {
      return res.status(400).json({ error: 'Invalid verification code' });
    }

    // Enable 2FA, recording the step so this setup code cannot also be used to log in
    await prisma.user.update({
      where: { id: userId },
      data: { isTwoFactorEnabled: true, lastTotpStep: timeStep },
    });

    await logActivity(userId, '2FA_ENABLED', 'Two-factor authentication enabled');
    res.json({ success: true, message: '2FA enabled successfully' });
  } catch (error) {
    console.error('Verify 2FA error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

export const disable2FA = async (req: Request, res: Response) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });

    // Verify password (AH) before disabling
    const body = parse(res, z.object({ passwordHash: authHashSchema }), req.body);
    if (!body) return;

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) return res.status(404).json({ error: 'User not found' });

    const isValid = await argon2.verify(user.passwordHash, body.passwordHash);
    if (!isValid) {
      await logActivity(userId, '2FA_DISABLE_FAILED', `Wrong master password from ${clientInfo(req).ip}`);
      return res.status(401).json({ error: 'Invalid master password' });
    }

    await prisma.user.update({
      where: { id: userId },
      data: {
        isTwoFactorEnabled: false,
        twoFactorSecret: null,
        lastTotpStep: null,
      },
    });

    await logActivity(userId, '2FA_DISABLED', 'Two-factor authentication disabled');
    res.json({ success: true, message: '2FA disabled successfully' });
  } catch (error) {
    console.error('Disable 2FA error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

export const getSessions = async (req: Request, res: Response) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });

    const sessions = await prisma.session.findMany({
      where: { userId },
      orderBy: { lastActive: 'desc' },
      select: {
        id: true,
        deviceName: true,
        ipAddress: true,
        lastActive: true,
        createdAt: true,
      },
    });

    // Mark current session
    const currentSessionId = req.sessionId;
    const formattedSessions = sessions.map(s => ({
      ...s,
      isCurrent: s.id === currentSessionId,
    }));

    res.json(formattedSessions);
  } catch (error) {
    console.error('Get sessions error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

export const revokeSession = async (req: Request, res: Response) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });

    const sessionId = parse(res, uuidSchema, req.params.sessionId);
    if (!sessionId) return;

    // Delete only if the session belongs to the caller
    const deleted = await prisma.session.deleteMany({
      where: { id: sessionId, userId },
    });

    if (deleted.count === 0) {
      return res.status(404).json({ error: 'Session not found' });
    }

    // If revoking current session, clear cookies too
    if (sessionId === req.sessionId) {
      clearAuthCookies(res);
    }

    await logActivity(userId, 'SESSION_REVOKED', `Session ID: ${sessionId}`);
    res.json({ success: true, message: 'Session revoked successfully' });
  } catch (error) {
    console.error('Revoke session error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};
