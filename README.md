# NexLock

NexLock is a **zero-knowledge password manager**. You save your passwords, cards, notes and files in it, and they are locked (encrypted) **inside your browser** before they are sent anywhere. The server only ever stores scrambled data it cannot read.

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
- **Phishing-aware browser extension**: it logs in to your vault, decrypts it inside the browser with the same zero-knowledge crypto as the website, and fills a password only if the page's address really matches the saved one (HTTPS only, exact domain or real subdomain). It checks the vault's integrity too, and locks itself after 15 minutes.
- **Encrypted files** (the NexVault feature): upload documents and photos to your vault. Each file is encrypted in your browser with its own key before upload, and its fingerprint is part of your vault's fingerprint, so a changed or swapped file is caught. See section 4.8.
- **Phone approval** for your most important logins: their passwords are locked with a key that only your phone holds. Your laptop, the extension and the server can't open them until you tap **Approve** on the phone, so even someone who knows your master password can't get them. See section 4.7.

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
| `backend/` | Stores the encrypted vault and encrypted files, handles login, 2FA, passkeys, sharing, emergency access, the activity log, and writes fingerprints to the blockchain. | `src/server.ts`, `src/config.ts`, `src/controllers/`, `src/integrity/`, `prisma/schema.prisma` |
| `frontend/` | Everything you see. Does **all** the encryption and decryption, and checks the blockchain proofs. | `src/utils/crypto.ts`, `src/utils/integrity.ts`, `src/utils/approvalCrypto.ts`, `src/store/`, `src/components/` |
| `blockchain/` | The `NexLockAnchor` contract: an append-only list of global fingerprints, one per "epoch". | `contracts/NexLockAnchor.sol`, `scripts/deploy.js` |
| `extension/` | Logs in to your vault, decrypts it inside the browser, and fills a login only on the site it was saved for. Reuses the web app's crypto code. | `src/popup.ts`, `src/lib/vault.ts`, `src/lib/approval.ts`, `src/lib/origin.ts`, `src/content.ts`, `src/static/manifest.json`, `build.mjs` |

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

**Build it once.** The extension is written in TypeScript and shares the web app's crypto code, so it needs a quick build:

```bash
cd extension
npm install
npm run build        # creates extension/dist/
```

The frontend's packages must be installed too (`npm install` in `frontend/`), because the build takes the crypto code from there.

**Load it in Chrome:**
1. Go to `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the **`extension/dist`** folder. Not `extension/` itself.
4. Pin it: click the puzzle icon in the toolbar, then the pin next to NexLock.

**First use:**
1. Click the NexLock icon (or press **Alt+Shift+L**).
2. Enter your NexLock site's address, for example `https://nexlock-production.up.railway.app`, or `http://localhost:5001` when running locally. Chrome asks to let NexLock talk to that one site: click **Allow**.
3. Log in with your email and master password, plus your 2FA code if you turned 2FA on.

**Everyday use:**
- **Filling:** on a login page, click the icon. Logins for that site are listed first under **On this site**; press **Fill**, or just **Enter**. Logins for other sites show no Fill button.
- **Copying:** the two small buttons copy the username or the password. A copied password is wiped from the clipboard after 30 seconds.
- **Locking:** the vault locks by itself after 15 minutes without use (you can change this at the bottom), when your screen locks, or when the browser closes. Unlocking only needs your master password.
- **Phone approval:** logins marked **Phone approval** ask your phone first. The popup shows a 6-digit code; approve on the phone when it shows the same code (section 4.7).
- **Integrity:** the green **VERIFIED** badge means the vault the server sent matches your own signed fingerprint, the same check the web app does.

After changing the extension's code, run `npm run build` again and press the reload icon on the NexLock card in `chrome://extensions`. While developing, `npm run watch` rebuilds on every save.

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
   - In that service, go to **Settings → Networking** and click **Generate Domain**. If it asks for a port, use `8080` (the port Railway gives the server; the deploy log shows it as `running secure on port 8080`).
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
   - **Replace everything in `< >`, including the brackets.** For example, `JWT_SECRET=<first secret>` must become `JWT_SECRET=` followed by the 64 characters `openssl` printed. Pasting the example text as it is was the cause of a real failed deploy.
   - Type `DATABASE_URL` exactly as shown; Railway fills in the real database address itself. `Postgres` must match the name of the database tile.
   - `FRONTEND_URL` is your **public** domain from step 5 (ending in `.up.railway.app`), not the `.railway.internal` one. It must start with `https://` and have **no** `/` at the end.
   - Click **Update Variables**, then the **Deploy** / **Apply changes** banner at the top. Railway doesn't use new variables until you do.

7. **Deploy.** Choose one way:
   - **From the terminal:** in the NexLock folder, run:
     ```bash
     railway link              # pick the nexlock project, then the nexlock service
     railway up                # uploads and builds (3–6 minutes)
     ```
   - **From GitHub:** push the project to a GitHub repository and connect it to the nexlock service (**Settings → Source**). Every push then deploys automatically.

   The deploy log starts with a **startup check**. It lists each setting as `set (N characters)`, `EMPTY` or `MISSING`, and never prints the values. With correct settings, the secrets show 64 characters each.

8. **Check it.** The deploy log should end with:
   ```
   All migrations have been successfully applied.
   NexLock Backend running secure on port 8080
   Serving the web app from /app/frontend/dist
   ```
   Then:
   - Open `https://<your address>/health`. It should say `{"status":"ok",...}`.
   - Open `https://<your address>`, create an account and save an item.

**To update later:** run `railway up` again, or push to GitHub if you deploy from there. New database migrations are applied automatically.

