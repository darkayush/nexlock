-- AlterTable
ALTER TABLE "User" ADD COLUMN     "lastTotpStep" INTEGER;

-- CreateTable
CREATE TABLE "WebAuthnChallenge" (
    "key" TEXT NOT NULL,
    "challenge" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WebAuthnChallenge_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "WebAuthnChallenge_expiresAt_idx" ON "WebAuthnChallenge"("expiresAt");

