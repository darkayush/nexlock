# Glossary

[← Back to README](../README.md)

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
