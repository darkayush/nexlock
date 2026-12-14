# Roadmap

[← Back to README](../README.md)

1. **Restart the backend after updating.** An old running build doesn't have these fixes and doesn't send vault fingerprints. Run `npm run build && npm start` (or `npm run dev`) in `backend/`.
2. **Replace placeholder secrets** in `backend/.env` with real random ones (`openssl rand -base64 48`).
3. **Test everything by hand in a real browser**: 2FA, passkeys, sharing, emergency access, and opening the app in two tabs at once. (Sign up, saving items, the 3D models and the extension were tested automatically in Chrome; Safari still needs a manual check.)
4. **Online:** NexLock is deployed on Railway ([setup: put it online railway free plan](setup.md#put-it-online-railway-free-plan) and [deployment.md](deployment.md)). **Optional:** deploy the contract to Sepolia so anyone can see the proofs on Etherscan; deployment.md shows the extra variables.
5. **Check on a real phone.** The phone layout was tested in Chrome's phone mode. Open the **live Railway site** (`https://…up.railway.app`) on your phone to confirm it. A local-network address like `http://192.168.1.20:5173` does **not** work: browsers turn off the Web Crypto that NexLock needs on plain `http://` everywhere except `localhost`, so register, log in and unlock fail there.
6. **Update the live site.** Push the latest code so Railway redeploys. The extension (Round 12), phone approval (Round 13) and files (Round 14) need the new backend, and the live server rejects them until then. The new database tables are created automatically when the app starts.
7. **Update your local database.** In `backend/`, run `npx prisma migrate resolve --applied 20261212155000_enterprise_features` once (if you haven't yet), then `npx prisma migrate deploy` to add the phone approval and file tables. Restart the backend afterwards.
8. **Extension, later:** publish it on the Chrome Web Store, so it no longer needs Developer mode. Optionally add saving new passwords from the extension.
9. **Files, later:** share files with other NexLock users, give emergency contacts access to files, and allow bigger files by encrypting them in pieces.
10. **Phone approval, later:** push notifications, so the phone alerts you even when NexLock is closed. Test it on a real iPhone and Android phone (it was tested in Chrome only).
11. **Upgrade the remaining dependencies** when there's time: `ethers` (for its `ws` issue) and `zod` 4 (both need code changes). Fix the frontend ESLint setup so `npm run lint` runs.
12. **Remember:** this project has not had a professional security audit. Don't store real, important passwords in it yet.