> **Security warning:** keep the three secrets only in Railway's Variables page. Never put them in a file in the project, in the README or in a chat. If one leaks, replace it in Railway; everyone will then have to log in again. Never use the public Hardhat test key for anchoring on Sepolia.

**Optional: blockchain anchoring.** Deploy the contract to Sepolia (section 4.4) with a **new** test wallet. Then add the `ANCHOR_*` and `VITE_ANCHOR_*` variables and run `railway up` again. [DEPLOY.md](DEPLOY.md) has the full list.

**If it goes wrong:**

| What you see | What to do |
|---|---|
| Startup check shows `DATABASE_URL: MISSING` or `EMPTY` | The variable is missing on the **nexlock** service, or `${{Postgres.DATABASE_URL}}` points to a wrong name. Re-add it: type `${{` and pick **Postgres → DATABASE_URL** from the list. Then click **Deploy**. |
| Logs say `Invalid server configuration`, or the startup check shows secrets of 14–15 characters | A variable is missing, or a secret is too short (it needs 32+ characters). 14–15 characters means the example text `<first secret>` was pasted instead of a real secret. |
| The page says "Application failed to respond" | The public domain points to the wrong port. **Settings → Networking**: set the domain's port to `8080`. |
| Login does nothing, or says "CSRF Protection: Origin mismatch" | `FRONTEND_URL` doesn't exactly match the address in the browser. |
| `Can't reach database server` | Check `DATABASE_URL` is `${{Postgres.DATABASE_URL}}` and Postgres is running. |
| Logs say `Error: P3009 ... migration ... failed` | An earlier deploy left a failed migration in the online database. If the database holds nothing you need (a new deploy), delete the **Postgres** service, add a new one named `Postgres`, re-link `DATABASE_URL` and deploy again. |
| Site stopped late in the month | The free $5 ran out. It comes back next month. |

Logs: dashboard → **nexlock** → **Deployments** → **View logs**, or `railway logs`. For more detail, see [DEPLOY.md](DEPLOY.md).

### 4.7 (Optional) Turn on phone approval

Phone approval makes your phone the key for logins you choose (your bank, your email). Their passwords can then only be shown, copied or filled after you approve on the phone. The "phone app" is the NexLock website installed on your phone's Home Screen, so there's nothing to download from an app store.

**Set it up (once, on the phone):**
1. On your phone, open your NexLock site (for example `https://nexlock-production.up.railway.app`).
   - **iPhone (Safari):** tap **Share → Add to Home Screen**.
   - **Android (Chrome):** tap **⋮ → Add to Home screen** (or **Install app**).
2. Open NexLock from the new Home Screen icon and log in.
3. Open **Settings & 2FA → Phone Approval**, give the phone a name, and tap **Use this device as my approver**.
4. **Write down the recovery code** it shows (6 groups of 4 characters) and keep it somewhere safe, on paper for example. It is shown only once. If you lose the phone, it is the only way to open your protected passwords again.

**Protect a login** (on any device): add or edit a login and tick **Require phone approval**. From then on, the password is stored locked to the phone's key.

**Use it:**
1. On your laptop (website or extension), click show, copy or **Fill** on a protected login. A box shows a **6-digit code** and "Check your phone".
2. Open NexLock on the phone. It shows **Approve sign-in?** with the login's name, the site, the device that is asking and the same 6-digit code.
3. If the codes match, tap **Approve**. The laptop gets the password and fills it. If you didn't ask for it, tap **Deny**.
- A request expires after 2 minutes. On the laptop, a shown password is hidden again after 1 minute.
- On the phone itself, protected passwords open directly, with no request.

**New phone:** log in on the new phone, open **Settings & 2FA → Phone Approval**, and enter your recovery code under **Restore approver on this device**.

**Turn it off:** on the phone, tap **Turn off phone approval** and enter your master password. All protected passwords go back to normal first, so nothing is lost. If the phone **and** the recovery code are both lost, use **Remove approver (phone lost)** on another device. The protected passwords can then never be opened again, so restore with the recovery code instead whenever you can.

**Before using it on the live site:** push the latest code so Railway redeploys. The new database tables are added automatically when the app starts.

### 4.8 Store files (encrypted)

The **Files** section keeps documents, scans and photos next to your passwords. It replaces the separate NexVault app.

**Use it:**
1. On the **Vault** home screen, click **New file** on the folder tile (or **View saved files** to see the ones you have).
2. Choose a file or drop it on the box, give it a name and press **Save Item**. A progress bar shows the upload.
3. Open the file in the list to see it as a **3D folder** (click it to slide the document out; see Round 6), then **Download** it, or **Preview** it if it's an image. NexLock first checks the file against its fingerprint in your vault, then decrypts it on your device.

**Limits:** each file can be up to 25 MB, and each account up to 200 MB. The form shows how much space is left. Deleting a file from the Trash frees its space.

**Where the files go:** by default, into the same Postgres database as everything else, which needs no setup. For more space, point NexLock at an S3 bucket (AWS S3, Cloudflare R2, or any S3-compatible store); [DEPLOY.md](DEPLOY.md) explains how. Either way, the server and the bucket only ever hold encrypted bytes.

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

Last results (13 December 2026, full check in Round 15): security ✅ 31/31 · enterprise ✅ 15/15 · integrity ✅ 20/20 · contract ✅ 4/4 · browser end-to-end ✅ 19/19 · HTTP security probes ✅ 21/21 · crypto unit checks ✅ 13/13 · biometric bypass attempts ✅ all refused · frontend, backend and extension type-check and build cleanly.

Always run the tests against a **separate test database** (set `DATABASE_URL` for both the backend and the test command), never your real one: the integrity test edits the database on purpose to play the attacker.

---

## 6. Everything that was changed and why

