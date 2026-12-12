import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import prisma from '../prisma.js';
import { config } from '../config.js';
import { TokenPayload, clearAuthCookies, isSessionExpired } from '../controllers/auth.controller.js';

// Write lastActive at most this often, instead of on every request
const LAST_ACTIVE_WRITE_INTERVAL_MS = 5 * 60 * 1000;

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        email: string;
      };
      sessionId?: string;
    }
  }
}

export const authenticate = async (req: Request, res: Response, next: NextFunction) => {
  try {
    // Web app: httpOnly cookie. Browser extension: Authorization header (a
    // browser never attaches this header by itself, so it cannot be used for CSRF).
    const bearer = /^Bearer (\S+)$/.exec(req.headers.authorization || '')?.[1];
    const accessToken = req.cookies.accessToken || bearer;

    if (!accessToken) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    let decoded: TokenPayload;

    try {
      decoded = jwt.verify(accessToken, config.jwtSecret, { algorithms: ['HS256'] }) as TokenPayload;
    } catch (err) {
      return res.status(401).json({ error: 'Invalid or expired access token' });
    }

    // Verify session still exists and tokenVersion matches
    const session = await prisma.session.findUnique({
      where: { id: decoded.sessionId },
      include: { user: true },
    });

    if (
      !session ||
      session.userId !== decoded.userId ||
      session.tokenVersion !== decoded.tokenVersion
    ) {
      // Clear cookies if invalid
      clearAuthCookies(res);
      return res.status(401).json({ error: 'Session expired or invalidated' });
    }

    if (isSessionExpired(session.createdAt)) {
      await prisma.session.deleteMany({ where: { id: session.id } });
      clearAuthCookies(res);
      return res.status(401).json({ error: 'Session expired. Please log in again.' });
    }

    // Update last active
    if (Date.now() - session.lastActive.getTime() > LAST_ACTIVE_WRITE_INTERVAL_MS) {
      await prisma.session.update({
        where: { id: session.id },
        data: { lastActive: new Date() },
      });
    }

    req.user = {
      id: session.user.id,
      email: session.user.email,
    };
    req.sessionId = session.id;

    next();
  } catch (error) {
    console.error('Auth middleware error:', error);
    res.status(500).json({ error: 'Internal server error during authentication' });
  }
};
