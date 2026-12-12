-- AlterTable
ALTER TABLE "ActivityLog" ADD COLUMN     "chainSeq" INTEGER,
ADD COLUMN     "hash" TEXT,
ADD COLUMN     "prevHash" TEXT;

-- CreateTable
CREATE TABLE "VaultCommitment" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "root" TEXT NOT NULL,
    "tag" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VaultCommitment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnchorEpoch" (
    "id" TEXT NOT NULL,
    "epoch" INTEGER NOT NULL,
    "root" TEXT NOT NULL,
    "leafCount" INTEGER NOT NULL,
    "chainId" INTEGER NOT NULL,
    "contract" TEXT NOT NULL,
    "txHash" TEXT,
    "blockNumber" INTEGER,
    "status" TEXT NOT NULL,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "anchoredAt" TIMESTAMP(3),

    CONSTRAINT "AnchorEpoch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnchorLeaf" (
    "id" TEXT NOT NULL,
    "epochId" TEXT NOT NULL,
    "index" INTEGER NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "data" TEXT NOT NULL,

    CONSTRAINT "AnchorLeaf_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "VaultCommitment_userId_seq_key" ON "VaultCommitment"("userId", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "AnchorEpoch_contract_epoch_key" ON "AnchorEpoch"("contract", "epoch");

-- CreateIndex
CREATE INDEX "AnchorLeaf_userId_epochId_idx" ON "AnchorLeaf"("userId", "epochId");

-- CreateIndex
CREATE UNIQUE INDEX "AnchorLeaf_epochId_index_key" ON "AnchorLeaf"("epochId", "index");

-- CreateIndex
CREATE UNIQUE INDEX "ActivityLog_userId_chainSeq_key" ON "ActivityLog"("userId", "chainSeq");

-- AddForeignKey
ALTER TABLE "VaultCommitment" ADD CONSTRAINT "VaultCommitment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnchorLeaf" ADD CONSTRAINT "AnchorLeaf_epochId_fkey" FOREIGN KEY ("epochId") REFERENCES "AnchorEpoch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