The changes happened in fourteen rounds. Each item says **what was wrong** (or missing) and **what was done**.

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
| **File** (added in Round 14) | A dark blue glass folder with a document tucked inside | Front: a green lock and "Sealed on your device · AES-256-GCM". Document: a file-type tile (e.g. `PDF`), the name, size and the start of the SHA-256 fingerprint. The file's contents are **never** drawn, only grey placeholder lines. | Slides the document out of the folder |

**How it's built:** `three.js` with `@react-three/fiber` (React bindings for three.js). Files are in `frontend/src/components/three/`:

- `shared.tsx`: pieces all models use: the 3D stage and lights, drag/click/tilt behaviour, the shadow, and the safe "texture" helper (explained below).
- `Card3D.tsx` + `cardFaces.ts`: the card model, and the drawing of its front and back.
  - **Live typing in the add/edit form:** while you type, a glowing green box glides to that field on the card (item name, number, holder, expiry), each new character eases in, a caret blinks, and the card leans slightly toward the field. Typing the security code flips the card and highlights the code box on the back. With "reduce motion" on, the box and caret appear without animation.
- `Lock3D.tsx`: the padlock model and its engraved face.
  - **Live typing in the add/edit form:** the green box glides to the site (while typing the item name or URL), the username, or the strength meter (while typing the password). New letters ease in with a blinking caret, and every password keystroke makes the keyhole flare. The password itself is still never drawn.
- `Note3D.tsx`: the paper stack, the curled top sheet and the seal.
  - **Live typing in the add/edit form:** the green box glides to the title or the note text, new letters ease in with a blinking caret, and in a long note the text scrolls so the lines you are writing stay in view (it goes back to the start when you leave the field).
- `File3D.tsx`: the folder, its front flap and the document inside.
  - **Live typing in the add/edit form:** hovering or dragging a file over the drop zone opens the flap with a green outline; picking a file drops the new document into the folder while the lock flares; typing the name lifts the document out with a green box, easing letters and a caret on its title.
- **Vault home** (`CreateGallery.tsx`): after unlocking, the screen is the four models as big tiles that fill the window (Logins, Cards, Secure notes, Files). Each tile has **View saved …** (with a count) and **New …**; clicking the model also adds one. The add form grows out of the tile. These tile models are decoration only (no hint, clicks go to the tile), set through `three/hintContext.ts`, which stays outside the three.js bundle. Their demo data lives in `three/demo.ts`, shared with the landing page.
- **Two-column form:** on screens 768 px and wider the add/edit form shows the live model on the left and the fields on the right; on phones the model is a strip above the fields.
- **Top navigation bar** (`TopNav.tsx`, replaces the old sidebar): the same floating pill as the landing page. Logo on the left; **Vault, All items, Favorites, Security, Settings** centred with the green underline on the current page; on the right a **More** drop-down (Trash, Team Sharing, Emergency Access, Activity Logs, Admin Console; on phones it lists every page) and a white **profile** button (email, session, Settings, Lock vault, Sign out). Items are only added from the home tiles, so the list pages have no add buttons.
- **Server model on the sign-up card** (`three/Server3D.tsx`): the card is two columns on wide screens (model left, form right, via `AuthShell`'s `aside` prop), as wide as the navigation bar and short enough that the whole form fits without scrolling; on phones it stacks. It shows a server rack with one empty, glowing bay. The new vault floats in front as a drive labelled with the email being typed. While the account is created, the drive lines up with the bay and encrypted packets stream in. Once the server has stored the vault, the drive slides home and its light turns green (about 1 s, skipped with "reduce motion"), then the vault opens. `register(email, password, onCreated)` in `auth.store.ts` waits for that animation.
- **Server rack on the sign-in card** (`Login.tsx`): the same two-column layout and the same rack as sign-up, in red. The vault drive is already in its bay (labelled with the email being typed); while the vault unlocks its light flickers and packets stream back out of the bay. The "Unlock vault" / "New vault" pills above the cards and the "Drag to spin" hints under the models were removed.
- **Typed hero headline** (`landing/TypedHeadline.tsx`): "Password security you can verify" types itself out on the landing page, then a green caret keeps blinking after the last letter. The full text is laid out invisibly underneath so nothing shifts, screen readers get the whole line, and with "reduce motion" it appears at once with a steady caret.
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
- The Docker build itself couldn't be tested on this computer (no Docker). It was then built and run on Railway in Round 11.

**Next:** follow [DEPLOY.md](DEPLOY.md).

### Round 11: First real deploy on Railway, and what it fixed

NexLock is now live on Railway. The first deploys failed three times. Each failure taught something, and each lesson is now built in.

| Problem | Why it happened | What was done |
|---|---|---|
| **The server crashed with no clear reason** | The logs showed Prisma errors, but not which settings the container had actually received. | **Startup check.** Before anything else, the container lists each required setting as `set (N characters)`, `EMPTY` or `MISSING`. It prints only names and lengths, never values, so the log is safe to share. If `DATABASE_URL` is missing, it stops with instructions. (`backend/scripts/start.sh`, `Dockerfile`) |
| **`Environment variable not found: DATABASE_URL`**, then **secrets 14–15 characters long** | The database hadn't been created on Railway yet. Then the example text from step 6 (`<first secret>`, `https://<your address from step 5>`) was pasted as it is. The startup check's lengths gave it away: `<first secret>` is exactly 14 characters. | No code change was needed. The guide (section 4.6, step 6) now says clearly to replace the `< >` parts. It also says to use the **public** domain and to click **Deploy** after changing variables. |
| **`relation "ActivityLog" does not exist`**, then **`P3009` (failed migration)** | Five tables (`ActivityLog`, `EmergencyAccess`, `Organization`, `OrganizationMember`, `WebAuthnCredential`) and some columns had been added to the schema without a migration. Local databases got them through `prisma db push`, which skips migrations. A brand-new database built only from migrations didn't have them, so the next migration failed. | **New migration** `20261212155000_enterprise_features`, placed before `integrity_anchors`, creates everything that was missing. Checked on a throwaway database: all 4 migrations apply, and the result matches the schema exactly. On Railway, the empty database holding the failed record was replaced with a fresh one. |

**Result:** the log shows all 4 migrations applied, the server running on port 8080 and serving the website. Sign-up and saving items work on the live site.

**If you also run NexLock on your own computer:** your local database already has these tables (from `db push`). Record the new migration as applied once. This only adds a record and changes no data:

```bash
cd backend && npx prisma migrate resolve --applied 20261212155000_enterprise_features
```

**Rule for the future:** change the database with `npx prisma migrate dev --name <what-changed>`, never `prisma db push`. Then every database, including the online one, gets the same changes.

### Round 12: A real browser extension

**What was wrong:** the extension was a demo. Its popup showed three hard-coded fake logins (with their passwords written in the HTML), it never talked to your vault, and its Lock button only showed a message. Its fill script was also injected into every page you visited.

**What it does now:**

| Feature | How it works | Files |
|---|---|---|
| **Logs in to your own NexLock** | Enter your site's address once. Chrome asks for permission for that one site only. Login supports 2FA codes. | `extension/src/popup.ts`, `src/lib/api.ts` |
| **Zero-knowledge, same as the website** | Your master password is turned into keys **inside the extension** (Argon2id). The server only ever receives the login hash and sends back encrypted items. The extension doesn't copy the crypto code: the build takes it straight from the web app (`frontend/src/utils/crypto.ts`), so both always work identically. | `src/lib/vault.ts`, `build.mjs` |
| **Its own login session** | The extension gets its own session, separate from the website's. It shows up in **Settings → Device sessions** as "NexLock extension", where you can revoke it. (Sharing the website's cookies would make the two clash every time a token is renewed.) | `backend/src/controllers/auth.controller.ts`, `backend/src/middleware/auth.middleware.ts`, `backend/src/utils/validation.ts` |
| **Fills only the right site** | Logins whose address matches the current page are listed first with a **Fill** button. Others have none. The page is checked twice: in the popup, and again inside the page just before filling, in case it changed. Lookalike domains never match. Addresses saved without `https://` (like `github.com`) now work too. | `src/lib/origin.ts`, `src/content.ts` |
| **Touches pages only when you press Fill** | The fill script is injected into the current tab only when you press Fill, and only into the main page, never into embedded frames. It no longer runs on every website. It fills fields the way typing does, so modern sites (React and others) notice. It also handles two-step logins where the username comes first. | `src/content.ts`, `src/static/manifest.json` |
| **Checks integrity** | The extension verifies the vault against your signed fingerprint and warns about rollbacks, exactly like the web app. It only reads; it never changes the vault. | `src/lib/vault.ts`, `frontend/src/utils/commitment.ts` (shared) |
| **Keeps keys in memory only** | Unlocked keys live in Chrome's memory-only session storage: never on disk, and not readable by websites or injected scripts. The disk holds only the server address, the *encrypted* vault key and the session token. Your passwords are never stored by the extension. | `src/lib/storage.ts` |
| **Locks itself** | After 15 minutes without use (adjustable from 1 minute to 4 hours), when the screen locks, and when the browser closes. | `src/background.ts`, `src/lib/alarms.ts` |
| **Clears the clipboard** | A copied password is wiped after 30 seconds, even if the popup is closed. | `src/background.ts`, `src/offscreen.ts` |

