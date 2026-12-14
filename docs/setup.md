# Setup

[← Back to README](../README.md)

## What you need installed

- **Node.js 20 or newer** (check with `node -v`)
- **PostgreSQL** running locally (check with `psql --version`)
- **Google Chrome** (only for the extension)

## Start the backend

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

## Start the frontend

Open a **new terminal window**:

```bash
cd frontend
cp .env.example .env      # VITE_API_URL is already set to http://localhost:5001/api
npm install
npm run dev
```

Open **http://localhost:5173** in your browser. You'll see the landing page; click **Create vault** to make an account.

> 💡 If the page looks old after an update, do a hard reload: **Cmd + Option + R** (Safari) or **Cmd/Ctrl + Shift + R** (Chrome).

## (Optional) Turn on blockchain anchoring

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

## (Optional) Install the browser extension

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
- **Phone approval:** logins marked **Phone approval** ask your phone first. The popup shows a 6-digit code; approve on the phone when it shows the same code ([setup: turn on phone approval](#optional-turn-on-phone-approval)).
- **Integrity:** the green **VERIFIED** badge means the vault the server sent matches your own signed fingerprint, the same check the web app does.

After changing the extension's code, run `npm run build` again and press the reload icon on the NexLock card in `chrome://extensions`. While developing, `npm run watch` rebuilds on every save.

## Put it online (Railway, free plan)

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

**Optional: blockchain anchoring.** Deploy the contract to Sepolia ([setup: turn on blockchain anchoring](#optional-turn-on-blockchain-anchoring)) with a **new** test wallet. Then add the `ANCHOR_*` and `VITE_ANCHOR_*` variables and run `railway up` again. [deployment.md](deployment.md) has the full list.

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

Logs: dashboard → **nexlock** → **Deployments** → **View logs**, or `railway logs`. For more detail, see [deployment.md](deployment.md).

## (Optional) Turn on phone approval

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

## Store files (encrypted)

The **Files** section keeps documents, scans and photos next to your passwords. It replaces the separate NexVault app.

**Use it:**
1. On the **Vault** home screen, click **New file** on the folder tile (or **View saved files** to see the ones you have).
2. Choose a file or drop it on the box, give it a name and press **Save Item**. A progress bar shows the upload.
3. Open the file in the list to see it as a **3D folder** (click it to slide the document out; see Round 6), then **Download** it, or **Preview** it if it's an image. NexLock first checks the file against its fingerprint in your vault, then decrypts it on your device.

**Limits:** each file can be up to 25 MB, and each account up to 200 MB. The form shows how much space is left. Deleting a file from the Trash frees its space.

**Where the files go:** by default, into the same Postgres database as everything else, which needs no setup. For more space, point NexLock at an S3 bucket (AWS S3, Cloudflare R2, or any S3-compatible store); [deployment.md](deployment.md) explains how. Either way, the server and the bucket only ever hold encrypted bytes.
