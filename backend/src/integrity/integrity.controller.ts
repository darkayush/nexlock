import { Request, Response } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import prisma from '../prisma.js';
import { config } from '../config.js';
import { parse, hexSchema } from '../utils/validation.js';
import { buildLevels, hashLeaf, proofFor } from './merkle.js';
import { contractKey } from './anchor.service.js';

export const commitmentSchema = z.object({
  seq: z.number().int().min(1),
  root: hexSchema(64),
  tag: hexSchema(64),
});
export type Commitment = z.infer<typeof commitmentSchema>;

export class StaleCommitmentError extends Error {
  constructor(public latestSeq: number) {
    super('Vault commitment is stale');
  }
}

/**
 * Runs a vault mutation and stores the client's new commitment in one
 * transaction. The commitment must be exactly the next sequence number, so two
 * devices cannot both commit on top of the same state.
 */
export async function withCommitment<T>(
  userId: string,
  commitment: Commitment,
  mutate: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  try {
    return await prisma.$transaction(async tx => {
      const latest = await tx.vaultCommitment.findFirst({
        where: { userId },
        orderBy: { seq: 'desc' },
        select: { seq: true },
      });
      const latestSeq = latest?.seq ?? 0;
      if (commitment.seq !== latestSeq + 1) throw new StaleCommitmentError(latestSeq);

      const result = await mutate(tx);
      await tx.vaultCommitment.create({ data: { userId, ...commitment } });
      return result;
    });
  } catch (error) {
    // A concurrent commit with the same seq loses on the unique constraint
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const latest = await prisma.vaultCommitment.findFirst({ where: { userId }, orderBy: { seq: 'desc' } });
      throw new StaleCommitmentError(latest?.seq ?? 0);
    }
    throw error;
  }
}

export const sendStale = (res: Response, error: StaleCommitmentError) =>
  res.status(409).json({ error: 'Vault commitment is stale', code: 'STALE_COMMITMENT', latestSeq: error.latestSeq });

// Public anchoring configuration (clients use their own build-time contract
// address and RPC; this is informational and for detecting misconfiguration)
export const getStatus = async (req: Request, res: Response) => {
  try {
    const latest = config.anchor
      ? await prisma.anchorEpoch.findFirst({
          where: { contract: contractKey(), status: 'ANCHORED' },
          orderBy: { epoch: 'desc' },
          select: { epoch: true, root: true, txHash: true, blockNumber: true, chainId: true, anchoredAt: true, leafCount: true },
        })
      : null;
    res.json({
      enabled: !!config.anchor,
      contract: config.anchor?.contractAddress ?? null,
      intervalMinutes: config.anchor?.intervalMinutes ?? null,
      latestEpoch: latest,
    });
  } catch (error) {
    console.error('Integrity status error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

export const getVaultCommitment = async (req: Request, res: Response) => {
  try {
    const latest = await prisma.vaultCommitment.findFirst({
      where: { userId: req.user!.id },
      orderBy: { seq: 'desc' },
      select: { seq: true, root: true, tag: true, createdAt: true },
    });
    res.json({ commitment: latest });
  } catch (error) {
    console.error('Get vault commitment error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

// First commitment for an account (trust on first use). Later commitments only
// arrive together with the vault change they describe.
export const bootstrapVaultCommitment = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const body = parse(res, commitmentSchema, req.body);
    if (!body) return;

    if (body.seq !== 1) {
      return res.status(400).json({ error: 'The first vault commitment must have seq 1' });
    }

    try {
      await prisma.vaultCommitment.create({ data: { userId, ...body } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return res.status(409).json({ error: 'Vault commitment already initialized', code: 'STALE_COMMITMENT', latestSeq: 1 });
      }
      throw error;
    }
    res.status(201).json({ success: true });
  } catch (error) {
    console.error('Bootstrap vault commitment error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

// Inclusion proofs for the caller's leaves in the latest anchored epoch that contains them
export const getProof = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    if (!config.anchor) return res.json({ enabled: false });

    const latestEpoch = await prisma.anchorEpoch.findFirst({
      where: { contract: contractKey(), status: 'ANCHORED' },
      orderBy: { epoch: 'desc' },
      select: { epoch: true },
    });

    const epoch = await prisma.anchorEpoch.findFirst({
      where: { contract: contractKey(), status: 'ANCHORED', leaves: { some: { userId } } },
      orderBy: { epoch: 'desc' },
      include: { leaves: { orderBy: { index: 'asc' }, select: { index: true, userId: true, kind: true, data: true } } },
    });

    if (!epoch) {
      return res.json({ enabled: true, latestEpoch: latestEpoch?.epoch ?? 0, proofEpoch: null });
    }

    const levels = buildLevels(epoch.leaves.map(l => hashLeaf(l.data)));
    const mine = epoch.leaves.filter(l => l.userId === userId);

    res.json({
      enabled: true,
      latestEpoch: latestEpoch?.epoch ?? epoch.epoch,
      proofEpoch: {
        epoch: epoch.epoch,
        root: epoch.root,
        chainId: epoch.chainId,
        contract: epoch.contract,
        txHash: epoch.txHash,
        blockNumber: epoch.blockNumber,
        anchoredAt: epoch.anchoredAt,
        leaves: mine.map(l => ({ kind: l.kind, data: l.data, proof: proofFor(levels, l.index) })),
      },
    });
  } catch (error) {
    console.error('Get proof error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

const AUDIT_PAGE_SIZE = 1000;

// Hash-chained audit entries from a given sequence number, for client verification
export const getAuditChain = async (req: Request, res: Response) => {
  try {
    const fromSeq = parse(res, z.coerce.number().int().min(1).default(1), req.query.fromSeq);
    if (fromSeq === null) return;

    const entries = await prisma.activityLog.findMany({
      where: { userId: req.user!.id, chainSeq: { gte: fromSeq } },
      orderBy: { chainSeq: 'asc' },
      take: AUDIT_PAGE_SIZE,
      select: { chainSeq: true, prevHash: true, hash: true, action: true, details: true, createdAt: true },
    });
    res.json({ entries, hasMore: entries.length === AUDIT_PAGE_SIZE });
  } catch (error) {
    console.error('Get audit chain error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};