**Changes in the rest of the project:**
- **Backend:** requests that carry the header `X-NexLock-Client: extension` and come from an extension page get their tokens in the response body instead of cookies, and send them back as `Authorization: Bearer`. The CSRF rule still blocks any website from using this: tested, a request with that header from `https://evil.example` gets "Origin mismatch".
- **Frontend:** the vault-fingerprint functions moved into `frontend/src/utils/commitment.ts`, so the extension can reuse them. `crypto.ts` gained `deriveSubkeyBytes`. The key derivation itself is unchanged (an account made on the website logs in through the extension, which proves it).

**How it was checked:** the extension was loaded into Chrome and driven automatically against a test server:
1. Registered on the website and saved two logins: one for the test site, one for `github.com`.
2. Logged in through the extension. It showed **Verified #3**, the test-site login under "On this site" with a Fill button, and GitHub without one.
3. Pressed Fill. The email and password landed in the right fields, and the page's search box stayed empty.
4. Checked storage: no password anywhere in the extension's storage. The memory-only storage held only the keys and access token.
5. The website's session list showed "NexLock extension".
6. Lock and unlock worked. A wrong password was refused. Auto-lock was set for 15 minutes. Search worked.
7. After the access token was deleted, the extension renewed it by itself.
8. Logout removed the session on the server too.
9. The backend security test suite still passes in full.

The test accounts were deleted afterwards.

**Not done yet:**
- **Not on the Chrome Web Store.** You install it by hand (section 4.5).
- **No saving from the extension.** It doesn't offer to save new passwords when you sign up somewhere; add them in the web app.
- **No passkey login.** Logging in to the extension itself with a passkey isn't supported; use the master password.

### Round 13: Phone approval

**What was missing:** anyone who learned your master password could open every password in your vault. There was no way to say "this login also needs my phone".

**What it does now:** you pick one device, normally your phone running NexLock from its Home Screen, as your **approver**. For logins you mark **Require phone approval**, the password can only be opened with a key that lives on that phone. This is enforced by encryption, not just by the app's buttons: without the phone, the password can't be decrypted at all, even by someone who has your master password or controls the server.

