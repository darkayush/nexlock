import { Request, Response } from 'express';
import argon2 from 'argon2';
import { z } from 'zod';
import prisma from '../prisma.js';
import { logActivity } from '../utils/audit.js';
import { parse, uuidSchema, hexSchema, base64Schema, clientInfo, isExtensionClient } from '../utils/validation.js';

// Phone approval.
//
// One device per account (normally the user's phone, running the web app as an
// installed app) holds an RSA private key. Passwords the user marks as
// "protected" are sealed to that key inside the encrypted vault item, so no
// other device can open them on its own, even with the master password.
//
// To open one, another device (the extension or another browser) creates a
// request carrying a fresh ECDH public key. The phone shows it, the user
// compares a 6-digit code on both screens and approves, and the phone answers
// with the item key encrypted to that ECDH key. The server only relays: it never
// holds anything that opens a protected password.

const REQUEST_TTL_MS = 2 * 60 * 1000;
const MAX_PENDING_PER_USER = 5;

const devicePublicSchema = { id: true, name: true, publicKey: true, createdAt: true, lastSeenAt: true } as const;

const registerSchema = z.object({
  name: z.string().trim().min(1).max(80),
  publicKey: base64Schema(1024), // SPKI of an RSA-OAEP 3072 key is ~560 base64 chars
  recoveryBlob: z.string().max(8 * 1024),
});

const removeSchema = z.object({ passwordHash: hexSchema(64) });

const createRequestSchema = z.object({
  itemId: uuidSchema,
  site: z.string().trim().max(255),
  requesterKey: base64Schema(128), // Raw P-256 public key: 65 bytes
});

const respondSchema = z
  .object({
    approve: z.boolean(),
    response: z.string().max(2048).optional(),
  })
  .refine(body => !body.approve || !!body.response, 'An approval needs a response');

const userAgentLabel = (ua: string) => {
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Firefox\//.test(ua)
      ? 'Firefox'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'Browser';
  const os = /iPhone|iPad/.test(ua)
    ? 'iOS'
    : /Android/.test(ua)
      ? 'Android'
      : /Mac OS X/.test(ua)
        ? 'macOS'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Linux/.test(ua)
            ? 'Linux'
            : 'unknown OS';
  return `${browser} on ${os}`;
};

const requesterName = (req: Request) => {
  const label = userAgentLabel(clientInfo(req).userAgent);
  return isExtensionClient(req) ? `NexLock extension · ${label}` : `NexLock web · ${label}`;
};

// Marks the user's overdue pending requests as expired so they stop showing up.
const expireOld = (userId: string) =>
  prisma.approvalRequest.updateMany({
    where: { userId, status: 'pending', expiresAt: { lt: new Date() } },
    data: { status: 'expired' },
  });

