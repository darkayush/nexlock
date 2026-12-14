# Testing

[← Back to README](../README.md)

Start the backend first ([setup: start the backend](setup.md#start-the-backend)). Then, from the `backend/` folder:

| Test | Command | What it checks |
|---|---|---|
| Security | `API_URL=http://localhost:5001/api node test_security.js` | 30+ checks: bad or unencrypted input, role abuse in teams, key rotation on removal, vault changes without a fingerprint, stealing another user's item ID, emergency-access steps, 2FA code reuse, refresh-token reuse, hidden server headers. |
| Enterprise | `API_URL=http://localhost:5001/api node test_enterprise.js` | Teams, roles, key rotation, emergency access (15 checks). |
| Integrity | see below | The full blockchain anchoring flow and 9 different tampering attacks (20 checks). |
| Smart contract | `cd blockchain && npm test` | The contract can only append, never overwrite (4 checks). |

The integrity test needs the local blockchain from [setup: turn on blockchain anchoring](setup.md#optional-turn-on-blockchain-anchoring) running and the backend started with the `ANCHOR_*` settings:

```bash
API_URL=http://localhost:5001/api ANCHOR_RPC_URL=http://127.0.0.1:8545 \
ANCHOR_CONTRACT_ADDRESS=0x... ANCHOR_PRIVATE_KEY=0x... npx tsx test_integrity.mts
```

It pretends to be a hacker with full database access (edits items, deletes them, rolls the vault back, forges fingerprints, rewrites the activity log) and confirms that **every** attack is detected.

> ⚠️ The login rate limit is real, so running the security test many times in a row can lock you out for 15 minutes. Restart the backend to reset it during development.

Last results (13 December 2026, full check in Round 15): security ✅ 31/31 · enterprise ✅ 15/15 · integrity ✅ 20/20 · contract ✅ 4/4 · browser end-to-end ✅ 19/19 · HTTP security probes ✅ 21/21 · crypto unit checks ✅ 13/13 · biometric bypass attempts ✅ all refused · frontend, backend and extension type-check and build cleanly.

Always run the tests against a **separate test database** (set `DATABASE_URL` for both the backend and the test command), never your real one: the integrity test edits the database on purpose to play the attacker.