**How it works:**

| Step | What happens | Files |
|---|---|---|
| **The phone gets a key** | The phone creates an RSA-3072 key pair. The private half is stored in the phone's browser as a *non-extractable* key: it can be used there, but no script can read it out. The public half goes to the server. A copy of the private key, locked with a random **recovery code** (120 bits), is stored on the server for restoring on a new phone. | `frontend/src/utils/approvalCrypto.ts`, `frontend/src/utils/approverKeyStore.ts`, `frontend/src/components/PhoneApprovalCard.tsx` |
| **A protected password is sealed** | Each protected password gets its own random key. The password is encrypted with it, and that key is locked to the phone's public key. Both go inside the login's normal encrypted data, so the server still sees only scrambled bytes. The vault fingerprints and integrity checks work exactly as before. | `approvalCrypto.ts` (`sealSecret`), `frontend/src/components/ItemModal.tsx` |
| **Another device asks** | The laptop or extension makes a one-time key pair (ECDH P-256) and sends a request with the public half. Both screens show a **6-digit code** computed from that key and the login. If anything in between swapped the key, the codes would differ. | `frontend/src/store/approval.store.ts`, `extension/src/lib/approval.ts` |
| **The phone approves** | The phone looks up the login in **its own** decrypted vault (never trusting what the request says), unlocks the password's key with its private key, and sends it back encrypted to the asker's one-time key. Only the asker can read the answer. | `frontend/src/components/PhoneApproval.tsx` |
| **The server only passes messages** | New tables `ApprovalDevice` and `ApprovalRequest`. Requests expire after 2 minutes. Only the session that asked can collect the answer, it's handed out once and then wiped, and a request can only be answered once. At most 5 can wait at a time. Every step goes into the activity log. Removing the approver needs the master password. | `backend/src/controllers/approval.controller.ts`, `backend/src/routes/approval.routes.ts`, `backend/prisma/migrations/20261213120000_phone_approval/` |

**Other changes:**
- **Security Auditor:** protected logins are left out of the weak/reused password check, because this device can't read them.
- **Extension (v1.2.0):** protected logins show **Phone approval** in the list. **Fill** and **Copy password** ask the phone first and show the same 6-digit code.

**How it was checked:** two separate Chrome browsers, one at iPhone size as the "phone" and one at desktop size as the "laptop", were driven automatically against a test server with a throwaway database. All 27 checks passed:
1. The phone became the approver and showed a recovery code. A protected login was saved, and the phone opened it directly.
2. The laptop logged in. It showed **Needs phone approval** and didn't have the password.
3. The laptop asked. The phone showed the request with the login name, the site and the **same code**, and approved. The laptop then showed the right password.
4. Security checks:
   - The phone's own session couldn't read the answer meant for the laptop.
   - A second answer to the same request was refused.
   - The answer could be collected only once.
5. A denied request left the laptop with no password and showed "Denied on your phone". The activity log recorded every step.
6. A wrong recovery code was refused. The right one made the laptop an approver.
7. Turning approval off on the phone returned the password to normal.
8. The extension tests passed (9 checks):
   - Protected logins showed the **Phone approval** label.
   - The sealed password was nowhere in the extension's storage.
   - The phone showed the same code as the extension and labelled the request "NexLock extension".
   - After approval, the test page was filled correctly.
   - A denied **Copy password** showed the denial and closed the waiting box.
9. The backend security test suite still passes in full.

The test database, with all its test accounts, was deleted afterwards. Your own database wasn't used.

**Not done yet:**
- **No push notifications.** The phone sees a request only while NexLock is open and unlocked on it. Open the app when the laptop says "Check your phone".
- **One approver per account.**
- **Backups:** an exported backup file still contains protected passwords in their sealed form, so restoring them needs the approver key.

### Round 14: NexVault's file storage, rebuilt inside NexLock

**What was wrong:** encrypted files lived in a separate app, NexVault, with a much weaker design:
- The server encrypted the files and saved each file's key in plaintext in Firestore, next to the file's location, so anyone with database access could open every file.
- It used a separate login (Firebase).
- It sent one blockchain transaction per file, all signed by the server's wallet.

**What was done:** files are now a normal vault item type, **FILE**, built the zero-knowledge way. NexVault's code wasn't copied; its idea was rebuilt on NexLock's design.

| | NexVault | NexLock Files |
|---|---|---|
| Who encrypts | The server | Your browser, before upload |
| Where the file key lives | Firestore, in plaintext | Inside the vault item, encrypted with your vault key |
| What the server or bucket can read | Everything | Nothing: only scrambled bytes |
| Tamper check | Hash on chain, never checked on download | The file's SHA-256 is inside your signed vault fingerprint and is checked before every download |
| Blockchain | One transaction per file | None extra: the vault fingerprint (already anchored) covers files |
| Login | Firebase | NexLock (Argon2id, 2FA, passkeys) |

