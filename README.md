# NexLock

**A zero-knowledge password manager that proves nobody tampered with your vault.**

Passwords, cards, notes and files are encrypted in your browser before they leave it. The server stores only ciphertext. A fingerprint of every vault is anchored on Ethereum, and your browser checks it itself.

> ⚠️ Student project. Not professionally audited. Do not store real, important passwords in it yet.

---

## Features

- **Zero-knowledge encryption:** Argon2id key derivation, AES-256-GCM per item, AAD binding so items can't be swapped.
- **Tamper evidence:** signed Merkle-root vault fingerprints, rollback detection, hash-chained activity log.
- **Blockchain anchoring:** global fingerprints written to the `NexLockAnchor` contract and verified client-side.
- **Strong login:** TOTP 2FA, passkeys (WebAuthn), rotating refresh tokens, rate limits, auto-lock.
- **Sharing:** teams and time-locked emergency access via RSA-OAEP 3072 key exchange.
- **Shared .env secrets:** share project env files inside a team vault, end-to-end encrypted under the org key; the org key rotates and every secret is re-encrypted when a member is removed.
- **Browser extension:** phishing-aware autofill with the same in-browser crypto.
- **Phone approval:** chosen logins unlock only after you approve on your phone.
- **Encrypted files:** per-file keys, stored in Postgres or any S3-compatible bucket.

## Tech stack

| Layer | Stack |
|---|---|
| Frontend | React, Vite, Tailwind, Zustand, three.js, hash-wasm |
| Backend | Node.js, Express, Prisma, PostgreSQL |
| Blockchain | Solidity, Hardhat, ethers.js |
| Extension | TypeScript, Chrome Manifest V3 |
| Deploy | Docker, Railway |

---

## System architecture

```mermaid
flowchart LR
    subgraph Client["Your device (trusted)"]
        direction TB
        UI["Web app<br/>React + Vite"]
        EXT["Chrome extension<br/>autofill"]
        PHONE["Phone<br/>approval key"]
        CRYPTO["Client crypto<br/>Argon2id · AES-256-GCM<br/>Merkle root · signatures"]
        UI --> CRYPTO
        EXT --> CRYPTO
    end

    subgraph Server["NexLock server (untrusted)"]
        direction TB
        API["Express API<br/>auth · vault · files · sharing"]
        ANCHOR["Anchor job<br/>batches fingerprints"]
        DB[("PostgreSQL<br/>ciphertext + signed commitments")]
        S3[("S3 bucket<br/>optional, encrypted files")]
        API --> DB
        API -.-> S3
        ANCHOR --> DB
    end

    subgraph Chain["Ethereum"]
        SC["NexLockAnchor<br/>append-only epochs"]
    end

    CRYPTO -- "auth hash + ciphertext<br/>+ signed fingerprint" --> API
    PHONE <-- "approval request / wrapped key" --> API
    ANCHOR -- "global Merkle root" --> SC
    CRYPTO -- "reads root directly,<br/>verifies Merkle proof" --> SC
```

**Key idea:** the master password never leaves the browser. The server only ever sees an auth hash and encrypted blobs. Integrity is checked by the client against the chain, not against the server.

More detail: [docs/how-it-works.md](docs/how-it-works.md)

---

## Quick start

**Needs:** Node.js 20+, PostgreSQL, Chrome (extension only).

```bash
# 1. Backend
createdb nexlock
cd backend
cp .env.example .env          # set DATABASE_URL and three secrets: openssl rand -base64 48
npm install
npx prisma migrate deploy && npx prisma generate
npm run dev                   # http://localhost:5001/api

# 2. Frontend (new terminal)
cd frontend
cp .env.example .env
npm install
npm run dev                   # http://localhost:5173
```

Blockchain anchoring, the extension, phone approval and file storage are optional. See [docs/setup.md](docs/setup.md).

## Project structure

```
NexLock/
├── backend/      Express API, Prisma schema, integrity anchoring
├── frontend/     React app: all encryption, decryption and proof checks
├── blockchain/   NexLockAnchor contract (Hardhat)
├── extension/    Chrome autofill extension
├── docs/         Detailed documentation
├── Dockerfile    Single-container build
└── railway.json  Railway config
```

## Tests

```bash
cd backend
API_URL=http://localhost:5001/api node test_security.js     # 31 checks
API_URL=http://localhost:5001/api node test_enterprise.js   # 15 checks
cd ../blockchain && npm test                                # contract
```

Use a separate test database. Integrity test and details: [docs/testing.md](docs/testing.md).

---

## Documentation

| Doc | Contents |
|---|---|
| [How it works](docs/how-it-works.md) | Key derivation, encryption, the four integrity layers |
| [Comparison](docs/comparison.md) | NexLock vs Apple, Google and Bitwarden |
| [Setup](docs/setup.md) | Full local setup, anchoring, extension, phone approval, files |
| [Deployment](docs/deployment.md) | Deploying to Railway |
| [Testing](docs/testing.md) | Test suites and how to run them |
| [Troubleshooting](docs/troubleshooting.md) | Common problems and fixes |
| [Roadmap](docs/roadmap.md) | What is left to do |
| [Changelog](docs/changelog.md) | Every round of changes and why |
| [Glossary](docs/glossary.md) | Technical terms explained |

## Security

NexLock uses only standard, well-reviewed primitives (Argon2id, AES-256-GCM, HMAC-SHA-256, RSA-OAEP, SHA-256). Only hashes go on-chain, never encrypted data. Never commit `.env`.
