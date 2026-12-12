# NexLock

NexLock is a **zero-knowledge password manager**. You save your passwords, cards and notes in it, and they are locked (encrypted) **inside your browser** before they are sent anywhere. The server only ever stores scrambled data it cannot read.

NexLock also does something most password managers do not: it can **prove** that nobody has secretly changed, deleted or rolled back your vault. It does this by publishing a small fingerprint of every vault to the **Ethereum blockchain**, where nobody, not even the NexLock server, can rewrite it.

This README explains:

1. [How NexLock works (in plain words)](#1-how-nexlock-works-in-plain-words)
2. [How NexLock is different from Apple, Google and Bitwarden](#2-how-nexlock-is-different-from-apple-google-and-bitwarden)
3. [What is in this folder](#3-what-is-in-this-folder)
4. [How to run it, step by step](#4-how-to-run-it-step-by-step)
5. [How to run the tests](#5-how-to-run-the-tests)
6. [Everything that was changed and why](#6-everything-that-was-changed-and-why)
7. [Troubleshooting: common problems and fixes](#7-troubleshooting-common-problems-and-fixes)
8. [What is still left to do](#8-what-is-still-left-to-do)
9. [Glossary: the technical words explained](#9-glossary-the-technical-words-explained)

---

## 1. How NexLock works (in plain words)

### 1.1 The big idea: "zero-knowledge"

"Zero-knowledge" means **the server knows nothing about your secrets**. It cannot read your passwords, even if someone hacks it, and even if the people running it wanted to.

This works because your **master password never leaves your browser**. Everything is locked and unlocked on your own device.

### 1.2 What happens when you log in

Here is the journey of your master password, step by step:

```
 Your master password
        │
        ▼
 ┌─────────────────────────────────────────────┐
 │ Argon2id (slow on purpose, uses 64 MB RAM)  │  ← makes guessing passwords very expensive
 └─────────────────────────────────────────────┘
        │
        ▼
   Master Key (MK)  ── never leaves the browser
        │
        ├──► Encryption Key (EK) ── unlocks your vault
        ├──► Auth Hash (AH) ──────── the only thing sent to the server to prove it's you
        └──► Integrity Key (IK) ──── signs "fingerprints" of your vault (see 1.4)
```

- **Step 1.** You type your master password.
- **Step 2.** The browser runs it through **Argon2id**. This is a deliberately slow, memory-hungry function. For you it takes about a second. For an attacker trying billions of guesses, it is extremely expensive.
- **Step 3.** The result is your **Master Key**. From it, three separate keys are made (using HMAC), each with one job.
- **Step 4.** Only the **Auth Hash** goes to the server. The server checks it (it stores its own hash of it, never the real thing) and logs you in.
- **Step 5.** The server sends back your **locked vault key**. Your browser unlocks it with the Encryption Key. Now the browser can decrypt your items.

### 1.3 How each item is locked

Every password, card or note is locked with **AES-256-GCM**, the same kind of encryption banks and governments use.

On top of that, every locked item is **tied to its own place** using something called **AAD** (additional authenticated data). The lock includes a label like `nexlock/v2 | vault-item | <item id> | <type> | <field>`. So if a hacker on the server tries to swap your bank password into your email entry, or move items around, decryption fails and NexLock notices.

### 1.4 How NexLock proves nobody tampered with your vault

Encryption stops people **reading** your data. But a hacked server could still **delete** items, **swap in an old copy** of your vault ("rollback"), or **lie** about your activity log. NexLock defends against that in four layers:

| Layer | What happens | What it stops |
|---|---|---|
| **1. Vault fingerprint** | After every change, your browser builds a **Merkle root**: one short fingerprint that summarises every item in the vault. | Any change to any item changes the fingerprint. |
| **2. Signed commitment** | Your browser signs the fingerprint with your **Integrity Key**, together with a counter (`seq`) that only goes up. | The server can't fake a fingerprint (it doesn't have your key) or show you an older one (the counter would go backwards). |
| **3. Chained activity log** | Every log entry contains the hash of the previous one, like links in a chain. | Deleting or editing one log entry breaks the chain. |
| **4. Blockchain anchor** | Every few minutes the server combines all users' latest fingerprints into one global fingerprint and writes it to the `NexLockAnchor` smart contract on Ethereum. | Once on-chain, it can never be changed, by anyone. |

Then your **browser checks it itself**. It reads the blockchain directly (not through the NexLock server) and confirms:

- your vault matches the signed fingerprint,
- the fingerprint is really included in what was written on-chain (using a **Merkle proof**),
- your vault was not rolled back to an older version,
- your activity log chain is unbroken from the very first entry.

If anything doesn't match, NexLock shows a warning in **Security → Integrity** and switches the vault to **read-only**, so you don't accidentally build on tampered data.

### 1.5 Other protections

- **Two-factor login (2FA)** with authenticator-app codes (TOTP). Each code can only be used once.
- **Passkeys / biometrics** (WebAuthn: Touch ID, Face ID, Windows Hello, security keys), verified properly on the server.
- **Sessions** live in secure, httpOnly cookies. The access token lasts 15 minutes; the refresh token rotates every time it is used. If an old refresh token is ever reused (a sign it was stolen), the whole session is cancelled. A session can never last more than 30 days.
- **Auto-lock** after 15 minutes without activity. Press **Cmd/Ctrl + L** to lock at any time.
- **Clipboard clearing**: copied passwords are wiped from the clipboard after 30 seconds.
- **Rate limits** on login and sensitive actions, to slow down brute-force attacks.
- **Team sharing and emergency access** use **RSA-OAEP 3072-bit** keys, so keys are exchanged end-to-end and the server only passes along locked boxes.
- **Phishing-aware browser extension**: it only fills a password if the website's address really matches the saved one (HTTPS only, exact domain or real subdomain).

---

## 2. How NexLock is different from Apple, Google and Bitwarden

Apple Passwords, Google Password Manager and Bitwarden are mature, well-tested products used by millions of people. NexLock is a college project and has **not** been professionally audited. So the honest comparison is not "NexLock is safer". It is: **NexLock explores an idea the others don't offer: proof you can check yourself.**

### 2.1 The key difference: "trust us" vs "check for yourself"

With every mainstream password manager, you **trust** that the company's servers behave correctly. Encryption means they can't *read* your vault, but you mostly have to take their word that they never *deleted*, *swapped* or *rolled back* anything.

NexLock removes that trust. Your browser signs every version of your vault, and that signature is anchored on a public blockchain that nobody controls. **Your own browser does the checking.**

### 2.2 Side-by-side

| Feature | Apple Passwords | Google Password Manager | Bitwarden | **NexLock** |
|---|---|---|---|---|
| Encrypted on your device | Yes | Yes (on-device encryption is an opt-in setting) | Yes | **Yes** |
| Server can't read your passwords | Yes | Only with on-device encryption turned on | Yes | **Yes** |
| Works on any browser / OS | Mostly Apple devices (plus iCloud for Windows) | Best in Chrome / Android | Yes | **Yes (web app + Chrome extension)** |
| Open source / inspectable | No | No | Yes | **Yes (this repo)** |
| Each encrypted item bound to its slot (AAD), so swaps are detected | Not publicly documented | Not publicly documented | Not part of its published design | **Yes** |
| Client-signed vault fingerprint with rollback detection | No | No | No | **Yes** |
| Hash-chained, tamper-evident activity log | No | No | Event logs exist (paid plans), not hash-chained | **Yes** |
| Public, independent proof on a blockchain | No | No | No | **Yes (Ethereum)** |
| Phishing-aware autofill | Yes | Yes | Yes | **Yes** |
| Team sharing | Shared groups | Family sharing | Yes (organizations) | **Yes (org key exchange)** |
| Emergency access | Legacy contact (iCloud) | Inactive Account Manager | Yes (premium) | **Yes (time-locked)** |
| Professional security audit | Yes | Yes | Yes (published) | **No (student project)** |
| Mobile apps, sync, years of real-world use | Yes | Yes | Yes | **No** |

### 2.3 In one sentence

> Other password managers say *"trust us, we can't read your data."* NexLock says *"we can't read your data, and here is public proof, which your own browser checks, that we never changed it either."*

### 2.4 Why the blockchain is used carefully here

Many "blockchain password manager" ideas put the passwords themselves on the chain. That is a bad idea: blockchains are public forever, so encrypted passwords would be exposed to attackers forever too.

NexLock puts **only fingerprints** (hashes) on-chain. A fingerprint reveals nothing about your data, costs very little to store, and is enough to prove the data wasn't changed. The actual encrypted data stays in a normal database (PostgreSQL).

### 2.5 No home-made cryptography

NexLock uses only well-known, heavily reviewed algorithms (Argon2id, AES-256-GCM, HMAC-SHA-256, RSA-OAEP, SHA-256 Merkle trees). What is original is **how they are combined** (the integrity protocol), not the algorithms themselves. Inventing your own encryption algorithm is one of the most common and dangerous mistakes in security.

---

## 3. What is in this folder

```
NexLock/
├── backend/      The server (Node.js + Express + Prisma + PostgreSQL)
├── frontend/     The web app (React + Vite + Tailwind)
├── blockchain/   The smart contract (Solidity + Hardhat)
├── extension/    The Chrome browser extension (autofill)
├── Dockerfile    Builds the whole app into one container (for Railway or any Docker host)
├── railway.json  Railway settings
└── DEPLOY.md     How to put NexLock online, step by step
```

| Folder | What it does | Main files |
|---|---|---|
| `backend/` | Stores the encrypted vault, handles login, 2FA, passkeys, sharing, emergency access, the activity log, and writes fingerprints to the blockchain. | `src/server.ts`, `src/config.ts`, `src/controllers/`, `src/integrity/`, `prisma/schema.prisma` |
| `frontend/` | Everything you see. Does **all** the encryption and decryption, and checks the blockchain proofs. | `src/utils/crypto.ts`, `src/utils/integrity.ts`, `src/store/`, `src/components/` |
| `blockchain/` | The `NexLockAnchor` contract: an append-only list of global fingerprints, one per "epoch". | `contracts/NexLockAnchor.sol`, `scripts/deploy.js` |
| `extension/` | Fills your saved logins into websites, only when the site address truly matches. | `manifest.json`, `popup.js`, `content.js`, `origin.js` |

---

## 4. How to run it, step by step

### 4.1 What you need installed

- **Node.js 20 or newer** (check with `node -v`)
- **PostgreSQL** running locally (check with `psql --version`)
- **Google Chrome** (only for the extension)

### 4.2 Start the backend

**Step 1. Create the database.**

```bash
createdb nexlock
```

**Step 2. Create your `.env` file.**

```bash
cd backend
cp .env.example .env
```

**Step 3. Fill in `.env`.**

- Set `DATABASE_URL` to your database, for example `postgresql://YOUR_USER:YOUR_PASSWORD@localhost:5432/nexlock`.
- Generate **three different** secrets, one each for `JWT_SECRET`, `REFRESH_JWT_SECRET` and `COOKIE_SECRET`. Run this command three times and paste each result:

  ```bash
  openssl rand -base64 48
  ```

> ⚠️ **Important:** Never commit `.env` to Git and never share it. The server checks your settings when it starts and **refuses to start** if a secret is missing, shorter than 32 characters, or if two secrets are the same. That is on purpose.

**Step 4. Install packages and set up the database tables.**

```bash
npm install
npx prisma migrate deploy
npx prisma generate
```

**Step 5. Start the server.**

```bash
npm run dev        # for development (restarts automatically when you edit code)
# or
npm run build && npm start    # for a production-style run
```

The API is now at `http://localhost:5001/api`.

### 4.3 Start the frontend

Open a **new terminal window**:

```bash
cd frontend
cp .env.example .env      # VITE_API_URL is already set to http://localhost:5001/api
npm install
npm run dev
```

Open **http://localhost:5173** in your browser. You'll see the landing page; click **Create vault** to make an account.

> 💡 If the page looks old after an update, do a hard reload: **Cmd + Option + R** (Safari) or **Cmd/Ctrl + Shift + R** (Chrome).

### 4.4 (Optional) Turn on blockchain anchoring

NexLock works without this; you just won't get the on-chain proof. To try it with a **local test blockchain** (free, nothing real):

**Step 1. Start a local blockchain** (new terminal, leave it running):

```bash
cd blockchain
npm install
npm run node
```

This prints 20 test accounts. **Account #0's private key is public test data.** Use it only on this local chain, never for real money.

**Step 2. Deploy the contract** (another new terminal):

```bash
cd blockchain
npm run deploy:local
```

The contract address is saved in `blockchain/deployments/localhost.json`.

**Step 3. Tell the backend about it.** Add these to `backend/.env`:

```
ANCHOR_RPC_URL=http://127.0.0.1:8545
ANCHOR_CONTRACT_ADDRESS=0x...   (from deployments/localhost.json)
ANCHOR_PRIVATE_KEY=0x...        (Hardhat account #0's key, local chain only)
ANCHOR_INTERVAL_MINUTES=10
```

**Step 4. Tell the frontend about it.** Add these to `frontend/.env`:

```
VITE_ANCHOR_RPC_URL=http://127.0.0.1:8545
VITE_ANCHOR_CHAIN_ID=31337
VITE_ANCHOR_CONTRACT_ADDRESS=0x...   (same address)
```

**Step 5. Restart the backend and frontend.** The backend anchors 5 seconds after starting, then every 10 minutes. To anchor right now:

```bash
cd backend
npm run anchor:now
```

**Step 6. Check it.** In the app, go to **Security** and look at the **Integrity** panel. It should say your vault is verified against the blockchain.

To use the public **Sepolia** test network instead, fill in `blockchain/.env` (see `.env.example`), run `npm run deploy:sepolia`, and use the Sepolia values shown in `frontend/.env.example`.

### 4.5 (Optional) Install the browser extension

1. Open Chrome and go to `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the `extension/` folder.
4. Log in to the web app, then use the NexLock icon in the toolbar on a login page.

### 4.6 Put it online (Railway, free plan)

This gives NexLock a public address like `https://nexlock-production.up.railway.app`, so anyone can use it.

**How it is set up:** the Railway project has two parts:
- **nexlock:** one server that runs the API **and** shows the website. Both share one address, so login cookies work in every browser.
- **Postgres:** the database.

The `Dockerfile` and `railway.json` in this folder already tell Railway how to build and run it. Your `.env` files are never uploaded (`.railwayignore`).

**Free plan, in short:** $0 a month, no credit card, $5 of usage each month. The server sleeps after 5–10 minutes with no visitors, and the next visit takes a few seconds to wake it. Open the site a minute before a demo.

**Steps** (about 20 minutes):

1. **Make an account.** Go to [railway.com](https://railway.com) and sign up **with GitHub**. Railway gives the full trial only to verified GitHub accounts.

2. **Install the Railway tool and log in:**
   ```bash
   brew install railway      # or: npm install -g @railway/cli
   railway login
   ```

3. **Create the project.** In the NexLock folder, run:
   ```bash
   cd ~/College/NexLock
   railway init              # choose "Empty project", name it nexlock
   ```

4. **Add the database.** Run `railway open` to open the dashboard. Click **+ Create**, then **Database**, then **PostgreSQL**.

5. **Add the app service and give it an address.**
   - Click **+ Create**, then **Empty Service**, and rename it to `nexlock`.
   - In that service, go to **Settings → Networking** and click **Generate Domain**. Accept the port it suggests.
   - Copy the address it shows.

6. **Set the variables.** First make three **different** secrets: run `openssl rand -base64 48` three times. Then open the **nexlock** service, go to **Variables → Raw Editor**, paste this and fill in your values:
   ```
   DATABASE_URL=${{Postgres.DATABASE_URL}}
   FRONTEND_URL=https://<your address from step 5>
   JWT_SECRET=<first secret>
   REFRESH_JWT_SECRET=<second secret>
   COOKIE_SECRET=<third secret>
   TRUST_PROXY=1
   ```
   - Type `DATABASE_URL` exactly as shown; Railway fills in the real database address itself.
   - `FRONTEND_URL` must start with `https://` and have **no** `/` at the end.

7. **Deploy.** Back in the terminal, in the NexLock folder:
   ```bash
   railway link              # pick the nexlock project, then the nexlock service
   railway up                # uploads and builds (3–6 minutes)
   ```

8. **Check it.**
   - Open `https://<your address>/health`. It should say `{"status":"ok",...}`.
   - Open `https://<your address>`, create an account and save an item.

**To update later:** run `railway up` again. New database migrations are applied automatically.

> **Security warning:** keep the three secrets only in Railway's Variables page. Never put them in a file in the project, in the README or in a chat. If one leaks, replace it in Railway; everyone will then have to log in again. Never use the public Hardhat test key for anchoring on Sepolia.

**Optional: blockchain anchoring.** Deploy the contract to Sepolia (section 4.4) with a **new** test wallet. Then add the `ANCHOR_*` and `VITE_ANCHOR_*` variables and run `railway up` again. [DEPLOY.md](DEPLOY.md) has the full list.

**If it goes wrong:**

| What you see | What to do |
|---|---|
| Logs say `Invalid server configuration` | A variable is missing, or a secret is shorter than 32 characters. The log line names it. |
| Login does nothing, or says "CSRF Protection: Origin mismatch" | `FRONTEND_URL` doesn't exactly match the address in the browser. |
| `Can't reach database server` | Check `DATABASE_URL` is `${{Postgres.DATABASE_URL}}` and Postgres is running. |
| Logs say `Error: P3009 ... migration ... failed` | An earlier deploy left a failed migration in the online database. If the database holds nothing you need (a new deploy), delete the **Postgres** service, add a new one named `Postgres`, re-link `DATABASE_URL` and deploy again. |
| Site stopped late in the month | The free $5 ran out. It comes back next month. |

Logs: dashboard → **nexlock** → **Deployments** → **View logs**, or `railway logs`. For more detail, see [DEPLOY.md](DEPLOY.md).

---

## 5. How to run the tests

Start the backend first (section 4.2). Then, from the `backend/` folder:

| Test | Command | What it checks |
|---|---|---|
| Security | `API_URL=http://localhost:5001/api node test_security.js` | 30+ checks: bad or unencrypted input, role abuse in teams, key rotation on removal, vault changes without a fingerprint, stealing another user's item ID, emergency-access steps, 2FA code reuse, refresh-token reuse, hidden server headers. |
| Enterprise | `API_URL=http://localhost:5001/api node test_enterprise.js` | Teams, roles, key rotation, emergency access (15 checks). |
| Integrity | see below | The full blockchain anchoring flow and 9 different tampering attacks (20 checks). |
| Smart contract | `cd blockchain && npm test` | The contract can only append, never overwrite (4 checks). |

The integrity test needs the local blockchain from section 4.4 running and the backend started with the `ANCHOR_*` settings:

```bash
API_URL=http://localhost:5001/api ANCHOR_RPC_URL=http://127.0.0.1:8545 \
ANCHOR_CONTRACT_ADDRESS=0x... ANCHOR_PRIVATE_KEY=0x... npx tsx test_integrity.mts
```

It pretends to be a hacker with full database access (edits items, deletes them, rolls the vault back, forges fingerprints, rewrites the activity log) and confirms that **every** attack is detected.

> ⚠️ The login rate limit is real, so running the security test many times in a row can lock you out for 15 minutes. Restart the backend to reset it during development.

Last results: security ✅ all pass · enterprise ✅ 15/15 · integrity ✅ 20/20 · contract ✅ 4/4 · frontend and backend type-check and build cleanly.

---

## 6. Everything that was changed and why

The changes happened in ten rounds. Each item says **what was wrong** (or missing) and **what was done**.

### Round 1: Fixed the biometric login bypass

| Problem | Fix |
|---|---|
| The "biometric" (passkey) login did not actually check the passkey signature. Anyone who knew an email could log in as that person. | Replaced with real WebAuthn verification (`@simplewebauthn/server`). Each login now needs a fresh, one-time **challenge** stored in the database, and the signature must match the registered passkey. Tested: forged and replayed logins are both rejected and create no session. |

### Round 2: Fixed all the other security issues found in the review

**Login and sessions**

- Tokens now only accept the `HS256` algorithm and are checked against a `tokenVersion`, so logging out or changing a password really ends old sessions.
- **Refresh-token rotation**: each refresh gives a new token; reusing an old one cancels the session (this catches stolen tokens).
- Sessions have a hard **30-day maximum**.
- 2FA codes can be used **only once** (`lastTotpStep`), so a code someone sees over your shoulder is useless.
- Turning on 2FA twice is blocked.
- Logging in with an unknown email takes the same time and returns the same kind of answer as a real one, so attackers can't find out who has an account.
- Added `GET /auth/me`, so a page refresh restores your session from the secure cookie instead of storing tokens in the browser.

**Server hardening**

- New `src/config.ts` checks every setting at startup and stops the server if a secret is weak or missing.
- **Rate limits** on login (15 per 15 min), sensitive actions (10 per 15 min), lookups and the general API.
- **Input validation** (zod) on every request, so malformed or oversized data is rejected.
- Removed the `x-powered-by` header, limited request size to 1 MB, and gave clean JSON errors.
- Activity is now logged for all important account events.

**Encryption**

- Every encrypted item now uses **AAD** (it is bound to its id, type and field). Old items are upgraded automatically the first time you unlock, and after that the device refuses old-format data, so an attacker can't "downgrade" you.
- Sharing keys upgraded to **RSA-OAEP 3072-bit**. Your private key is stored encrypted and loaded as **non-extractable**, so even malicious page scripts can't export it.

**Teams and emergency access**

- Only the team **owner** can make someone an admin.
- When a member is removed, the **team key is rotated** for everyone remaining, in one database transaction, so the removed person's copy becomes useless.
- Emergency access follows strict steps (nominate → request → approve → retrieve), every release is logged, revoking is final, and the locked key is never shown to the wrong person.
- Implemented the parts of the Sharing page that were only placeholders (generating keys, creating a team, inviting).

**Frontend**

- Copied passwords are cleared from the clipboard after 30 seconds.
- The password generator now uses unbiased randomness (rejection sampling).
- The 2FA QR code is now made **in your browser**; before, your 2FA secret was sent to an outside website to draw the QR code.
- Fonts are now bundled with the app instead of loaded from Google, so no outside site sees your visits.
- A strict **Content Security Policy** (CSP) is added to production builds, which blocks injected scripts.
- Several browser tabs no longer fight over refreshing the session (they coordinate with Web Locks).

**Browser extension**

- The extension now checks the real website address before filling anything: HTTPS only (or localhost), exact domain or a true subdomain. Lookalike phishing sites get nothing.
- It only fills the top-level page (not hidden frames) and only one visible password field.

### Round 3: Fixed the remaining issues

- Passkey registration in Settings now uses the real browser passkey flow.
- Emergency access uses the new RSA helpers, checks the key it receives, and wipes it from memory afterwards.
- The admin console rotates team keys properly on removal.
- Tests updated (`test_security.js`, `test_enterprise.js`) and a `.gitignore` added so `.env` can't be committed by accident.

### Round 4: Added blockchain integrity anchors

New files and what they do:

| File | Purpose |
|---|---|
| `blockchain/contracts/NexLockAnchor.sol` | The smart contract. Only the NexLock anchorer can write; it can only **add** the next epoch, never change an old one. |
| `backend/src/integrity/merkle.ts` | Builds Merkle trees and proofs. |
| `backend/src/integrity/leaves.ts` | Defines exactly what goes into each fingerprint. |
| `backend/src/integrity/anchor.service.ts` | Every few minutes: collects every user's latest fingerprint, builds the global tree, writes its root on-chain, and waits for confirmation. Skips if nothing changed. Recovers safely after a crash. |
| `backend/src/integrity/integrity.controller.ts` | Saves each vault change and its signed fingerprint **together** (atomically). Rejects out-of-date changes. Serves proofs to the browser. |
| `backend/src/utils/audit.ts` | Turned the activity log into a hash chain. |
| `frontend/src/utils/integrity.ts` | The browser-side checker: verifies signatures, Merkle proofs against the chain, rollback, and the full log chain. |
| `frontend/src/components/IntegrityPanel.tsx` | Shows the result in **Security → Integrity**. |
| `backend/test_integrity.mts` | Simulates 9 real attacks and confirms all are caught. |

Database changes (applied as new, additive migrations, so no existing data is deleted): `VaultCommitment`, `AnchorEpoch`, `AnchorLeaf`, `WebAuthnChallenge`, plus chain fields on `ActivityLog` and `lastTotpStep` on `User`.

### Round 5: Redesigned the website ("Cyber-Security Minimalist")

The old design used generic gradients, purple and blue glows and blurry blobs. It now has one consistent dark style:

- **Colours:** near-black background (`#090A09`) with a soft vignette, one green accent (`#00E65B` / `#10B981`), light grey text. Amber and red are kept only for warnings and danger.
- **Fonts:** Inter for normal text, JetBrains Mono for small uppercase "technical" labels.
- **New landing page** (`frontend/src/components/landing/`):
  - Floating navigation bar with **Login** and a white **Create vault** button (made pill-shaped and fixed in Round 8).
  - Big two-line headline and a glowing green **Create your vault** button.
  - A full-screen 3D **hallway of filing cabinets** (`VaultCorridor.tsx`) with drawers pulled open and papers flying, representing "everyone else's messy data".
  - A soft green light at the end of the hallway, and four labels under the button: *Zero-knowledge vault*, *On-chain integrity*, *Phishing-aware autofill*, *Team key isolation*.
  - The view shifts slightly as you move the mouse (parallax).
  - On phones, the scene is simplified and the labels stack under the button.
  - Animations are turned off for people who set "reduce motion" in their system settings.
  - Sections below explain how it works, the security specs, integrity checking and teams.
- **Login, Register and Lock screens** now show the same hallway, dimmed, behind a glowing card, with a **Home** button. The form logic is unchanged.
- **Sidebar and app pages**: plain logo, neutral menu with a thin green bar on the active item, and no more purple/blue accents.

### Round 6: 3D models for cards, logins and notes (three.js)

When you open a saved item, or add/edit one, NexLock now shows it as a **3D model** you can spin. Every model works the same way: **drag to spin, click to interact**. It tilts toward your mouse and floats gently (this stops if your system has "reduce motion" on).

| Item | 3D model | What it shows | Click does |
|---|---|---|---|
| **Card** | A payment card with real proportions (85.60 × 53.98 mm), chip and glossy finish | Front: name, number, expiry, network name. Back: magnetic stripe and security code. Style follows the number: Visa (black/green), Mastercard (graphite), Amex (silver), Discover (dark green). | Flips the card |
| **Login** | A metal padlock | The site (from the URL, e.g. `github.com`), your username, and a **password strength meter**. The keyhole and meter glow **red (weak)**, **amber (fair)** or **green (strong)**. | Opens the shackle |
| **Secure note** | A small stack of paper with a glowing green seal | The note's title and its first lines, fading out | Lifts the top sheet |

**How it's built:** `three.js` with `@react-three/fiber` (React bindings for three.js). Files are in `frontend/src/components/three/`:

- `shared.tsx`: pieces all models use: the 3D stage and lights, drag/click/tilt behaviour, the shadow, and the safe "texture" helper (explained below).
- `Card3D.tsx` + `cardFaces.ts`: the card model, and the drawing of its front and back.
- `Lock3D.tsx`: the padlock model and its engraved face.
- `Note3D.tsx`: the paper stack, the curled top sheet and the seal.
- `frontend/src/utils/passwordStrength.ts`: one shared strength rule. The Security Auditor uses it too, so the padlock colour and the auditor always agree:
  - **Weak:** under 12 characters, or fewer than 3 kinds of character (upper case, lower case, digits, symbols).
  - **Strong:** 16+ characters using all 4 kinds.
  - **Fair:** everything in between.

**How the text gets onto the models:** each model's details are drawn onto a hidden 2D canvas, and that drawing is wrapped onto the 3D shape as its "paint" (a *texture*).

**Privacy stays the same:**

- **Card:** the number is masked (`•••• •••• •••• 1234`) and the CVC hidden unless you press the eye button. Showing the CVC flips the card. In the add/edit form, the card flips over while you type the CVC.
- **Login:** the password itself is **never drawn**. The padlock only shows its strength and length. Pressing *show password* opens the padlock.
- **Note:** shows only the same text the note view already shows.
- When you close an item, its drawing is wiped and freed from graphics memory. Nothing is downloaded from the internet to draw any model.

**Speed:** three.js (about 240 kB compressed) loads **only when a 3D model is shown**, so the rest of the app doesn't get slower.

**Safety net:** if a device has no WebGL (3D graphics support), the models are skipped and the normal fields still work.

**On the landing page too:** a new section, **"Inside the vault"** (`frontend/src/components/landing/VaultShowcase.tsx`), shows all three models side by side with **made-up demo data**: a Visa ending in 4242, a GitHub login and a "Recovery codes" note. You can spin and click them just like in the app. It is linked as **Vault** in the top menu. three.js is only downloaded when you scroll near this section, so the landing page still opens fast.

### Round 7: Bug fixes found while testing

| Problem you saw | Why it happened | What was done |
|---|---|---|
| **"Failed to save vault item. Please check your data."** when saving a card | Right after you unlock, the browser loads the vault and checks its fingerprint. That load had failed once (it ran while the old backend was still running). After a failed load the vault stays **read-only** for safety, so every save was refused. The form then hid the real reason behind a generic message. | **1.** Before refusing a save, the vault now **retries the load once** (`frontend/src/store/vault.store.ts`). It still refuses if the integrity check really found tampering; that is on purpose. **2.** The add/edit form now shows the **real reason** a save failed (`ItemModal.tsx`). |
| **3D card didn't appear after saving** | The model was working, but a newly saved item wasn't opened. You had to click it in the list first. | A newly saved item now **opens automatically** with its 3D model (`App.tsx`). If you're on a list that wouldn't show it (e.g. *Logins* while adding a card), it switches to *All items*. |
| A 3D model could fail **silently** | The safety net that hides a broken 3D model didn't log anything. | It now logs `3D model failed to render…` with the reason in the browser console (`components/three/shared.tsx`). |

**How these were tested:** the real frontend code was run against a test copy of the server. A failed vault load was forced on purpose, then a login, a card and a note were all saved successfully. Then a real Chrome browser was driven through the whole flow (sign up → add card → save) and the card's page opened by itself with the 3D model. All test accounts were deleted afterwards.

### Round 8: Branding and landing page polish

| Change | What you'll see | Where it lives |
|---|---|---|
| **New logo** | The NexLock mark (two green hexagonal links joined by a diagonal band) with the wordmark **nex**lock. It was traced from the original PNG into a vector, so it stays sharp at any size and has no white box around it. It's used in the navigation bars, the sidebar, the footer and the loading screen. | `frontend/src/components/Logo.tsx` (reusable logo), `frontend/public/nexlock-mark.svg` (mark only) |
| **Favicon and app icons** | The green mark is now the browser-tab icon. PNG versions exist for browsers that don't show SVG icons, plus dark-background icons for phone home screens and installed apps. The browser theme colour is now the site's dark `#090A09` instead of the old blue. | `frontend/public/favicon.svg`, `favicon-32.png`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`, `manifest.json`, `index.html` |
| **Simpler hero** | The glowing green cabinet in the middle of the hero was removed, so the page is calmer and **Create your vault** is a plain green button that's easy to see. The headline is centred on the screen and the four feature labels sit in one row under the button. | `frontend/src/components/landing/Landing.tsx`, `VaultCorridor.tsx` |
| **Pill-shaped, fixed navigation bar** | The bar is fully rounded at the sides. On the landing page it stays at the top while you scroll and turns slightly more solid once you do. The section links (Product, Vault, Security, Integrity, Teams) are in the centre, the logo on the left, Login and Create vault on the right. | `Landing.tsx` (`LandingNav`), `AuthShell.tsx` |
| **"You are here" highlight** | The link for the section you're reading turns white with a glowing green underline. At the top of the page none is highlighted; at the very bottom, **Teams** is (it's too short to reach the top). Screen readers announce it as the current section. | `Landing.tsx` (`LandingNav`) |
| **Smooth section jumps** | Clicking a link scrolls smoothly to the section, and its heading lands just below the bar instead of hidden under it. People with "reduce motion" switched on get an instant jump instead. | `frontend/src/index.css` |

**How it was checked:** screenshots in Chrome at desktop and phone sizes, at the top of the page and scrolled to different sections. The highlighted link was read back from the page each time (top: none, vault: Vault, security: Security, bottom: Teams).

### Round 9: Works on phones, and loads faster

**What was wrong:** the vault app was built only for big screens. On a phone, the sidebar (240 px) and the item list (320 px) took the whole width, so item details were squeezed off the screen. The landing page hid its section links on phones and gave no other way to reach them. Also, every visitor downloaded the whole app at once (one 791 kB file), including the Ethereum library and pages they might never open.

**Phone layout** (phones and small tablets, under 768 px wide; bigger screens look exactly as before):

| Part | What changed | Files |
|---|---|---|
| **Landing page menu** | A **menu button** (three lines) sits next to *Create vault*. It opens a drop-down with the section links and Login. The section you are reading is marked with a green dot, and picking a link closes the menu. **Esc** also closes it. | `frontend/src/components/landing/Landing.tsx` |
| **Vault app top bar** | A slim bar at the top shows a **menu button**, the name of the current page and a green **+** to add an item. | `frontend/src/App.tsx` |
| **Sidebar becomes a drawer** | The sidebar slides in from the left when you tap the menu button. Tap outside it, tap **X**, press **Esc** or pick a page to close it. Its buttons are bigger so they are easier to tap. | `frontend/src/components/Sidebar.tsx` |
| **List, then details** | A phone shows **either** the item list **or** one item, never both squeezed together. Tap an item to open it, and tap the **back arrow** to return to the list. | `VaultList.tsx`, `DetailView.tsx` |
| **Add/edit form** | It opens as a sheet that slides up from the bottom of the screen and leaves room for the iPhone home bar. | `ItemModal.tsx`, `frontend/index.html` (`viewport-fit=cover`) |
| **Other pages** | Security, Settings, Sharing, Emergency, Activity Logs and Admin use less padding on phones. Their headers wrap instead of overflowing. Wide tables (Activity Logs, Admin) scroll sideways inside their box instead of stretching the page. | those view files, `IntegrityPanel.tsx` |

**Speed:**

| What | Before | After |
|---|---|---|
| JavaScript downloaded before the first page appears | 1 file, 791 kB (262 kB compressed) | 3 files, 447 kB (143 kB compressed) |
| Ethereum library (`ethers`, 267 kB) | Always downloaded | Only when the anchor check runs (Security page, with anchoring configured) |
| Security, Settings, Sharing, Emergency, Logs, Admin pages | Always downloaded | Each one downloads the first time you open it (Settings brings the QR-code and passkey code with it) |
| React and the animation library | Mixed into the app file | Kept in their own files, so after an app update the browser can reuse them from its cache |
| 3D library (three.js, about 900 kB) | Already loaded only with a 3D model | Unchanged. The build's size warning was raised to 1000 kB because this file is never part of the first download. |

How this is done: `React.lazy` for the pages (`App.tsx`), `await import('ethers')` in `frontend/src/utils/integrity.ts`, and `manualChunks` in `frontend/vite.config.ts`.

**How it was checked:**
- The type checker and the production build pass.
- A script drove Chrome at **iPhone size (390 × 844)** and at **desktop size (1440 × 900)**. It went through these steps:
  1. Open the landing page and open its menu.
  2. Sign up and add a login.
  3. Open the login, go back to the list and open the drawer.
  4. Visit Security, Settings, Activity Logs and Team Sharing.
- On every screen it measured whether anything was wider than the phone. Nothing was.
- No errors appeared in the console.
- The test accounts were deleted afterwards.

### Round 10: Ready to deploy on Railway

**What was missing:** NexLock only ran on your own computer, with the website and the API on two different addresses (ports 5173 and 5001). Online, two different addresses make browsers (especially Safari) block the login cookie.

**What was done:**

| Change | Why | Files |
|---|---|---|
| **The server can also serve the website.** When `FRONTEND_DIST` points at the built website, the backend serves it. Any page address that isn't `/api` gets the app. | Site and API share one address, so login cookies work everywhere. It also means one service on Railway instead of two. | `backend/src/server.ts`, `backend/src/config.ts` |
| **One security policy for both.** The server's security rules (CSP) now match the website's own. That includes permission to run Argon2id as WebAssembly, and to read the anchor contract from the browser. Embedding the site in other pages is blocked. | Otherwise the server's stricter rules would have blocked password hashing in the browser. | `backend/src/server.ts` |
| **Compression and caching.** Responses are gzipped, so the app's JavaScript downloads at about a third of its size. Files with a version code in their name are cached for a year. The main page is always re-checked, so a new deploy shows at once. | Faster loading, especially on phones. | `backend/src/server.ts` (new package: `compression`) |
| **Relative API address.** The website can be built with `VITE_API_URL=/api`, meaning "same address as the site". | Needed for the one-address setup. | `frontend/vite.config.ts` |
| **Dockerfile and Railway config.** These build the website and the API, apply database migrations on every start, and give Railway a health check (`/health`). | Railway (or any Docker host) can build and run NexLock with no manual steps. | `Dockerfile`, `railway.json` |
| **Secrets stay local.** `.env` files are listed in `.railwayignore` and `.dockerignore`, so they are never uploaded. On Railway, secrets are set as variables in the dashboard. | Uploading `.env` would put your real secrets into the build. | `.railwayignore`, `.dockerignore` |
| **Prisma moved to normal dependencies.** | The server runs database migrations when it starts, so the migration tool must be inside the final container. | `backend/package.json` |
| **Logout shows the login form.** | Before, logout returned to whichever auth page was open last (often **Register**), so login looked broken. | `frontend/src/App.tsx` |

**How it was checked:**
- Both projects pass the type checker.
- The website was built exactly as the Dockerfile builds it (`VITE_API_URL=/api`) and served by the backend in production mode on a test port.
- Chrome then went through sign-up, saving an item, logout, login and every tool page, at phone size and desktop size. There were no console errors and no blocked requests.
- Page addresses return the app. Unknown `/api` paths and missing files return 404. JavaScript is gzipped.
- The test accounts were deleted afterwards.
- **Not tested:** the Docker build itself, because Docker is not installed on this computer. Railway runs it on its own servers.

**Next:** follow [DEPLOY.md](DEPLOY.md).

---

## 7. Troubleshooting: common problems and fixes

| What you see | What to do |
|---|---|
| The page still looks old after an update | Hard reload: **Cmd + Option + R** (Safari) or **Cmd/Ctrl + Shift + R** (Chrome). Make sure the address is `http://localhost:5173`. |
| "Failed to save…" or another error when saving | Read the message in the form: it now gives the real reason. If it mentions the server, check the backend terminal is running. Then reload the page and unlock again. |
| "Vault integrity check failed, so changes are disabled" | NexLock found that the vault on the server doesn't match what your device signed. Open **Security → Integrity** to see the details. Don't ignore it: this is the protection working. |
| The browser tab still shows the old icon | Browsers cache favicons stubbornly. Close the tab and open the site again; if that doesn't work, clear the browser cache. |
| The 3D model doesn't show | Open the item from the list. If it still doesn't show, open the browser console (Safari: **Develop → Show JavaScript Console**; Chrome: **View → Developer → JavaScript Console**) and look for `3D model failed to render`. |
| On a phone, the item details are missing | That is by design. Phones show the list first. Tap an item to open it, and tap the back arrow to return. The menu button (top left) opens the sidebar. |
| A page shows "Loading" for a moment the first time you open it | Normal. Pages like Settings now download only when first opened, which makes the first visit faster. |
| The backend refuses to start | Read the first error line. It's usually a missing or weak secret in `backend/.env` (each must be 32+ characters and all three must be different). See section 4.2. |
| "Too many requests" when logging in | The login rate limit is working (15 tries per 15 minutes). Wait, or restart the backend during development. |

---

## 8. What is still left to do

1. **Restart the backend after updating.** An old running build doesn't have these fixes and doesn't send vault fingerprints. Run `npm run build && npm start` (or `npm run dev`) in `backend/`.
2. **Replace placeholder secrets** in `backend/.env` with real random ones (`openssl rand -base64 48`).
3. **Test everything by hand in a real browser**: 2FA, passkeys, sharing, emergency access, the extension, and opening the app in two tabs at once. (Sign up, saving items and the 3D models were tested in Chrome; Safari still needs a manual check.)
4. **Put it online:** follow [DEPLOY.md](DEPLOY.md) (Railway, free plan). **Optional:** deploy the contract to Sepolia so anyone can see the proofs on Etherscan; DEPLOY.md shows the extra variables.
5. **Check on a real phone.** The phone layout was tested in Chrome's phone mode. Open the site on your own phone to confirm it. Use your computer's local network address, for example `http://192.168.1.20:5173`, and start Vite with `npm run dev -- --host`. Then point both sides at that address while testing: set `VITE_API_URL` in `frontend/.env` to the computer's address (for example `http://192.168.1.20:5001/api`). Set `FRONTEND_URL` in `backend/.env` to the address the phone opens. Otherwise the backend refuses the phone's requests.
6. **Remember:** this project has not had a professional security audit. Don't store real, important passwords in it yet.

---

## 9. Glossary: the technical words explained

| Word | Simple meaning |
|---|---|
| **Encryption** | Scrambling data so only someone with the right key can unscramble it. |
| **Zero-knowledge** | The server stores your data but can't read it, because only you have the key. |
| **Master password** | The one password you remember. Everything else is unlocked from it. |
| **Argon2id** | A deliberately slow, memory-hungry way to turn a password into a key, so guessing is very expensive. NexLock uses 64 MB of memory and 3 passes. |
| **AES-256-GCM** | A very strong, standard encryption method. "GCM" also detects if the locked data was changed. |
| **AAD** | Extra information "glued" to a locked item (like its id). If someone moves the item somewhere else, unlocking fails. |
| **HMAC** | A way to make a signature or derive a new key using a secret key. |
| **Hash** | A short fingerprint of some data. Change one letter and the fingerprint completely changes. You can't get the data back from it. |
| **Merkle tree / root** | A way to combine many fingerprints into one ("the root"). A **Merkle proof** is a short list of hashes that proves one item is included in the root without revealing the others. |
| **Commitment** | Your browser's signed statement: "my vault, at version number N, has this fingerprint". |
| **Rollback attack** | When an attacker replaces your data with an older copy (for example, to bring back a password you changed). |
| **Hash chain** | A list where each entry includes the fingerprint of the one before, so you can't change or delete one entry without breaking everything after it. |
| **Blockchain / Ethereum** | A public record copied across thousands of computers. Once something is written there, nobody can change it. |
| **Smart contract** | A small program that lives on the blockchain. `NexLockAnchor` just stores fingerprints in order. |
| **Epoch** | One "round" of anchoring: one global fingerprint written to the chain. |
| **RPC** | The address your app uses to talk to a blockchain. |
| **Hardhat** | A tool for running a private test blockchain on your own computer. |
| **Sepolia** | A free public Ethereum test network (not real money). |
| **RSA-OAEP** | A public-key encryption method: anyone can lock something with your public key, but only your private key can unlock it. Used for sharing. |
| **TOTP / 2FA** | The 6-digit codes from an authenticator app that change every 30 seconds. |
| **WebAuthn / passkey** | Logging in with Touch ID, Face ID, Windows Hello or a security key instead of only a password. |
| **JWT** | A signed login token that proves who you are for a short time. |
| **Refresh token rotation** | Each time your login is renewed you get a brand-new token, and reusing an old one is treated as theft. |
| **httpOnly cookie** | A cookie that page scripts can't read, so injected scripts can't steal your login. |
| **CSP** | Content Security Policy: rules telling the browser which scripts are allowed to run, which blocks injected code. |
| **Rate limiting** | Allowing only a certain number of attempts in a time period, to slow down attackers. |
| **Phishing** | A fake website pretending to be a real one to steal your password. |
| **Favicon** | The small icon shown in the browser tab, bookmarks and history. |
| **Scroll-spy** | A navigation bar that highlights the link for the section currently on screen. |
| **Responsive design** | One website that rearranges itself to fit any screen, from a phone to a large monitor. |
| **Code splitting / lazy loading** | Cutting the app's code into pieces and downloading each piece only when it's needed, so the first page appears sooner. |
| **Docker / container** | A sealed box holding the app plus everything it needs to run, so it behaves the same on any server. The `Dockerfile` is the recipe for that box. |
| **Deploy** | Putting the app on a server on the internet so other people can use it. |
| **Drawer** | A side menu that slides in over the page on small screens and hides again when you're done. |
| **WebGL** | The browser feature that draws 3D graphics. The 3D models need it. |
| **Prisma / migration** | Prisma is the tool the backend uses to talk to the database. A migration is a saved step that changes the database structure. |