**How it works:**
- **Encrypting:** each file gets its own random AES-256-GCM key. The encryption is tied to the item's ID, so a stored file only opens as the item it was made for. The file name, type, size, key and SHA-256 fingerprint are saved inside the item's encrypted data. (`frontend/src/utils/fileCrypto.ts`)
- **Uploading:** the browser asks for a slot, sends the encrypted bytes, then the item is saved. Uploads that never finish, or whose item was never saved, are cleaned up after an hour. (`frontend/src/utils/fileTransfer.ts`, `backend/src/controllers/files.controller.ts`)
- **Storage:** Postgres by default (new `FileBlob` table), or an S3-compatible bucket through short-lived pre-signed links, so file bytes skip the server. (`backend/src/files/storage.ts`, migration `20261213180000_encrypted_files`)
- **Checks on the server:** a size limit per file, a quota per account, and only the owner can reach a file. Permanently deleting the item also deletes the stored file, from the bucket too.
- **Screens:** a **Files** tab and **+ File** button, an upload box with drag and drop and a progress bar, and a file view with **Download** and image **Preview**. It works on phones too. (`Sidebar.tsx`, `VaultList.tsx`, `ItemModal.tsx`, `FileDetails.tsx`)
- **Bug found and fixed while testing:** the built website carried its own CSP in a `<meta>` tag, which would have blocked uploads to a bucket. When the backend serves the website it now removes that tag, so only its own CSP header applies, and that header already allows the bucket. (`backend/src/server.ts`)

**How it was checked:** Chrome was driven automatically against a test server with a throwaway database.
- **Database storage, 19 checks passed:**
  - Storage contents: the server held only ciphertext (no PNG signature, exactly 28 bytes larger than the original). The file name appeared nowhere in the database.
  - Opening: the image preview decrypted correctly, and the downloaded file was byte-for-byte identical to the original.
  - Tampering: after one byte was changed on the server, the download was refused with "does not match its fingerprint".
  - Limits: an oversized file was refused, and the account quota was enforced.
  - The vault fingerprint still matched.
  - Isolation: a second account got "not found" for the first account's file, and couldn't attach an upload to the other account's item.
  - Permanent delete removed the stored file.
- **S3 storage, 8 checks passed** against a local S3 test server: upload straight to the bucket, ciphertext only in the bucket, preview, identical download, a tampered bucket file refused, and the object deleted together with the item.
- The phone approval tests and the backend security suite still pass.

The test database, test files and accounts were deleted afterwards.

**Not done yet:**
- **No file sharing.** NexVault shared files with wallet addresses. In NexLock, sharing a file with another user (with RSA, like team sharing) is the next step.
- **Emergency access:** a trustee can see your file items but can't download the files yet.
- **Files are kept whole in memory** while being encrypted, which is why the limit is 25 MB.

### Round 15: Full check of every feature and security part

Everything was tested again from scratch on a throwaway database, which was deleted afterwards. The web app ran in a real (headless) Chrome against the real backend.

**What was checked and passed:**

| Area | Result |
|---|---|
| Sign up, sign out, wrong password refused, sign in again | ✅ |
| Saving a login, card, secure note and file; listing and opening them; notes decrypt after a fresh sign-in | ✅ |
| Database holds no readable password, item, file name or file content (checked directly in Postgres) | ✅ |
| File download is byte-for-byte the original | ✅ |
| Security Auditor: vault matches its signed commitment; an edited ciphertext in the database is detected | ✅ |
| Another account can't list, edit, trash, delete or download your items (404) | ✅ |
| Session is revoked on sign out | ✅ |
| Backend security suite (input checks, team roles, key rotation, 2FA and refresh-token reuse, …) | ✅ 31/31 |
| Enterprise suite (teams, emergency access, audit log) | ✅ 15/15 |
| Integrity suite with a local blockchain (9 kinds of server tampering, rollback, rewritten audit log) | ✅ 20/20 |
| Smart contract | ✅ 4/4 |
| Crypto unit checks (AES-GCM binding, legacy migration, RSA key wrapping) | ✅ 13/13 |
| Biometric login bypass (old exploit, forged and replayed assertions) | ✅ all refused, no session created |
| Security headers: strict CSP, `frame-ancestors 'none'`, `nosniff`, `no-referrer`, COOP, no `X-Powered-By` | ✅ |
| Anonymous access to every protected route refused; forged and `alg=none` tokens refused | ✅ |
| CSRF: requests from another site or with no Origin refused; CORS closed to other sites | ✅ |
| Oversized requests refused (413); unknown emails get a stable fake salt and a generic error (no account guessing) | ✅ |
| Login brute force: rate-limited (15 sign-in attempts per 15 minutes per address) | ✅ |

**Bugs found and fixed:**
- **The sign-in and sign-up forms disappeared while working.** A "Restoring session" screen replaced them whenever sign-in or sign-up was busy. So after a wrong password the email field was wiped, and the new server animations never showed in the real app. That screen now only appears while the saved session is checked at start-up (`isRestoring` in `auth.store.ts`).
- **Some fonts were blocked on the live site.** The build put small font files inline as `data:` links, which the security policy (fonts only from the site itself) blocks. Fonts are now always separate files (`vite.config.ts`), so the policy stays strict.

**Card model no longer clipped:** in the narrow model column of the add/edit form, the spinning card's corners went past the edge. The model stage now moves the camera back when the space is narrow (`fitRadius` in `three/shared.tsx`), so the card stays fully in view at any width.

**No more flicker on phones:** on a phone the landing and sign-in pages blinked: the nav bar and the headline disappeared in turn. The filing-cabinet corridor made about 130 separate 3D layers (every drawer, plus open drawers pushed out), the floating papers were animated with a blur filter, and the nav and pills blurred everything behind them. Phone GPUs run out of layer memory and drop layers, which shows as flicker. On screens under 768px the corridor is now drawn flat inside each wall (1 3D layer instead of 129), the papers have no blur, and the nav, pills and cards use a solid background instead of a backdrop blur (`landing/VaultCorridor.tsx`, `Landing.tsx`, `AuthShell.tsx`, `index.css`). Computers keep the full effect.

