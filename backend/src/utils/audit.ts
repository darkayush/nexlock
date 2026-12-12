import { Prisma } from '@prisma/client';
import prisma from '../prisma.js';
import { AUDIT_GENESIS_HASH, auditEntryHash } from '../integrity/leaves.js';

const MAX_ATTEMPTS = 5;

// Appends to the user's audit hash chain. Each entry commits to the previous
// entry's hash, and chain heads are anchored on-chain, so deleting or editing an
// anchored entry is detectable. Concurrent writes race on the unique
// (userId, chainSeq) constraint; the loser retries on the new head.
export async function logActivity(userId: string, action: string, details?: string) {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      await prisma.$transaction(async tx => {
        const head = await tx.activityLog.findFirst({
          where: { userId, chainSeq: { not: null } },
          orderBy: { chainSeq: 'desc' },
          select: { chainSeq: true, hash: true },
        });

        const chainSeq = (head?.chainSeq ?? 0) + 1;
        const prevHash = head?.hash ?? AUDIT_GENESIS_HASH;
        const createdAt = new Date();
        const detailsValue = details ?? null;
        const hash = auditEntryHash({ prevHash, chainSeq, userId, action, details: detailsValue, createdAt });

        await tx.activityLog.create({
          data: { userId, action, details: detailsValue, createdAt, chainSeq, prevHash, hash },
        });
      });
      return;
    } catch (error) {
      const isRace = error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
      if (isRace && attempt < MAX_ATTEMPTS) continue;
      console.error('Failed to log activity:', error);
      return;
    }
  }
}
