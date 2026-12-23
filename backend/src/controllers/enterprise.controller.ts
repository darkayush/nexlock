import { Request, Response } from 'express';
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import { z } from 'zod';
import prisma from '../prisma.js';
import { config } from '../config.js';
import { logActivity } from '../utils/audit.js';
import { parse, emailSchema, uuidSchema, base64Schema, encryptedPayloadSchema } from '../utils/validation.js';
// Reuse the auth controller's token helpers so biometric sessions get the same
// secrets and payload shape as password logins (and /auth/refresh accepts them).
import { generateTokens, setCookies as setTokenCookies, authResponse } from './auth.controller.js';

// WebAuthn relying-party settings. The expected origin is the frontend that
// calls navigator.credentials; the RP ID is that origin's hostname by default.
const getExpectedOrigin = () => config.frontendUrl;
const getRpId = () => config.webauthnRpId;
const RP_NAME = 'NexLock Vault';

// Roles an OWNER or ADMIN can grant. OWNER is only ever set when an org is created.
const INVITABLE_ROLES = ['ADMIN', 'MEMBER'] as const;

// Emergency access states:
//   PENDING   -> REQUESTED (trustee asks)
//   REQUESTED -> APPROVED  (grantor approves early, or wait period elapses)
//   any       -> REVOKED   (grantor revokes; terminal, wrapped key deleted)
const EMERGENCY_MAX_WAIT_HOURS = 30 * 24;

// Never send the wrapped vault key in list responses: it is released only by
// retrieveEmergencySVK, after approval or the wait period.
const emergencyPublicFields = {
  id: true,
  grantorId: true,
  trusteeId: true,
  waitHours: true,
  status: true,
  requestedAt: true,
  createdAt: true,
} as const;

const rsaPublicKeySchema = base64Schema(4096);
const rsaCiphertextSchema = base64Schema(2048);

// Server-side, single-use WebAuthn challenges, stored in the database so they
// work across restarts and multiple backend instances. A challenge is deleted
// as it is read, so a captured assertion cannot be replayed against a new request.
const CHALLENGE_TTL_MS = 5 * 60 * 1000;

const saveChallenge = async (key: string, challenge: string) => {
  const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS);
  await prisma.webAuthnChallenge.upsert({
    where: { key },
    create: { key, challenge, expiresAt },
    update: { challenge, expiresAt },
  });
  // Opportunistic cleanup of abandoned ceremonies
  await prisma.webAuthnChallenge.deleteMany({ where: { expiresAt: { lt: new Date() } } });
};

const takeChallenge = async (key: string): Promise<string | null> => {
  // deleteMany + findFirst would race; a delete that returns the row is atomic
  const entry = await prisma.webAuthnChallenge.delete({ where: { key } }).catch(() => null);
  if (!entry || entry.expiresAt.getTime() < Date.now()) return null;
  return entry.challenge;
};

/* =========================================================================
   1. KEY EXCHANGE & SECURE SHARING
   ========================================================================= */