**Faster to open:** the landing page lagged on opening, mostly on phones and computers with weaker graphics.
- The cabinet walls are now drawn flat on every screen size (open drawers show it with a lighter front, a deep shadow and their papers). This is 1 layer per wall instead of one per drawer.
- The two farthest columns, which were hidden in fog anyway, were removed.
- The walls fade in just after the headline is shown.
- The floating papers drift with a CSS animation (no blur filter), which the browser runs off the main thread, and only start a moment after the page opens.
- The app used to build the landing scene, swap it for the "Restoring session" screen, then build it again. It now checks for a saved session first (`isRestoring` starts as `true`), and a reply without a real user (for example an error page) counts as signed out.

Measured with software rendering, which behaves like a weak graphics chip: desktop went from about 11–19 to 60 frames per second; on a phone the first paint went from about 3.2 s to 1.2 s (4× slower CPU, fast 4G). With a fast graphics chip, the phone's first paint went from 560 ms to 372 ms.

#### How to bring back the 3D drawers

Before this change, open drawers stuck out of the wall in 3D. To bring that back, edit `frontend/src/components/landing/VaultCorridor.tsx`. The steps below turn it on for **computers only**, so phones stay smooth and don't flicker (see "No more flicker on phones" above).

1. **Give `Drawer` a `pop` prop and push open drawers out.** Add `pop` to the props, then add the two lines marked `// new` to its `style`:

   ```tsx
   const Drawer: React.FC<{ w: number; h: number; open: number; fog: number; papers: boolean; seed: number; pop: boolean }> = ({
     w, h, open, fog, papers, seed, pop,
   }) => (
     <div
       className="relative rounded-[3px]"
       style={{
         width: w,
         height: h,
         transform: open && pop ? `translateZ(${open}px)` : undefined, // new
         transformStyle: pop ? 'preserve-3d' : undefined,             // new
         background: open
   ```

2. **Let the walls hold 3D children.** In `Wall`, add `pop` to its props too. Then:
   - In the wall's outer `<div>` style, under the `rotateY(...)` line, add `transformStyle: pop ? 'preserve-3d' : undefined,`.
   - In each column's `<div>` style, under `width: layout.cellW,`, add `transformStyle: pop ? 'preserve-3d' : undefined,`.
   - Pass it down: `<Drawer ... seed={d.seed} pop={pop} />`.

3. **Turn it on for computers only.** Where the walls are drawn in `VaultCorridor`:

   ```tsx
   <Wall side="left" layout={layout} seed={compact ? 5 : 21} sparse={compact} pop={!compact} />
   <Wall side="right" layout={layout} seed={compact ? 8 : 77} sparse={compact} pop={!compact} />
   ```

   Use `pop={true}` instead to also turn it on for phones (not recommended: this is what caused the flicker).

4. **Optional, the rest of the original look:**
   - In `DESKTOP` (near the top), set `cols: 10` and `papers: 9`.
   - In `FloatingPaper`, add ``filter: blur && !light ? `blur(${blur}px)` : undefined,`` back to the sheet's style, and set its `opacity` back to `blur ? 0.7 : 0.85`.

5. **Check it.** Run `npx tsc -b` and `npm run dev` in `frontend/`, open the landing page, and look at the drawers on both walls. The pop-out effect costs speed: on computers with weaker graphics the page drops from about 60 to 10–20 frames per second, and it takes longer to open.

**Dependencies:** `npm audit fix` (no breaking upgrades) patched known issues in Express/`qs`, Axios, `follow-redirects` and `form-data`. `react-router-dom` was never used, so it was removed.

**Still open (see section 8):**
- `ethers` pulls in an old `ws` with a known denial-of-service issue. The fix needs a breaking upgrade. The backend only uses `ws` to talk to its own blockchain RPC, so it is not exposed to users.
- `zod` has a memory issue with huge inputs. Requests are capped at 1 MB, which limits it. The fix is the next major version.
- `npm run lint` in `frontend/` fails to start (an ESLint plugin is missing from the install). Type-checking and the build are unaffected.

---

## 7. Troubleshooting: common problems and fixes

| What you see | What to do |
|---|---|
| The page still looks old after an update | Hard reload: **Cmd + Option + R** (Safari) or **Cmd/Ctrl + Shift + R** (Chrome). Make sure the address is `http://localhost:5173`. |
| "Failed to save…" or another error when saving | Read the message in the form: it now gives the real reason. If it mentions the server, check the backend terminal is running. Then reload the page and unlock again. |
| "Vault integrity check failed, so changes are disabled" | NexLock found that the vault on the server doesn't match what your device signed. Open **Security → Integrity** to see the details. Don't ignore it: this is the protection working. |
| The browser tab still shows the old icon | Browsers cache favicons stubbornly. Close the tab and open the site again; if that doesn't work, clear the browser cache. |
| The 3D model doesn't show | Open the item from the list. If it still doesn't show, open the browser console (Safari: **Develop → Show JavaScript Console**; Chrome: **View → Developer → JavaScript Console**) and look for `3D model failed to render`. |
| On a phone, the item details are missing | That is by design. Phones show the list first. Tap an item to open it, and tap the back arrow to return. The **Menu** button (top right) lists every other page. |
| A page shows "Loading" for a moment the first time you open it | Normal. Pages like Settings now download only when first opened, which makes the first visit faster. |
| Extension: login fails with "Origin mismatch" or "Authentication required" on the live site | The online server is still running code from before Round 12. Push the latest code so Railway redeploys, then try again. |
| Extension: no **Fill** button for a login | The login's saved website address doesn't match this page. Edit the login in the web app and set its address, for example `https://github.com`. |
| Extension shows **NOT CHECKED** | Your vault has no signed fingerprint yet. Open the web vault once; it creates one. |
| Extension: "Can't reach …" | Check the server address (`https://…`, no path), and that you clicked **Allow** when Chrome asked. To start over, choose **Use a different server** on the login screen. |
| Files: "Not enough file storage left" | The account has reached its quota (200 MB by default). Delete files and empty them from the Trash, or raise `FILES_QUOTA_MB` on the server. |
| Files: "does not match its fingerprint" | The stored file isn't the one you uploaded: it was changed or swapped on the server. NexLock refuses to open it. Treat this as an alert. |
| Files: upload fails with "Network Error" (bucket storage) | The bucket's CORS doesn't allow your site. See [DEPLOY.md](DEPLOY.md), "Optional: where encrypted files are stored". |
| Phone approval: the phone never shows the request | The phone only checks while NexLock is **open, in front and unlocked** on it. Open it from the Home Screen and unlock. Requests expire after 2 minutes: ask again from the laptop if needed. |
| Phone approval: the codes on the two screens differ | Tap **Deny**. Something changed the request on its way. Try again; if it happens again, don't approve and check **Activity Logs**. |
| Phone approval: "This device no longer holds the approver key" | The phone's browser data was cleared (or it's a different browser on the phone). Restore it with your recovery code in **Settings & 2FA → Phone Approval**. |
| Phone approval option is missing in the add/edit form | Set up an approver first (section 4.7). The option appears once one exists. |
| The backend refuses to start | Read the first error line. It's usually a missing or weak secret in `backend/.env` (each must be 32+ characters and all three must be different). See section 4.2. |
| "Too many requests" when logging in | The login rate limit is working (15 tries per 15 minutes). Wait, or restart the backend during development. |

