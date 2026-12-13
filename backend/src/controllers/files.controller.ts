import express, { Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import prisma from '../prisma.js';
import { config } from '../config.js';
import { logActivity } from '../utils/audit.js';
import { parse, uuidSchema } from '../utils/validation.js';
import { storageKind, presignUpload, presignDownload, uploadedSize, deleteObject } from '../files/storage.js';

// Encrypted files (the NexVault feature, rebuilt zero-knowledge).
//
// The browser encrypts each file with a fresh AES-256-GCM key and keeps that key,
// the file name and the ciphertext's SHA-256 inside a FILE vault item, which is
// itself encrypted with the vault key. This API only stores and returns opaque
// ciphertext, so neither the server nor the bucket can read a file. Because the
// hash lives in the vault item, the vault fingerprint (and its blockchain
// anchor) covers every file: a swapped or altered file fails to verify.
//
// Upload: POST /uploads -> PUT the ciphertext (to this API or a pre-signed S3
// URL) -> POST /blobs/:id/complete. Then the client saves the FILE item.

// GCM adds a 12-byte IV and a 16-byte tag
const MAX_CIPHERTEXT = config.files.maxBytes + 28;
const STALE_MS = 60 * 60 * 1000;

const startSchema = z.object({
  itemId: uuidSchema,
  size: z.number().int().positive(),
});

const usedBytes = async (userId: string) =>
  (await prisma.fileBlob.aggregate({ where: { userId }, _sum: { size: true } }))._sum.size ?? 0;

// Uploads that never finished, or whose vault item was never saved
async function removeStale(userId: string) {
  const old = await prisma.fileBlob.findMany({
    where: { userId, createdAt: { lt: new Date(Date.now() - STALE_MS) } },
    select: { id: true, itemId: true, status: true },
  });
  if (!old.length) return;
  const items = await prisma.vaultItem.findMany({
    where: { userId, id: { in: old.map(b => b.itemId) } },
    select: { id: true },
  });
  const live = new Set(items.map(i => i.id));
  const dead = old.filter(b => b.status !== 'ready' || !live.has(b.itemId)).map(b => b.id);
  if (!dead.length) return;
  await prisma.fileBlob.deleteMany({ where: { id: { in: dead } } });
  dead.forEach(id => void deleteObject(id));
}

/**
 * Called inside the vault's delete transaction: drops the item's file rows.
 * S3 objects are removed a few seconds later, and only if the rows are really
 * gone (the transaction might still roll back).
 */
export async function removeFilesForItem(tx: Prisma.TransactionClient, userId: string, itemId: string) {
  const blobs = await tx.fileBlob.findMany({ where: { userId, itemId }, select: { id: true } });
  if (!blobs.length) return;
  await tx.fileBlob.deleteMany({ where: { userId, itemId } });
  if (storageKind !== 's3') return;
  setTimeout(async () => {
    const ids = blobs.map(b => b.id);
    const remaining = await prisma.fileBlob.findMany({ where: { id: { in: ids } }, select: { id: true } });
    const keep = new Set(remaining.map(b => b.id));
    ids.filter(id => !keep.has(id)).forEach(id => void deleteObject(id));
  }, 5000).unref();
}

const ownedBlob = (userId: string, id: string) =>
  prisma.fileBlob.findFirst({
    where: { id, userId },
    select: { id: true, itemId: true, size: true, storage: true, status: true },
  });

export const getFilesInfo = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    res.json({
      storage: storageKind,
      maxBytes: config.files.maxBytes,
      quotaBytes: config.files.quotaBytes,
      usedBytes: await usedBytes(userId),
    });
  } catch (error) {
    console.error('Files info error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

export const startUpload = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const body = parse(res, startSchema, req.body);
    if (!body) return;

    if (body.size > MAX_CIPHERTEXT) {
      return res.status(413).json({ error: `Files can be at most ${Math.round(config.files.maxBytes / 1048576)} MB.` });
    }

    // The item ID must be new, or one of the caller's own items
    const item = await prisma.vaultItem.findUnique({ where: { id: body.itemId }, select: { userId: true } });
    if (item && item.userId !== userId) return res.status(409).json({ error: 'Item ID already exists' });

    await removeStale(userId);
    if ((await usedBytes(userId)) + body.size > config.files.quotaBytes) {
      return res.status(413).json({
        error: `Not enough file storage left (limit ${Math.round(config.files.quotaBytes / 1048576)} MB). Delete some files first.`,
      });
    }

    const blob = await prisma.fileBlob.create({
      data: { userId, itemId: body.itemId, size: body.size, storage: storageKind },
      select: { id: true },
    });

    const upload =
      storageKind === 's3'
        ? { url: await presignUpload(blob.id, body.size), direct: true }
        : { url: `/files/blobs/${blob.id}/content`, direct: false }; // relative to the API base

    res.status(201).json({ blobId: blob.id, upload });
  } catch (error) {
    console.error('Start upload error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

// Database storage: the ciphertext comes through this route
export const receiveContent = [
  express.raw({ type: 'application/octet-stream', limit: MAX_CIPHERTEXT }),
  async (req: Request, res: Response) => {
    try {
      const userId = req.user!.id;
      const id = parse(res, uuidSchema, req.params.id);
      if (!id) return;
      const blob = await ownedBlob(userId, id);
      if (!blob || blob.storage !== 'db') return res.status(404).json({ error: 'Upload not found' });
      if (blob.status !== 'pending') return res.status(409).json({ error: 'This upload is already finished' });
      if (!Buffer.isBuffer(req.body) || req.body.length !== blob.size) {
        return res.status(400).json({ error: 'Uploaded size does not match' });
      }
      await prisma.fileBlob.update({ where: { id }, data: { data: req.body, status: 'ready' } });
      res.json({ success: true });
    } catch (error) {
      console.error('Receive file error:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  },
];

export const completeUpload = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const id = parse(res, uuidSchema, req.params.id);
    if (!id) return;
    const blob = await ownedBlob(userId, id);
    if (!blob) return res.status(404).json({ error: 'Upload not found' });

    if (blob.status !== 'ready') {
      if (blob.storage !== 's3') return res.status(400).json({ error: 'The file was not uploaded' });
      const size = await uploadedSize(id);
      if (size !== blob.size) {
        await prisma.fileBlob.delete({ where: { id } });
        void deleteObject(id);
        return res.status(400).json({ error: 'The upload did not arrive complete. Please try again.' });
      }
      await prisma.fileBlob.update({ where: { id }, data: { status: 'ready' } });
    }

    await logActivity(userId, 'FILE_UPLOADED', `Encrypted file uploaded (${blob.size} bytes)`);
    res.json({ success: true });
  } catch (error) {
    console.error('Complete upload error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

export const getDownload = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const id = parse(res, uuidSchema, req.params.id);
    if (!id) return;
    const blob = await ownedBlob(userId, id);
    if (!blob || blob.status !== 'ready') return res.status(404).json({ error: 'File not found' });

    res.json(
      blob.storage === 's3'
        ? { url: await presignDownload(id), direct: true }
        : { url: `/files/blobs/${id}/content`, direct: false }
    );
  } catch (error) {
    console.error('Get download error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

export const sendContent = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const id = parse(res, uuidSchema, req.params.id);
    if (!id) return;
    const blob = await prisma.fileBlob.findFirst({
      where: { id, userId, storage: 'db', status: 'ready' },
      select: { data: true },
    });
    if (!blob?.data) return res.status(404).json({ error: 'File not found' });

    res.set({
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(blob.data.length),
      'Cache-Control': 'no-store',
    });
    res.end(Buffer.from(blob.data));
  } catch (error) {
    console.error('Send file error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};
