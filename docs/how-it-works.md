# How NexLock works

[← Back to README](../README.md)

## The big idea: "zero-knowledge"

"Zero-knowledge" means **the server knows nothing about your secrets**. It cannot read your passwords, even if someone hacks it, and even if the people running it wanted to.

This works because your **master password never leaves your browser**. Everything is locked and unlocked on your own device.

## What happens when you log in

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

## How each item is locked

Every password, card or note is locked with **AES-256-GCM**, the same kind of encryption banks and governments use.

On top of that, every locked item is **tied to its own place** using something called **AAD** (additional authenticated data). The lock includes a label like `nexlock/v2 | vault-item | <item id> | <type> | <field>`. So if a hacker on the server tries to swap your bank password into your email entry, or move items around, decryption fails and NexLock notices.

## How NexLock proves nobody tampered with your vault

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

## Other protections

- **Two-factor login (2FA)** with authenticator-app codes (TOTP). Each code can only be used once.
- **Passkeys / biometrics** (WebAuthn: Touch ID, Face ID, Windows Hello, security keys), verified properly on the server.
- **Sessions** live in secure, httpOnly cookies. The access token lasts 15 minutes; the refresh token rotates every time it is used. If an old refresh token is ever reused (a sign it was stolen), the whole session is cancelled. A session can never last more than 30 days.
- **Auto-lock** after 15 minutes without activity. Press **Cmd/Ctrl + L** to lock at any time.
- **Clipboard clearing**: copied passwords are wiped from the clipboard after 30 seconds.
- **Rate limits** on login and sensitive actions, to slow down brute-force attacks.
- **Team sharing and emergency access** use **RSA-OAEP 3072-bit** keys, so keys are exchanged end-to-end and the server only passes along locked boxes.
- **Shared .env secrets** let a team store project env files in an organization vault. Each secret is encrypted in the browser with the organization's symmetric key (AES-256-GCM, bound by AAD to its org and id, so it can't be swapped). The server and database only ever hold ciphertext. Any member reads; only an Owner or Admin writes. When a member is removed, the org key is rotated and **every** shared secret is re-encrypted under the new key in the same step, so an old key the removed member kept opens nothing. This is forward-only: rotate the real credentials at their source too, because a removed member may already have copied them. Unlike personal vault items, shared secrets are not individually anchored on the blockchain.
- **Phishing-aware browser extension**: it logs in to your vault, decrypts it inside the browser with the same zero-knowledge crypto as the website, and fills a password only if the page's address really matches the saved one (HTTPS only, exact domain or real subdomain). It checks the vault's integrity too, and locks itself after 15 minutes.
- **Encrypted files** (the NexVault feature): upload documents and photos to your vault. Each file is encrypted in your browser with its own key before upload, and its fingerprint is part of your vault's fingerprint, so a changed or swapped file is caught. See [setup: store files encrypted](setup.md#store-files-encrypted).
- **Phone approval** for your most important logins: their passwords are locked with a key that only your phone holds. Your laptop, the extension and the server can't open them until you tap **Approve** on the phone, so even someone who knows your master password can't get them. See [setup: turn on phone approval](setup.md#optional-turn-on-phone-approval).
