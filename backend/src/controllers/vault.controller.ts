import { Request, Response } from 'express';
import prisma from '../prisma.js';
import { Prisma, VaultItemType } from '@prisma/client';
import { z } from 'zod';
import { parse, uuidSchema, encryptedPayloadSchema } from '../utils/validation.js';
import {
  commitmentSchema,
  withCommitment,
  StaleCommitmentError,
  sendStale,
} from '../integrity/integrity.controller.js';
import { removeFilesForItem } from './files.controller.js';

// Encrypted name and data limits (ciphertext is ~1.4x plaintext after base64 + JSON)
const encryptedNameSchema = encryptedPayloadSchema(4 * 1024);
const encryptedDataSchema = encryptedPayloadSchema(256 * 1024);

const createItemSchema = z.object({
  // Client-generated so the ciphertext can be bound to the item ID (AES-GCM AAD)
  id: uuidSchema,
  type: z.nativeEnum(VaultItemType),
  name: encryptedNameSchema,
  encryptedData: encryptedDataSchema,
  favorite: z.boolean().optional(),
});

const updateItemSchema = z.object({
  type: z.nativeEnum(VaultItemType).optional(),
  name: encryptedNameSchema.optional(),
  encryptedData: encryptedDataSchema.optional(),
  favorite: z.boolean().optional(),
});

export const getVaultItems = async (req: Request, res: Response) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });

    const items = await prisma.vaultItem.findMany({
      where: { userId, isTrash: false },
      orderBy: { createdAt: 'desc' },
    });

    res.json(items);
  } catch (error) {
    console.error('Get vault items error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

export const getTrashItems = async (req: Request, res: Response) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });

    const items = await prisma.vaultItem.findMany({
      where: { userId, isTrash: true },
      orderBy: { updatedAt: 'desc' },
    });

    res.json(items);
  } catch (error) {
    console.error('Get trash items error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

// Every mutation carries the client's commitment to the resulting vault state
// (see integrity/integrity.controller.ts). The change and the commitment are
// stored together or not at all.
const commitmentBody = z.object({ commitment: commitmentSchema });

class NotFoundError extends Error {}
class ItemIdTakenError extends Error {}

// Shared wrapper: parse the item ID and commitment, run the mutation atomically,
// and map stale commitments and missing items to 409 and 404.
const mutation =
  <B extends z.ZodTypeAny>(
    label: string,
    bodySchema: B,
    run: (args: { tx: Prisma.TransactionClient; userId: string; itemId: string | null; body: z.infer<B> }) => Promise<unknown>,
    options: { needsItemId: boolean; status?: number }
  ) =>
  async (req: Request, res: Response) => {
    try {
      const userId = req.user?.id;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });

      let itemId: string | null = null;
      if (options.needsItemId) {
        itemId = parse(res, uuidSchema, req.params.itemId);
        if (!itemId) return;
      }

      const body = parse(res, bodySchema, req.body);
      if (!body) return;

      const result = await withCommitment(userId, body.commitment, tx => run({ tx, userId, itemId, body }));
      res.status(options.status ?? 200).json(result);
    } catch (error) {
      if (error instanceof StaleCommitmentError) return sendStale(res, error);
      if (error instanceof NotFoundError) return res.status(404).json({ error: 'Vault item not found' });
      if (error instanceof ItemIdTakenError) return res.status(409).json({ error: 'Item ID already exists' });
      console.error(`${label} error:`, error);
      res.status(500).json({ error: 'Internal server error' });
    }
  };

// Load an item owned by the caller, inside the mutation's transaction
const ownedItem = async (tx: Prisma.TransactionClient, userId: string, itemId: string) => {
  const item = await tx.vaultItem.findUnique({ where: { id: itemId } });
  if (!item || item.userId !== userId) throw new NotFoundError();
  return item;
};

export const createVaultItem = mutation(
  'Create vault item',
  createItemSchema.merge(commitmentBody),
  async ({ tx, userId, body }) => {
    const taken = await tx.vaultItem.findUnique({ where: { id: body.id }, select: { id: true } });
    if (taken) throw new ItemIdTakenError();

    return tx.vaultItem.create({
      data: {
        id: body.id,
        userId,
        type: body.type,
        name: body.name,
        encryptedData: body.encryptedData,
        favorite: !!body.favorite,
      },
    });
  },
  { needsItemId: false, status: 201 }
);

export const updateVaultItem = mutation(
  'Update vault item',
  updateItemSchema.merge(commitmentBody),
  async ({ tx, userId, itemId, body }) => {
    const existingItem = await ownedItem(tx, userId, itemId!);
    return tx.vaultItem.update({
      where: { id: itemId! },
      data: {
        type: body.type || existingItem.type,
        name: body.name !== undefined ? body.name : existingItem.name,
        encryptedData: body.encryptedData !== undefined ? body.encryptedData : existingItem.encryptedData,
        favorite: body.favorite !== undefined ? !!body.favorite : existingItem.favorite,
      },
    });
  },
  { needsItemId: true }
);

export const toggleFavorite = mutation(
  'Toggle favorite',
  commitmentBody,
  async ({ tx, userId, itemId }) => {
    const existingItem = await ownedItem(tx, userId, itemId!);
    return tx.vaultItem.update({
      where: { id: itemId! },
      data: { favorite: !existingItem.favorite },
    });
  },
  { needsItemId: true }
);

export const moveToTrash = mutation(
  'Move to trash',
  commitmentBody,
  async ({ tx, userId, itemId }) => {
    await ownedItem(tx, userId, itemId!);
    const item = await tx.vaultItem.update({ where: { id: itemId! }, data: { isTrash: true } });
    return { success: true, message: 'Item moved to trash', item };
  },
  { needsItemId: true }
);

export const restoreFromTrash = mutation(
  'Restore from trash',
  commitmentBody,
  async ({ tx, userId, itemId }) => {
    await ownedItem(tx, userId, itemId!);
    const item = await tx.vaultItem.update({ where: { id: itemId! }, data: { isTrash: false } });
    return { success: true, message: 'Item restored from trash', item };
  },
  { needsItemId: true }
);

export const deleteVaultItem = mutation(
  'Delete vault item',
  commitmentBody,
  async ({ tx, userId, itemId }) => {
    await ownedItem(tx, userId, itemId!);
    await tx.vaultItem.delete({ where: { id: itemId! } });
    await removeFilesForItem(tx, userId, itemId!); // the encrypted file contents, for FILE items
    return { success: true, message: 'Item permanently deleted' };
  },
  { needsItemId: true }
);
