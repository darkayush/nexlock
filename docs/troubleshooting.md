# Troubleshooting

[← Back to README](../README.md)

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
| Files: upload fails with "Network Error" (bucket storage) | The bucket's CORS doesn't allow your site. See [deployment.md](deployment.md), "Optional: where encrypted files are stored". |
| Phone approval: the phone never shows the request | The phone only checks while NexLock is **open, in front and unlocked** on it. Open it from the Home Screen and unlock. Requests expire after 2 minutes: ask again from the laptop if needed. |
| Phone approval: the codes on the two screens differ | Tap **Deny**. Something changed the request on its way. Try again; if it happens again, don't approve and check **Activity Logs**. |
| Phone approval: "This device no longer holds the approver key" | The phone's browser data was cleared (or it's a different browser on the phone). Restore it with your recovery code in **Settings & 2FA → Phone Approval**. |
| Phone approval option is missing in the add/edit form | Set up an approver first ([setup: turn on phone approval](setup.md#optional-turn-on-phone-approval)). The option appears once one exists. |
| The backend refuses to start | Read the first error line. It's usually a missing or weak secret in `backend/.env` (each must be 32+ characters and all three must be different). See [setup: start the backend](setup.md#start-the-backend). |
| "Too many requests" when logging in | The login rate limit is working (15 tries per 15 minutes). Wait, or restart the backend during development. |
