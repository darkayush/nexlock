# Deploying NexLock on Railway (free plan)

This guide puts NexLock online at an address like `https://nexlock-production.up.railway.app`.

## What you get

The Railway project has two parts:

| Part | What it is |
|---|---|
| **nexlock** | One server that runs the API **and** serves the website. Because both share one address, login cookies just work. |
| **Postgres** | The database. |

The project is already set up for this. Railway reads these files:

| File | What it does |
|---|---|
| `Dockerfile` | Builds the website, builds the API, and packs both into one container. On every start it applies any new database migrations. |
| `railway.json` | Tells Railway to use the Dockerfile, checks `/health` to know the server is up, and restarts it if it crashes. |
| `.railwayignore` / `.dockerignore` | Keep your `.env` files (your secrets) **on your computer**. They are never uploaded. |

## Free plan limits (as of December 2026)

Check [railway.com/pricing](https://railway.com/pricing) for the current numbers.

- **Cost:** $0 a month, no credit card. You get $5 of usage each month. New accounts first get a 30-day trial.
- **Size:** 1 project, up to 3 services. NexLock uses 2.
- **Sleeping:** the server goes to sleep after 5–10 minutes with no activity. The first visit after that takes a few seconds while it wakes up. **Open the site a minute before a demo.**
- **Running out:** if the $5 runs out, the site stops until next month. Your data is kept.

---

## Step by step

You need: a GitHub account, a terminal, and about 20 minutes.

### Step 1: Create a Railway account

Go to [railway.com](https://railway.com) and sign up **with GitHub**. Railway gives the full trial only to verified GitHub accounts; others get a limited one that blocks outside network access.

### Step 2: Install the Railway command-line tool and log in

```bash
brew install railway      # or: npm install -g @railway/cli
railway login             # opens the browser to confirm
```

### Step 3: Create the project

In the NexLock folder (the one with `Dockerfile` in it):

```bash
cd ~/College/NexLock
railway init              # choose "Empty project", name it nexlock
```

### Step 4: Add the database

1. Open the project in the Railway dashboard. `railway open` opens it.
2. Click **+ Create**, then **Database**, then **PostgreSQL**.
3. Wait until it shows as running.

### Step 5: Add the app service and give it an address

1. Click **+ Create**, then **Empty Service**. Rename it to `nexlock`: right-click it, then **Rename**.
2. Open the service, go to **Settings → Networking**, and click **Generate Domain**. If it asks for a port, accept the one it suggests.
3. Copy the address it shows, for example `nexlock-production.up.railway.app`. You need it in the next step.

### Step 6: Set the variables (the secrets)

First make three **different** random secrets on your computer:

```bash
openssl rand -base64 48   # run it 3 times and copy each result
```

Then open the **nexlock** service and go to **Variables → Raw Editor**. Paste the block below and fill in your values:

```
DATABASE_URL=${{Postgres.DATABASE_URL}}
FRONTEND_URL=https://nexlock-production.up.railway.app
JWT_SECRET=<first secret>
REFRESH_JWT_SECRET=<second secret>
COOKIE_SECRET=<third secret>
TRUST_PROXY=1
```

- **`DATABASE_URL`:** type it exactly as shown. Railway fills in the real database address itself.
- **`FRONTEND_URL`:** your address from step 5. Start it with `https://` and leave **no** `/` at the end. Login checks this address exactly.
- **`TRUST_PROXY=1`:** Railway has one proxy in front of the app. This setting lets the login rate limit see each visitor's real IP address.

Click **Update Variables**.

> **Security warning:** never put these secrets in a file inside the project, in the README, or in a chat. If one ever leaks, make a new one and replace it in Railway. Everyone will have to log in again.

### Step 7: Deploy

Back in the terminal, in the NexLock folder:

```bash
railway link              # pick the nexlock project, then the nexlock service
railway up                # uploads the code and builds it (3–6 minutes)
```

When it finishes:

- Open `https://<your-address>/health`. It should say `{"status":"ok",...}`.
- Open `https://<your-address>`. You should see the landing page.
- Create an account and save an item.

### Step 8: Updating later

Change the code, then run `railway up` again from the NexLock folder. New database migrations are applied automatically on start.

---

## Optional: blockchain anchoring on Sepolia

Anchoring needs a contract on the Sepolia test network. Section 4.4 of the README shows how to deploy it with your own **new** test wallet.

> **Security warning:** never use the Hardhat test key (account #0) here. It is public, and anyone could empty the wallet.

Add these variables to the **nexlock** service:

```
ANCHOR_RPC_URL=<your Sepolia RPC address, e.g. from Alchemy or Infura>
ANCHOR_CONTRACT_ADDRESS=<contract address>
ANCHOR_PRIVATE_KEY=<private key of the wallet that deployed it>
ANCHOR_INTERVAL_MINUTES=60

VITE_ANCHOR_RPC_URL=<a Sepolia RPC address the browser may use>
VITE_ANCHOR_CONTRACT_ADDRESS=<same contract address>
VITE_ANCHOR_CHAIN_ID=11155111
VITE_ANCHOR_EXPLORER_TX_URL=https://sepolia.etherscan.io/tx/
```

- **`VITE_...` variables are built into the website**, so they are public. Never put a key there. If your RPC address contains an API key, use a separate key that is only allowed to read.
- **Run `railway up` again** after adding them. The website only picks them up when it is built.
- **`ANCHOR_INTERVAL_MINUTES=60`** anchors once an hour. Anchoring keeps the server awake and uses the free $5, so a long interval saves credit.

---

## Optional: where encrypted files are stored

NexLock's **Files** section ([setup: store files encrypted](setup.md#store-files-encrypted)) works without any setup. Files are encrypted in the browser, and by default the encrypted bytes are kept in the Postgres database. On the free plan the database volume is only 0.5 GB, so each account gets 200 MB and each file can be up to 25 MB. You can change these limits with two variables:

```
FILES_MAX_MB=25
FILES_QUOTA_MB=200
```

**For more space, use a storage bucket** (AWS S3, Cloudflare R2, or any S3-compatible store). The browser then uploads and downloads directly from the bucket, and the files never pass through the server. The bucket still only ever sees encrypted bytes. Add these variables to the **nexlock** service:

```
S3_BUCKET=<bucket name>
S3_REGION=<region, e.g. eu-north-1 (R2: auto)>
S3_ACCESS_KEY_ID=<access key>
S3_SECRET_ACCESS_KEY=<secret key>
S3_ENDPOINT=<only for R2/MinIO/others, e.g. https://<account-id>.r2.cloudflarestorage.com>
```

- **Give the key access to this one bucket only:** read, write and delete objects. Never use your AWS root key.
- **Set CORS on the bucket** so the website may use it. Allow methods `GET` and `PUT`, allowed headers `*`, and your site's address (the same value as `FRONTEND_URL`) as the only allowed origin.
- **Switching later:** files uploaded before the switch stay in the database and keep working. Only new files go to the bucket.

---

## If something goes wrong

| What you see | What to do |
|---|---|
| Deploy fails and the logs say `Invalid server configuration` | A variable is missing or too short. Each secret must be 32+ characters and all three must be different. The log line names the variable. |
| The site loads, but logging in does nothing or says "CSRF Protection: Origin mismatch" | `FRONTEND_URL` doesn't match the address in the browser exactly. It must start with `https://` and have no `/` at the end. Fix it, then the service redeploys by itself. |
| `Can't reach database server` in the logs | Check `DATABASE_URL` is exactly `${{Postgres.DATABASE_URL}}` and the Postgres service is running. |
| Logs say `Error: P3009 ... migration ... failed` | An earlier deploy left a failed migration in the online database. If the database holds nothing you need (a new deploy), delete the **Postgres** service, add a new one named `Postgres`, re-link `DATABASE_URL` and deploy again. |
| Uploading a file fails with "Network Error" (bucket storage) | The bucket's CORS doesn't allow your site. Add your site's address with methods `GET` and `PUT` (see "Optional: where encrypted files are stored"). |
| Deploy fails with `Set all of S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY` | Set all three bucket variables, or remove all three to store files in the database. |
| The first visit takes a few seconds | The free plan put the server to sleep. That's normal. |
| The site stopped working late in the month | The $5 monthly credit ran out. It comes back next month, or upgrade to Hobby. |
| Passkeys / Touch ID stopped working after changing the address | Passkeys are tied to the address they were made on. Register them again on the new address. |

**Where to look:** dashboard → **nexlock** → **Deployments**, then **View logs**. Or run `railway logs` in the terminal.

---

## Before sharing the link

NexLock has **not** had a professional security audit. Tell people it is a demo, and that they should not store real, important passwords in it.