export const getDevice = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const device = await prisma.approvalDevice.findUnique({ where: { userId }, select: devicePublicSchema });
    res.json({ device });
  } catch (error) {
    console.error('Get approval device error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

export const registerDevice = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const body = parse(res, registerSchema, req.body);
    if (!body) return;

    const existing = await prisma.approvalDevice.findUnique({ where: { userId } });
    if (existing) {
      return res.status(409).json({ error: 'An approver device is already set up. Remove it first.' });
    }

    const device = await prisma.approvalDevice.create({
      data: { userId, name: body.name, publicKey: body.publicKey, recoveryBlob: body.recoveryBlob },
      select: devicePublicSchema,
    });

    await logActivity(userId, 'APPROVER_ADDED', `Phone approval turned on with "${body.name}"`);
    res.status(201).json({ device });
  } catch (error) {
    console.error('Register approval device error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

// The recovery blob is the approver key encrypted with the one-time recovery
// code (128 random bits), so handing it out does not weaken it.
export const getRecoveryBlob = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const device = await prisma.approvalDevice.findUnique({ where: { userId }, select: { recoveryBlob: true } });
    if (!device) return res.status(404).json({ error: 'No approver device is set up' });

    await logActivity(userId, 'APPROVER_RESTORE', `Approver key backup downloaded from ${clientInfo(req).ip}`);
    res.json({ recoveryBlob: device.recoveryBlob });
  } catch (error) {
    console.error('Get approval recovery error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

// Needs the master password: removing the approver also removes its key backup,
// and any password still sealed to it can then never be opened.
export const removeDevice = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const body = parse(res, removeSchema, req.body);
    if (!body) return;

    const user = await prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
    if (!user) return res.status(404).json({ error: 'User not found' });

    if (!(await argon2.verify(user.passwordHash, body.passwordHash))) {
      await logActivity(userId, 'APPROVER_REMOVE_FAILED', `Wrong master password from ${clientInfo(req).ip}`);
      return res.status(401).json({ error: 'Invalid master password' });
    }

    const { count } = await prisma.approvalDevice.deleteMany({ where: { userId } });
    if (!count) return res.status(404).json({ error: 'No approver device is set up' });

    await logActivity(userId, 'APPROVER_REMOVED', 'Phone approval turned off');
    res.json({ success: true });
  } catch (error) {
    console.error('Remove approval device error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

export const createRequest = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const body = parse(res, createRequestSchema, req.body);
    if (!body) return;

    const device = await prisma.approvalDevice.findUnique({ where: { userId }, select: { id: true } });
    if (!device) return res.status(404).json({ error: 'No approver device is set up' });

    const item = await prisma.vaultItem.findFirst({ where: { id: body.itemId, userId }, select: { id: true } });
    if (!item) return res.status(404).json({ error: 'Item not found' });

    await expireOld(userId);
    const pending = await prisma.approvalRequest.count({ where: { userId, status: 'pending' } });
    if (pending >= MAX_PENDING_PER_USER) {
      return res.status(429).json({ error: 'Too many requests are waiting on your phone. Answer or wait for them first.' });
    }

    const name = requesterName(req);
    const request = await prisma.approvalRequest.create({
      data: {
        userId,
        deviceId: device.id,
        itemId: body.itemId,
        site: body.site || 'NexLock',
        requesterName: name,
        requesterKey: body.requesterKey,
        requesterSessionId: req.sessionId!,
        expiresAt: new Date(Date.now() + REQUEST_TTL_MS),
      },
      select: { id: true, expiresAt: true },
    });

    await logActivity(userId, 'APPROVAL_REQUESTED', `${name} asked the phone to open a protected password for ${body.site || 'NexLock'}`);
    res.status(201).json(request);
  } catch (error) {
    console.error('Create approval request error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

// Polled by the approver device while the app is open.
export const listPending = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const device = await prisma.approvalDevice.findUnique({ where: { userId }, select: { id: true } });
    if (!device) return res.json({ requests: [] });

    await expireOld(userId);
    const [requests] = await Promise.all([
      prisma.approvalRequest.findMany({
        where: { deviceId: device.id, status: 'pending' },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          itemId: true,
          site: true,
          requesterName: true,
          requesterKey: true,
          createdAt: true,
          expiresAt: true,
        },
      }),
      prisma.approvalDevice.update({ where: { id: device.id }, data: { lastSeenAt: new Date() } }),
    ]);

    res.json({ requests });
  } catch (error) {
    console.error('List approval requests error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

export const respondToRequest = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const id = parse(res, uuidSchema, req.params.id);
    if (!id) return;
    const body = parse(res, respondSchema, req.body);
    if (!body) return;

    // Only a pending, unexpired request can be answered, and only once
    const { count } = await prisma.approvalRequest.updateMany({
      where: { id, userId, status: 'pending', expiresAt: { gt: new Date() } },
      data: body.approve ? { status: 'approved', response: body.response } : { status: 'denied' },
    });
    if (!count) return res.status(409).json({ error: 'This request has expired or was already answered' });

    const request = await prisma.approvalRequest.findUnique({ where: { id }, select: { site: true, requesterName: true } });
    await logActivity(
      userId,
      body.approve ? 'APPROVAL_GRANTED' : 'APPROVAL_DENIED',
      `${body.approve ? 'Approved' : 'Denied'} ${request?.requesterName ?? 'a device'} for ${request?.site ?? 'a site'}`
    );
    res.json({ success: true });
  } catch (error) {
    console.error('Respond to approval request error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

// Polled by the device that asked. The answer is handed out once, then wiped.
export const getRequestStatus = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const id = parse(res, uuidSchema, req.params.id);
    if (!id) return;

    const request = await prisma.approvalRequest.findFirst({
      where: { id, userId, requesterSessionId: req.sessionId },
      select: { status: true, response: true, expiresAt: true },
    });
    if (!request) return res.status(404).json({ error: 'Request not found' });

    if (request.status === 'pending' && request.expiresAt < new Date()) {
      await prisma.approvalRequest.updateMany({ where: { id, status: 'pending' }, data: { status: 'expired' } });
      return res.json({ status: 'expired' });
    }

    if (request.status === 'approved') {
      const { count } = await prisma.approvalRequest.updateMany({
        where: { id, status: 'approved' },
        data: { status: 'completed', response: null },
      });
      if (count) return res.json({ status: 'approved', response: request.response });
      return res.json({ status: 'completed' });
    }

    res.json({ status: request.status });
  } catch (error) {
    console.error('Get approval request error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

export const cancelRequest = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const id = parse(res, uuidSchema, req.params.id);
    if (!id) return;

    await prisma.approvalRequest.updateMany({
      where: { id, userId, requesterSessionId: req.sessionId, status: 'pending' },
      data: { status: 'expired' },
    });
    res.json({ success: true });
  } catch (error) {
    console.error('Cancel approval request error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};