// Update user's asymmetric exchange keys
export const setUserKeys = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const body = parse(
      res,
      z.object({
        publicKey: rsaPublicKeySchema,
        privateKeyEnc: encryptedPayloadSchema(16 * 1024),
      }),
      req.body
    );
    if (!body) return;

    const existing = await prisma.user.findUnique({
      where: { id: userId },
      select: { publicKey: true },
    });

    // Keys are set once. Silently replacing a public key would let a hijacked
    // session redirect future shares, and would orphan keys already wrapped to it.
    if (existing?.publicKey) {
      return res.status(409).json({ error: 'Sharing keys are already initialized for this account' });
    }

    await prisma.user.update({
      where: { id: userId },
      data: { publicKey: body.publicKey, privateKeyEnc: body.privateKeyEnc },
    });

    await logActivity(userId, 'KEYS_UPDATED', 'Asymmetric encryption keypair initialized');
    res.json({ message: 'Keys updated successfully' });
  } catch (error) {
    console.error('setUserKeys error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};
// Get user public key by email (for client-side encryption of shared items)
export const getUserPublicKey = async (req: Request, res: Response) => {
  try {
    const email = parse(res, emailSchema, req.params.email);
    if (!email) return;

    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, publicKey: true },
    });

    if (!user || !user.publicKey) {
      return res.status(404).json({ error: 'User does not have sharing keys initialized' });
    }

    res.json(user);
  } catch (error) {
    console.error('getUserPublicKey error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};
/* =========================================================================
   2. TEAM & ORGANIZATION VAULTS
   ========================================================================= */

// Create Organization
export const createOrganization = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const body = parse(
      res,
      z.object({
        name: z.string().trim().min(1).max(100),
        encryptedOrgKey: rsaCiphertextSchema,
      }),
      req.body
    );
    if (!body) return;
    const { name, encryptedOrgKey } = body;

    // Run in a transaction
    const org = await prisma.$transaction(async (tx) => {
      const newOrg = await tx.organization.create({
        data: { name },
      });

      await tx.organizationMember.create({
        data: {
          orgId: newOrg.id,
          userId,
          role: 'OWNER',
          encryptedOrgKey,
        },
      });

      return newOrg;
    });

    await logActivity(userId, 'ORG_CREATE', `Created organization: ${name}`);
    res.status(201).json(org);
  } catch (error) {
    console.error('createOrganization error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

// List user's organizations
export const listOrganizations = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const memberships = await prisma.organizationMember.findMany({
      where: { userId },
      include: {
        organization: {
          include: {
            members: {
              select: {
                id: true,
                role: true,
                user: { select: { email: true } },
              },
            },
          },
        },
      },
    });
    res.json(memberships);
  } catch (error) {
    console.error('listOrganizations error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

// Add / Invite member to Organization
export const inviteOrgMember = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const orgId = parse(res, uuidSchema, req.params.orgId);
    if (!orgId) return;

    const body = parse(
      res,
      z.object({
        email: emailSchema,
        role: z.enum(INVITABLE_ROLES),
        encryptedOrgKey: rsaCiphertextSchema,
      }),
      req.body
    );
    if (!body) return;
    const { email, role, encryptedOrgKey } = body;

    // Verify caller is Owner or Admin in the org
    const callerMember = await prisma.organizationMember.findFirst({
      where: { orgId, userId, role: { in: ['OWNER', 'ADMIN'] } },
    });

    if (!callerMember) {
      return res.status(403).json({ error: 'Unauthorized: Admin or Owner role required' });
    }

    // Only the owner can create more admins
    if (role === 'ADMIN' && callerMember.role !== 'OWNER') {
      return res.status(403).json({ error: 'Unauthorized: only the Owner can grant the Admin role' });
    }

    // Find the invitee user
    const invitee = await prisma.user.findUnique({
      where: { email },
    });

    // "No NexLock account" and "already a member" return one identical response,
    // so this endpoint cannot be used to tell whether an email is registered
    // (account enumeration). Only a genuinely new, invitable user gets a 201.
    const existing = invitee
      ? await prisma.organizationMember.findFirst({ where: { orgId, userId: invitee.id } })
      : null;

    if (!invitee || existing) {
      return res.status(409).json({ error: 'That email cannot be added to this organization.' });
    }

    const member = await prisma.organizationMember.create({
      data: {
        orgId,
        userId: invitee.id,
        role,
        encryptedOrgKey,
      },
    });

    await logActivity(userId, 'ORG_MEMBER_INVITE', `Invited ${email} as ${role} to org ${orgId}`);
    res.status(201).json(member);
  } catch (error) {
    console.error('inviteOrgMember error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};
/* =========================================================================
   3. WEBAUTHN / BIOMETRICS
   ========================================================================= */

// Registration options: issued to an authenticated user, challenge kept server-side
export const getBiometricRegisterOptions = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { biometrics: true },
    });

    if (!user) return res.status(404).json({ error: 'User not found' });

    const options = await generateRegistrationOptions({
      rpName: RP_NAME,
      rpID: getRpId(),
      userName: user.email,
      userID: new TextEncoder().encode(user.id),
      userDisplayName: user.email.split('@')[0],
      attestationType: 'none',
      excludeCredentials: user.biometrics.map(b => ({ id: b.credentialId })),
      authenticatorSelection: {
        residentKey: 'preferred',
        userVerification: 'required',
      },
    });

    await saveChallenge(`reg:${userId}`, options.challenge);
    res.json(options);
  } catch (error) {
    console.error('getBiometricRegisterOptions error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

// Verify the attestation and store the credential's real public key
export const verifyBiometricRegister = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const { response } = req.body;

    if (!response || typeof response !== 'object') {
      return res.status(400).json({ error: 'Registration response is required' });
    }

    const expectedChallenge = await takeChallenge(`reg:${userId}`);
    if (!expectedChallenge) {
      return res.status(400).json({ error: 'Registration challenge expired. Please try again.' });
    }

    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response,
        expectedChallenge,
        expectedOrigin: getExpectedOrigin(),
        expectedRPID: getRpId(),
        requireUserVerification: true,
      });
    } catch (err) {
      console.warn('Biometric registration verification failed:', err);
      return res.status(400).json({ error: 'Biometric registration could not be verified' });
    }

    if (!verification.verified || !verification.registrationInfo) {
      return res.status(400).json({ error: 'Biometric registration could not be verified' });
    }

    const { credential } = verification.registrationInfo;

    await prisma.webAuthnCredential.create({
      data: {
        userId,
        credentialId: credential.id,
        publicKey: isoBase64URL.fromBuffer(credential.publicKey), // COSE public key, base64url
        counter: credential.counter,
      },
    });

    await logActivity(userId, 'BIOMETRIC_REGISTER', 'Biometric credential registered');
    res.json({ success: true, message: 'Biometric credential registered successfully' });
  } catch (error) {
    console.error('verifyBiometricRegister error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

// Login options: challenge bound to the email and kept server-side
export const getBiometricLoginOptions = async (req: Request, res: Response) => {
  try {
    const { email } = req.query;
    if (!email || typeof email !== 'string') {
      return res.status(400).json({ error: 'Email parameter is required' });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      include: { biometrics: true },
    });

    if (!user || user.biometrics.length === 0) {
      return res.status(404).json({ error: 'No biometric credentials found for this email' });
    }

    const options = await generateAuthenticationOptions({
      rpID: getRpId(),
      allowCredentials: user.biometrics.map(b => ({ id: b.credentialId })),
      userVerification: 'required',
    });

    await saveChallenge(`auth:${normalizedEmail}`, options.challenge);
    res.json(options);
  } catch (error) {
    console.error('getBiometricLoginOptions error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

// Verify the assertion signature against the stored public key before issuing a session
export const verifyBiometricLogin = async (req: Request, res: Response) => {
  // One message for every failure, so the response does not reveal which check failed
  const fail = () => res.status(401).json({ error: 'Biometric verification failed' });

  try {
    const { email, response } = req.body;

    if (!email || typeof email !== 'string' || !response || typeof response.id !== 'string') {
      return res.status(400).json({ error: 'Missing assertion credentials' });
    }

    const normalizedEmail = email.toLowerCase().trim();

    // Consume the challenge first: each challenge allows exactly one attempt
    const expectedChallenge = await takeChallenge(`auth:${normalizedEmail}`);
    if (!expectedChallenge) return fail();

    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      include: { biometrics: true },
    });
    if (!user) return fail();

    const credential = user.biometrics.find(b => b.credentialId === response.id);
    if (!credential) return fail();

    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response,
        expectedChallenge,
        expectedOrigin: getExpectedOrigin(),
        expectedRPID: getRpId(),
        credential: {
          id: credential.credentialId,
          publicKey: isoBase64URL.toBuffer(credential.publicKey),
          counter: credential.counter,
        },
        requireUserVerification: true,
      });
    } catch (err) {
      console.warn('Biometric assertion verification failed:', err);
      return fail();
    }

    if (!verification.verified) return fail();

    // Persist the signature counter (the library rejects a counter that goes backwards)
    await prisma.webAuthnCredential.update({
      where: { id: credential.id },
      data: { counter: verification.authenticationInfo.newCounter },
    });

    // Create a new session
    const userAgent = req.headers['user-agent'] || 'Unknown Device';
    const ipAddress = req.ip || '127.0.0.1';

    const session = await prisma.session.create({
      data: {
        userId: user.id,
        deviceName: userAgent,
        ipAddress: ipAddress,
      },
    });

    const { accessToken, refreshToken } = generateTokens(user.id, session.id, session.tokenVersion);
    setTokenCookies(res, accessToken, refreshToken);

    await logActivity(user.id, 'BIOMETRIC_LOGIN', `Logged in via Biometrics. Session ID: ${session.id}`);

    res.json({ success: true, ...authResponse(user) });
  } catch (error) {
    console.error('verifyBiometricLogin error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

/* =========================================================================
   4. EMERGENCY ACCESS
   ========================================================================= */

// Nominate trustee
export const nominateTrustee = async (req: Request, res: Response) => {
  try {
    const grantorId = req.user!.id;
    const body = parse(
      res,
      z.object({
        trusteeEmail: emailSchema,
        waitHours: z.number().int().min(1).max(EMERGENCY_MAX_WAIT_HOURS).default(24),
        encryptedSVK: rsaCiphertextSchema,
      }),
      req.body
    );
    if (!body) return;
    const { trusteeEmail, waitHours, encryptedSVK } = body;

    const trustee = await prisma.user.findUnique({
      where: { email: trusteeEmail },
    });

    // "No NexLock account", "that's you" and "already a trustee" all return one
    // identical response, so this endpoint cannot be used to tell whether an
    // email is registered (account enumeration).
    if (!trustee || trustee.id === grantorId) {
      return res.status(409).json({ error: 'That email cannot be nominated as a trustee.' });
    }

    // Check if already nominated
    const existing = await prisma.emergencyAccess.findFirst({
      where: { grantorId, trusteeId: trustee.id },
    });

    if (existing && existing.status !== 'REVOKED') {
      return res.status(409).json({ error: 'That email cannot be nominated as a trustee.' });
    }

    // A revoked agreement can be renewed with a freshly wrapped key
    const access = existing
      ? await prisma.emergencyAccess.update({
          where: { id: existing.id },
          data: { waitHours, status: 'PENDING', requestedAt: null, encryptedSVK },
          select: emergencyPublicFields,
        })
      : await prisma.emergencyAccess.create({
          data: {
            grantorId,
            trusteeId: trustee.id,
            waitHours,
            status: 'PENDING',
            encryptedSVK,
          },
          select: emergencyPublicFields,
        });

    await logActivity(grantorId, 'EMERGENCY_NOMINATED', `Nominated ${trusteeEmail} as trustee (${waitHours}h wait)`);
    res.status(201).json(access);
  } catch (error) {
    console.error('nominateTrustee error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};
// List grantors (people who nominated current user)
export const listEmergencyGrantors = async (req: Request, res: Response) => {
  try {
    const trusteeId = req.user!.id;
    const nominations = await prisma.emergencyAccess.findMany({
      where: { trusteeId, status: { not: 'REVOKED' } },
      select: {
        ...emergencyPublicFields,
        grantor: {
          select: { email: true, id: true },
        },
      },
    });
    res.json(nominations);
  } catch (error) {
    console.error('listEmergencyGrantors error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};
// List trustees nominated by current user
export const listEmergencyTrustees = async (req: Request, res: Response) => {
  try {
    const grantorId = req.user!.id;
    const nominations = await prisma.emergencyAccess.findMany({
      where: { grantorId },
      select: {
        ...emergencyPublicFields,
        trustee: {
          select: { email: true, id: true },
        },
      },
    });
    res.json(nominations);
  } catch (error) {
    console.error('listEmergencyTrustees error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};
// Trustee triggers access request
export const requestEmergencyAccess = async (req: Request, res: Response) => {
  try {
    const trusteeId = req.user!.id;
    const accessId = parse(res, uuidSchema, req.params.accessId);
    if (!accessId) return;

    // Only a PENDING agreement can be requested; a revoked one stays revoked
    const updated = await prisma.emergencyAccess.updateMany({
      where: { id: accessId, trusteeId, status: 'PENDING' },
      data: {
        status: 'REQUESTED',
        requestedAt: new Date(),
      },
    });

    if (updated.count === 0) {
      return res.status(400).json({ error: 'Emergency access is not available to request' });
    }

    const access = await prisma.emergencyAccess.findUnique({
      where: { id: accessId },
      select: emergencyPublicFields,
    });

    await logActivity(access!.grantorId, 'EMERGENCY_REQUESTED', `Trustee requested access to vault`);
    await logActivity(trusteeId, 'EMERGENCY_REQUESTED', `Requested emergency access ${accessId}`);
    res.json(access);
  } catch (error) {
    console.error('requestEmergencyAccess error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};
// Grantor approves request early
export const approveEmergencyAccess = async (req: Request, res: Response) => {
  try {
    const grantorId = req.user!.id;
    const accessId = parse(res, uuidSchema, req.params.accessId);
    if (!accessId) return;

    // Only an open request can be approved
    const updated = await prisma.emergencyAccess.updateMany({
      where: { id: accessId, grantorId, status: 'REQUESTED' },
      data: { status: 'APPROVED' },
    });

    if (updated.count === 0) {
      return res.status(400).json({ error: 'There is no pending request to approve' });
    }

    const access = await prisma.emergencyAccess.findUnique({
      where: { id: accessId },
      select: emergencyPublicFields,
    });

    await logActivity(grantorId, 'EMERGENCY_APPROVED', 'Emergency access request approved early');
    res.json(access);
  } catch (error) {
    console.error('approveEmergencyAccess error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};
// Grantor rejects request or revokes agreement
export const rejectEmergencyAccess = async (req: Request, res: Response) => {
  try {
    const grantorId = req.user!.id;
    const accessId = parse(res, uuidSchema, req.params.accessId);
    if (!accessId) return;

    const access = await prisma.emergencyAccess.findFirst({
      where: { id: accessId, grantorId },
    });

    if (!access) return res.status(404).json({ error: 'Emergency access agreement not found' });

    // Revoking is final and deletes the wrapped vault key from the server
    const updated = await prisma.emergencyAccess.update({
      where: { id: accessId },
      data: {
        status: 'REVOKED',
        requestedAt: null,
        encryptedSVK: null,
      },
      select: emergencyPublicFields,
    });

    await logActivity(grantorId, 'EMERGENCY_REVOKED', 'Emergency access request rejected/revoked');
    res.json(updated);
  } catch (error) {
    console.error('rejectEmergencyAccess error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};
// Trustee retrieves grantor's SVK once waitHours passes or approved
export const retrieveEmergencySVK = async (req: Request, res: Response) => {
  try {
    const trusteeId = req.user!.id;
    const accessId = parse(res, uuidSchema, req.params.accessId);
    if (!accessId) return;

    const access = await prisma.emergencyAccess.findFirst({
      where: { id: accessId, trusteeId },
    });

    if (!access) return res.status(404).json({ error: 'Emergency access agreement not found' });

    if (access.status === 'APPROVED' && access.encryptedSVK) {
      await logActivity(access.grantorId, 'EMERGENCY_KEY_RELEASED', `Vault key released to trustee (access ${access.id})`);
      return res.json({ encryptedSVK: access.encryptedSVK });
    }

    if (access.status === 'REQUESTED' && access.requestedAt) {
      const now = new Date().getTime();
      const reqTime = new Date(access.requestedAt).getTime();
      const hoursPassed = (now - reqTime) / (1000 * 60 * 60);

      if (hoursPassed >= access.waitHours && access.encryptedSVK) {
        await prisma.emergencyAccess.update({
          where: { id: access.id },
          data: { status: 'APPROVED' },
        });
        await logActivity(access.grantorId, 'EMERGENCY_KEY_RELEASED', `Vault key released to trustee after ${access.waitHours}h wait (access ${access.id})`);
        return res.json({ encryptedSVK: access.encryptedSVK });
      }

      const remainingHours = Math.max(0, access.waitHours - hoursPassed);
      return res.status(403).json({
        error: `Security Wait-Period: access release pending.`,
        remainingHours: Math.round(remainingHours * 10) / 10,
      });
    }

    res.status(403).json({ error: 'Access has not been requested or has been revoked.' });
  } catch (error) {
    console.error('retrieveEmergencySVK error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

/* =========================================================================
   5. SECURITY LOG AUDITS
   ========================================================================= */

// Get activity logs
export const getAuditLogs = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const logs = await prisma.activityLog.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    res.json(logs);
  } catch (error) {
    console.error('getAuditLogs error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

/* =========================================================================
   6. ADMIN DASHBOARD & GENERAL MEMBER MANAGEMENT
   ========================================================================= */

// Get administrative statistics
export const getAdminStats = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;

    // Find organizations owned by this user
    const ownedOrgs = await prisma.organizationMember.findMany({
      where: { userId, role: 'OWNER' },
      select: { orgId: true },
    });

    const orgIds = ownedOrgs.map(o => o.orgId);

    const membersCount = await prisma.organizationMember.count({
      where: { orgId: { in: orgIds } },
    });

    const itemsCount = await prisma.vaultItem.count({
      where: { orgId: { in: orgIds } },
    });

    const orgsDetails = await prisma.organization.findMany({
      where: { id: { in: orgIds } },
      include: {
        _count: { select: { members: true, items: true } },
      },
    });

    res.json({
      organizationsCount: orgIds.length,
      totalTeamMembers: membersCount,
      totalTeamItems: itemsCount,
      organizations: orgsDetails,
    });
  } catch (error) {
    console.error('getAdminStats error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

// List members of admin's organizations
export const getAdminMembers = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const ownedOrgs = await prisma.organizationMember.findMany({
      where: { userId, role: 'OWNER' },
      select: { orgId: true },
    });

    const orgIds = ownedOrgs.map(o => o.orgId);

    // Other members' wrapped org keys are not the owner's to download
    const memberships = await prisma.organizationMember.findMany({
      where: { orgId: { in: orgIds } },
      select: {
        id: true,
        orgId: true,
        userId: true,
        role: true,
        createdAt: true,
        organization: { select: { name: true } },
        user: { select: { email: true } },
      },
    });

    res.json(memberships);
  } catch (error) {
    console.error('getAdminMembers error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

// Delete org membership
const removeMemberSchema = z.object({
  // A fresh org key, wrapped to the public key of every member who stays (owner included)
  rotatedKeys: z
    .array(z.object({ membershipId: uuidSchema, encryptedOrgKey: rsaCiphertextSchema }))
    .min(1)
    .max(1000),
  // Every org secret (e.g. .env) re-encrypted under the new org key, so a removed
  // member who kept the old key can no longer read them. Must cover exactly the
  // org's current secrets. Empty when the org has none.
  rewrappedSecrets: z
    .array(
      z.object({
        id: uuidSchema,
        name: encryptedPayloadSchema(4 * 1024),
        encryptedData: encryptedPayloadSchema(256 * 1024),
      })
    )
    .max(5000)
    .optional()
    .default([]),
});

class SecretsCoverageError extends Error {}

export const removeAdminMember = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const membershipId = parse(res, uuidSchema, req.params.membershipId);
    if (!membershipId) return;

    const body = parse(res, removeMemberSchema, req.body);
    if (!body) return;

    // Find the membership details
    const membership = await prisma.organizationMember.findUnique({
      where: { id: membershipId },
    });

    if (!membership) {
      return res.status(404).json({ error: 'Membership not found' });
    }

    // Verify caller is OWNER of that specific organization
    const isOwner = await prisma.organizationMember.findFirst({
      where: { orgId: membership.orgId, userId, role: 'OWNER' },
    });

    if (!isOwner) {
      return res.status(403).json({ error: 'Unauthorized: Organization Owner permissions required' });
    }

    if (membership.userId === userId) {
      return res.status(400).json({ error: 'You cannot remove yourself from your own organization. Transfer ownership first.' });
    }

    // The removed member may have kept a copy of the old org key, so removal is
    // only allowed together with a key rotation covering exactly the remaining members.
    const remaining = await prisma.organizationMember.findMany({
      where: { orgId: membership.orgId, id: { not: membershipId } },
      select: { id: true },
    });
    const remainingIds = new Set(remaining.map(m => m.id));
    const rotatedIds = new Set(body.rotatedKeys.map(k => k.membershipId));

    const coversExactly =
      rotatedIds.size === body.rotatedKeys.length &&
      rotatedIds.size === remainingIds.size &&
      [...rotatedIds].every(id => remainingIds.has(id));

    if (!coversExactly) {
      return res.status(400).json({
        error: 'Removing a member requires a rotated organization key for every remaining member',
      });
    }

    const orgId = membership.orgId;
    await prisma.$transaction(async tx => {
      // Rotating the org key is pointless if the shared secrets stay encrypted
      // under the old one, so require every current secret to be re-encrypted.
      // Checked inside the transaction so a secret added meanwhile is not missed.
      const secretIds = (await tx.orgSecret.findMany({ where: { orgId }, select: { id: true } })).map(s => s.id);
      const providedIds = new Set(body.rewrappedSecrets.map(s => s.id));
      const coversSecrets =
        providedIds.size === body.rewrappedSecrets.length &&
        providedIds.size === secretIds.length &&
        secretIds.every(id => providedIds.has(id));
      if (!coversSecrets) throw new SecretsCoverageError();

      await tx.organizationMember.delete({ where: { id: membershipId } });
      for (const k of body.rotatedKeys) {
        await tx.organizationMember.update({
          where: { id: k.membershipId },
          data: { encryptedOrgKey: k.encryptedOrgKey },
        });
      }
      // Scope by orgId as well, so an id outside this org cannot be written
      for (const s of body.rewrappedSecrets) {
        await tx.orgSecret.updateMany({
          where: { id: s.id, orgId },
          data: { name: s.name, encryptedData: s.encryptedData },
        });
      }
    });

    await logActivity(
      userId,
      'ORG_MEMBER_REMOVED',
      `Removed member membership: ${membershipId}; organization key rotated for ${rotatedIds.size} member(s) and ${body.rewrappedSecrets.length} secret(s) re-encrypted`
    );
    res.json({ success: true, message: 'Member removed and organization key rotated' });
  } catch (error) {
    if (error instanceof SecretsCoverageError) {
      return res.status(400).json({
        error: 'Removing a member requires every shared secret to be re-encrypted under the new organization key',
        code: 'SECRETS_REWRAP_REQUIRED',
      });
    }
    console.error('removeAdminMember error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};