---

## 8. What is still left to do

1. **Restart the backend after updating.** An old running build doesn't have these fixes and doesn't send vault fingerprints. Run `npm run build && npm start` (or `npm run dev`) in `backend/`.
2. **Replace placeholder secrets** in `backend/.env` with real random ones (`openssl rand -base64 48`).
3. **Test everything by hand in a real browser**: 2FA, passkeys, sharing, emergency access, and opening the app in two tabs at once. (Sign up, saving items, the 3D models and the extension were tested automatically in Chrome; Safari still needs a manual check.)
4. **Online:** NexLock is deployed on Railway (section 4.6 and [DEPLOY.md](DEPLOY.md)). **Optional:** deploy the contract to Sepolia so anyone can see the proofs on Etherscan; DEPLOY.md shows the extra variables.
5. **Check on a real phone.** The phone layout was tested in Chrome's phone mode. Open the **live Railway site** (`https://…up.railway.app`) on your phone to confirm it. A local-network address like `http://192.168.1.20:5173` does **not** work: browsers turn off the Web Crypto that NexLock needs on plain `http://` everywhere except `localhost`, so register, log in and unlock fail there.
6. **Update the live site.** Push the latest code so Railway redeploys. The extension (Round 12), phone approval (Round 13) and files (Round 14) need the new backend, and the live server rejects them until then. The new database tables are created automatically when the app starts.
7. **Update your local database.** In `backend/`, run `npx prisma migrate resolve --applied 20261212155000_enterprise_features` once (if you haven't yet), then `npx prisma migrate deploy` to add the phone approval and file tables. Restart the backend afterwards.
8. **Extension, later:** publish it on the Chrome Web Store, so it no longer needs Developer mode. Optionally add saving new passwords from the extension.
9. **Files, later:** share files with other NexLock users, give emergency contacts access to files, and allow bigger files by encrypting them in pieces.
10. **Phone approval, later:** push notifications, so the phone alerts you even when NexLock is closed. Test it on a real iPhone and Android phone (it was tested in Chrome only).
11. **Upgrade the remaining dependencies** when there's time: `ethers` (for its `ws` issue) and `zod` 4 (both need code changes). Fix the frontend ESLint setup so `npm run lint` runs.
12. **Remember:** this project has not had a professional security audit. Don't store real, important passwords in it yet.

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
| **Bearer token** | A login token sent in the `Authorization` header of each request. The extension uses one instead of cookies, so its session stays separate from the website's. |
| **Browser extension** | A small add-on that runs inside the browser. NexLock's adds a toolbar button that fills your logins. |
| **Service worker (extension)** | The extension's background script. NexLock's only runs timers (auto-lock, clipboard clearing) and never sees passwords. |
| **Session storage (extension)** | Chrome storage that lives only in memory. It's wiped when the browser closes, and websites can't read it. The unlocked keys are kept there. |
| **activeTab** | A Chrome permission that lets the extension touch the current tab only after you click its button. That's why NexLock doesn't need access to every website. |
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
| **Approver** | The one device (normally your phone) whose key is needed to open passwords marked **Require phone approval**. |
| **Add to Home Screen / installed web app (PWA)** | Saving a website to your phone's Home Screen so it opens full-screen like an app. NexLock's "phone app" is this. |
| **ECDH** | A way for two devices to agree on a shared secret key over the internet without ever sending the key itself. Used to send the approved key to the asking device only. |
| **Non-extractable key** | A key the browser stores and can use, but refuses to hand out, even to the website's own code. |
| **IndexedDB** | A database built into the browser. The phone keeps its approver key there. |
| **Recovery code** | A long random code shown once when you set up phone approval. It unlocks a backup of the phone's key, for moving to a new phone. |
| **Verification code** | The 6-digit number shown on both screens during an approval. If they match, you know the request reaching the phone is really the one you made. |
| **S3 / bucket** | Online file storage (Amazon S3, or compatible ones like Cloudflare R2). A bucket is one storage space in it. |
| **Pre-signed URL** | A web link to one file in a bucket that works for a few minutes only. It lets the browser upload or download that file directly, without the bucket's password. |
| **Quota** | The most storage space one account may use. |
| **Prisma / migration** | Prisma is the tool the backend uses to talk to the database. A migration is a saved step that changes the database structure. |
