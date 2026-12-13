-- AlterEnum
ALTER TYPE "VaultItemType" ADD VALUE 'FILE';

-- CreateTable
CREATE TABLE "FileBlob" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "storage" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "data" BYTEA,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FileBlob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FileBlob_userId_idx" ON "FileBlob"("userId");

-- CreateIndex
CREATE INDEX "FileBlob_itemId_idx" ON "FileBlob"("itemId");

-- AddForeignKey
ALTER TABLE "FileBlob" ADD CONSTRAINT "FileBlob_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

