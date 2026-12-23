import { Request, Response } from 'express';
import { z } from 'zod';
import prisma from '../prisma.js';
import { logActivity } from '../utils/audit.js';
import { parse, uuidSchema, encryptedPayloadSchema } from '../utils/validation.js';

// Organization-shared secrets (e.g. project .env files).
//
// Zero-knowledge: `name` and `encryptedData` are AES-256-GCM ciphertext under the
// organization's symmetric key. That key only ever exists wrapped to each
// member's RSA public key (OrganizationMember.encryptedOrgKey); the server never
// holds it in the clear and so can never read a secret. Reading is open to every
// member; creating, editing and deleting are restricted to OWNER and ADMIN.

const WRITE_ROLES = ['OWNER', 'ADMIN'];

// ~1.4x base64/JSON overhead over plaintext; a 256 KiB ciphertext cap leaves
// room for large .env files while bounding request size.
const encryptedNameSchema = encryptedPayloadSchema(4 * 1024);
const encryptedBodySchema = encryptedPayloadSchema(256 * 1024);

const createSchema = z.object({
  // Client-generated so the ciphertext can be bound to this id via AES-GCM AAD
  id: uuidSchema,
  name: encryptedNameSchema,
  encryptedData: encryptedBodySchema,
});

const updateSchema = z
  .object({
    name: encryptedNameSchema.optional(),
    encryptedData: encryptedBodySchema.optional(),
  })
  .refine(b => b.name !== undefined || b.encryptedData !== undefined, 'Nothing to update');

// Returns the caller's membership of the org, or null. Used so every handler
// proves org membership before touching any secret (no cross-org access).
const membershipOf = (orgId: string, userId: string) =>
  prisma.organizationMember.findFirst({ where: { orgId, userId }, select: { role: true } });

const secretMeta = {
  id: true,
  name: true,
  createdById: true,
  updatedById: true,
  createdAt: true,
  updatedAt: true,
} as const;

// GET /org/:orgId/secrets  — any member. Metadata only; bodies are fetched one
// at a time so every env body is not shipped (and decrypted) at once.
export const listOrgSecrets = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const orgId = parse(res, uuidSchema, req.params.orgId);
    if (!orgId) return;

    if (!(await membershipOf(orgId, userId))) {
      return res.status(403).json({ error: 'You are not a member of this organization' });
    }

    const secrets = await prisma.orgSecret.findMany({
      where: { orgId },
      orderBy: { updatedAt: 'desc' },
      select: secretMeta,
    });
    res.json({ secrets });
  } catch (error) {
    console.error('listOrgSecrets error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

// GET /org/:orgId/secrets/:secretId  — any member. Returns the ciphertext body.
export const getOrgSecret = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const orgId = parse(res, uuidSchema, req.params.orgId);
    if (!orgId) return;
    const secretId = parse(res, uuidSchema, req.params.secretId);
    if (!secretId) return;

    if (!(await membershipOf(orgId, userId))) {
      return res.status(403).json({ error: 'You are not a member of this organization' });
    }

    const secret = await prisma.orgSecret.findFirst({
      where: { id: secretId, orgId },
      select: { id: true, name: true, encryptedData: true, createdById: true, updatedById: true, createdAt: true, updatedAt: true },
    });
    if (!secret) return res.status(404).json({ error: 'Secret not found' });

    res.json({ secret });
  } catch (error) {
    console.error('getOrgSecret error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

// POST /org/:orgId/secrets  — OWNER/ADMIN only.
export const createOrgSecret = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const orgId = parse(res, uuidSchema, req.params.orgId);
    if (!orgId) return;

    const member = await membershipOf(orgId, userId);
    if (!member) return res.status(403).json({ error: 'You are not a member of this organization' });
    if (!WRITE_ROLES.includes(member.role)) {
      return res.status(403).json({ error: 'Only an Owner or Admin can add shared secrets' });
    }

    const body = parse(res, createSchema, req.body);
    if (!body) return;

    // The id must be new, and must not collide with another org's secret
    const taken = await prisma.orgSecret.findUnique({ where: { id: body.id }, select: { id: true } });
    if (taken) return res.status(409).json({ error: 'Secret ID already exists' });

    const secret = await prisma.orgSecret.create({
      data: {
        id: body.id,
        orgId,
        name: body.name,
        encryptedData: body.encryptedData,
        createdById: userId,
        updatedById: userId,
      },
      select: secretMeta,
    });

    await logActivity(userId, 'ORG_SECRET_CREATE', `Added a shared secret to org ${orgId}`);
    res.status(201).json({ secret });
  } catch (error) {
    console.error('createOrgSecret error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

// PUT /org/:orgId/secrets/:secretId  — OWNER/ADMIN only.
export const updateOrgSecret = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const orgId = parse(res, uuidSchema, req.params.orgId);
    if (!orgId) return;
    const secretId = parse(res, uuidSchema, req.params.secretId);
    if (!secretId) return;

    const member = await membershipOf(orgId, userId);
    if (!member) return res.status(403).json({ error: 'You are not a member of this organization' });
    if (!WRITE_ROLES.includes(member.role)) {
      return res.status(403).json({ error: 'Only an Owner or Admin can edit shared secrets' });
    }

    const body = parse(res, updateSchema, req.body);
    if (!body) return;

    // Scope the update to this org so a secretId from another org cannot be hit
    const { count } = await prisma.orgSecret.updateMany({
      where: { id: secretId, orgId },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.encryptedData !== undefined ? { encryptedData: body.encryptedData } : {}),
        updatedById: userId,
      },
    });
    if (count === 0) return res.status(404).json({ error: 'Secret not found' });

    const secret = await prisma.orgSecret.findFirst({ where: { id: secretId, orgId }, select: secretMeta });
    await logActivity(userId, 'ORG_SECRET_UPDATE', `Edited a shared secret in org ${orgId}`);
    res.json({ secret });
  } catch (error) {
    console.error('updateOrgSecret error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

// DELETE /org/:orgId/secrets/:secretId  — OWNER/ADMIN only.
export const deleteOrgSecret = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const orgId = parse(res, uuidSchema, req.params.orgId);
    if (!orgId) return;
    const secretId = parse(res, uuidSchema, req.params.secretId);
    if (!secretId) return;

    const member = await membershipOf(orgId, userId);
    if (!member) return res.status(403).json({ error: 'You are not a member of this organization' });
    if (!WRITE_ROLES.includes(member.role)) {
      return res.status(403).json({ error: 'Only an Owner or Admin can delete shared secrets' });
    }

    const { count } = await prisma.orgSecret.deleteMany({ where: { id: secretId, orgId } });
    if (count === 0) return res.status(404).json({ error: 'Secret not found' });

    await logActivity(userId, 'ORG_SECRET_DELETE', `Deleted a shared secret from org ${orgId}`);
    res.json({ success: true });
  } catch (error) {
    console.error('deleteOrgSecret error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};
