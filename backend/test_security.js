// Security regression tests for NexLock's API.
// Each test reproduces an attack that used to work and checks that it now fails.
// Run against a dev server:  API_URL=http://localhost:5001/api node test_security.js
const crypto = require('crypto');
const { generate } = require('otplib');

const BASE_URL = process.env.API_URL || 'http://localhost:5001/api';
const ORIGIN = process.env.FRONTEND_URL || 'http://localhost:5173';

const authHash = 'abcdef0123456789'.repeat(4);
const salt = '0123456789abcdef0123456789abcdef';
const encrypted = (text) =>
  JSON.stringify({ ciphertext: Buffer.from(text).toString('base64'), iv: 'aXZpdml2aXZpdml2' });

let failures = 0;
const check = (name, condition, detail = '') => {
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!condition) failures++;
};

// Minimal cookie jar per simulated client
const jars = {};
const updateJar = (who, res) => {
  jars[who] = jars[who] || {};
  for (const cookie of res.headers.getSetCookie()) {
    const [pair] = cookie.split(';');
    const index = pair.indexOf('=');
    const name = pair.slice(0, index);
    const value = pair.slice(index + 1);
    if (value) jars[who][name] = value;
    else delete jars[who][name];
  }
};
const cookieHeader = (who) =>
  Object.entries(jars[who] || {}).map(([k, v]) => `${k}=${v}`).join('; ');

const request = async (who, method, path, body) => {
  const res = await fetch(BASE_URL + path, {
    method,
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: cookieHeader(who) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  updateJar(who, res);
  let data = null;
  try {
    data = await res.json();
  } catch {}
  return { status: res.status, data };
};

const registerUser = async (who) => {
  const email = `sec_${who}_${Date.now()}@example.com`.toLowerCase();
  const res = await request(who, 'POST', '/auth/register', {
    email,
    userSalt: salt,
    passwordHash: authHash,
    protectedSVK: encrypted('svk'),
  });
  if (res.status !== 201) throw new Error(`Register ${who} failed: ${JSON.stringify(res.data)}`);
  return email;
};

async function run() {
  const emailA = await registerUser('A');
  const emailB = await registerUser('B');
  const emailC = await registerUser('C');

  // 1. Salt endpoint must not reveal whether an email is registered
  const realSalt = await request('X', 'GET', `/auth/salt?email=${encodeURIComponent(emailA)}`);
  const fakeSalt = await request('X', 'GET', `/auth/salt?email=nobody_${Date.now()}@example.com`);
  check(
    'salt response identical in shape for known and unknown emails',
    JSON.stringify(Object.keys(realSalt.data)) === JSON.stringify(Object.keys(fakeSalt.data)) &&
      !('exists' in realSalt.data) &&
      /^[0-9a-f]{32}$/.test(fakeSalt.data.salt)
  );

  // 2. Input validation rejects malformed bodies with 400 instead of storing them
  const badItem = await request('A', 'POST', '/vault/items', { type: 'LOGIN', name: 'plaintext!', encryptedData: 'x' });
  check('vault item with non-encrypted payload rejected', badItem.status === 400, `status ${badItem.status}`);
  const badType = await request('A', 'POST', '/vault/items', { type: 'ADMIN', name: encrypted('n'), encryptedData: encrypted('d') });
  check('vault item with invalid type rejected', badType.status === 400, `status ${badType.status}`);

  // 3. Org members cannot be invited as OWNER, and ADMINs cannot create ADMINs
  await request('A', 'POST', '/enterprise/user/keys', { publicKey: 'cHViQQ==', privateKeyEnc: encrypted('privA') });
  const keyReplace = await request('A', 'POST', '/enterprise/user/keys', { publicKey: 'ZXZpbA==', privateKeyEnc: encrypted('evil') });
  check('existing sharing public key cannot be replaced', keyReplace.status === 409, `status ${keyReplace.status}`);

  const org = await request('A', 'POST', '/enterprise/org', { name: 'Sec Test Org', encryptedOrgKey: 'b3JnS2V5QQ==' });
  const asOwner = await request('A', 'POST', `/enterprise/org/${org.data.id}/members`, {
    email: emailB, role: 'OWNER', encryptedOrgKey: 'b3JnS2V5Qg==',
  });
  check('invite with role OWNER rejected', asOwner.status === 400, `status ${asOwner.status}`);

  const asAdmin = await request('A', 'POST', `/enterprise/org/${org.data.id}/members`, {
    email: emailB, role: 'ADMIN', encryptedOrgKey: 'b3JnS2V5Qg==',
  });
  check('owner can invite an ADMIN', asAdmin.status === 201, `status ${asAdmin.status}`);

  const adminMakesAdmin = await request('B', 'POST', `/enterprise/org/${org.data.id}/members`, {
    email: emailC, role: 'ADMIN', encryptedOrgKey: 'b3JnS2V5Qw==',
  });
  check('ADMIN cannot grant the ADMIN role', adminMakesAdmin.status === 403, `status ${adminMakesAdmin.status}`);

  // 3b. Removing a member requires rotating the org key for everyone who stays
  const adminMembers = await request('A', 'GET', '/enterprise/admin/members');
  const orgMembers = adminMembers.data.filter((m) => m.orgId === org.data.id);
  const memberB = orgMembers.find((m) => m.user.email === emailB);
  const memberA = orgMembers.find((m) => m.user.email === emailA);
  check('admin member list hides wrapped org keys', orgMembers.every((m) => !('encryptedOrgKey' in m)));

  const noRotation = await request('A', 'DELETE', `/enterprise/admin/members/${memberB.id}`, {});
  check('member removal without key rotation rejected', noRotation.status === 400, `status ${noRotation.status}`);
  const partialRotation = await request('A', 'DELETE', `/enterprise/admin/members/${memberB.id}`, {
    rotatedKeys: [{ membershipId: memberB.id, encryptedOrgKey: 'bmV3S2V5' }],
  });
  check('rotation that still includes the removed member rejected', partialRotation.status === 400, `status ${partialRotation.status}`);
  const rotated = await request('A', 'DELETE', `/enterprise/admin/members/${memberB.id}`, {
    rotatedKeys: [{ membershipId: memberA.id, encryptedOrgKey: 'bmV3T3JnS2V5QQ==' }],
  });
  check('member removed with key rotation', rotated.status === 200, `status ${rotated.status}`);
  const orgsAfter = await request('A', 'GET', '/enterprise/org');
  check(
    'remaining member received the rotated key',
    orgsAfter.data.find((m) => m.orgId === org.data.id)?.encryptedOrgKey === 'bmV3T3JnS2V5QQ=='
  );

  // 3c. Vault items use client-chosen IDs (bound into the ciphertext AAD)
  const itemId = crypto.randomUUID();
  const v2 = (t) => JSON.stringify({ v: 2, ciphertext: Buffer.from(t).toString('base64'), iv: 'aXZpdml2aXZpdml2' });
  const someCommitment = (seq) => ({ seq, root: 'ab'.repeat(32), tag: 'cd'.repeat(32) });
  const noCommitment = await request('A', 'POST', '/vault/items', { id: itemId, type: 'LOGIN', name: v2('n'), encryptedData: v2('d') });
  check('vault change without a commitment rejected', noCommitment.status === 400, `status ${noCommitment.status}`);
  const created = await request('A', 'POST', '/vault/items', { id: itemId, type: 'LOGIN', name: v2('n'), encryptedData: v2('d'), commitment: someCommitment(1) });
  check('vault item stored under the client-chosen ID', created.status === 201 && created.data.id === itemId, `status ${created.status}`);
  const duplicate = await request('C', 'POST', '/vault/items', { id: itemId, type: 'LOGIN', name: v2('n'), encryptedData: v2('d'), commitment: someCommitment(1) });
  check('another user cannot claim an existing item ID', duplicate.status === 409, `status ${duplicate.status}`);

  // 3d. /auth/me restores a session without spending a refresh token
  const meRes = await request('A', 'GET', '/auth/me');
  check('/auth/me returns account and sharing key state', meRes.status === 200 && meRes.data.user.publicKey === 'cHViQQ==');

  // 4. Emergency access: wrapped key is never listed, revoke is final
  const nomination = await request('A', 'POST', '/enterprise/emergency/nominate', {
    trusteeEmail: emailB, waitHours: 24, encryptedSVK: 'd3JhcHBlZFNWSw==',
  });
  check('nomination response hides the wrapped key', nomination.status === 201 && !('encryptedSVK' in nomination.data));

  const grantors = await request('B', 'GET', '/enterprise/emergency/grantors');
  check(
    'trustee list does not include the wrapped vault key',
    grantors.status === 200 && grantors.data.length === 1 && !('encryptedSVK' in grantors.data[0])
  );

  const early = await request('B', 'GET', `/enterprise/emergency/retrieve/${nomination.data.id}`);
  check('key not released before request', early.status === 403, `status ${early.status}`);

  const approveUnrequested = await request('A', 'POST', `/enterprise/emergency/approve/${nomination.data.id}`);
  check('cannot approve an access that was never requested', approveUnrequested.status === 400, `status ${approveUnrequested.status}`);

  await request('B', 'POST', `/enterprise/emergency/request/${nomination.data.id}`);
  const pending = await request('B', 'GET', `/enterprise/emergency/retrieve/${nomination.data.id}`);
  check('key not released during the wait period', pending.status === 403, `status ${pending.status}`);

  await request('A', 'POST', `/enterprise/emergency/reject/${nomination.data.id}`);
  const reRequest = await request('B', 'POST', `/enterprise/emergency/request/${nomination.data.id}`);
  check('trustee cannot re-request after revoke', reRequest.status === 400, `status ${reRequest.status}`);
  const afterRevoke = await request('B', 'GET', `/enterprise/emergency/retrieve/${nomination.data.id}`);
  check('key not released after revoke', afterRevoke.status === 403, `status ${afterRevoke.status}`);

  // 5. 2FA secret cannot be replaced while 2FA is active
  const setup = await request('A', 'POST', '/auth/2fa/setup');
  const code = await generate({ secret: setup.data.secret });
  const enable = await request('A', 'POST', '/auth/2fa/enable', { code });
  check('2FA can be enabled', enable.status === 200, `status ${enable.status}`);
  const resetup = await request('A', 'POST', '/auth/2fa/setup');
  check('2FA setup refused while 2FA is enabled', resetup.status === 409, `status ${resetup.status}`);

  // 5b. A TOTP code cannot be used twice (the enable step already consumed it)
  const replayLogin = await request('A2', 'POST', '/auth/login', { email: emailA, passwordHash: authHash, twoFactorCode: code });
  check('reused TOTP code rejected at login', replayLogin.status === 401, `status ${replayLogin.status}`);

  // 6. Refresh tokens rotate; replaying an old one revokes the session
  const oldRefreshJar = { ...jars.C };
  const firstRefresh = await request('C', 'POST', '/auth/refresh');
  check('refresh works once', firstRefresh.status === 200, `status ${firstRefresh.status}`);
  check('refresh issues a new refresh token', jars.C.refreshToken !== oldRefreshJar.refreshToken);

  jars.Thief = oldRefreshJar;
  const replay = await request('Thief', 'POST', '/auth/refresh');
  check('replayed refresh token rejected', replay.status === 401, `status ${replay.status}`);
  const victimAfter = await request('C', 'GET', '/vault/items');
  check('session revoked after refresh token reuse', victimAfter.status === 401, `status ${victimAfter.status}`);

  // 7. Unknown routes return JSON 404 (no framework fingerprint)
  const unknown = await fetch(BASE_URL + '/does-not-exist');
  check('unknown route returns 404 JSON', unknown.status === 404 && !unknown.headers.get('x-powered-by'));

  console.log(failures === 0 ? '\nAll security checks passed' : `\n${failures} security check(s) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}

run().catch((err) => {
  console.error('Test run crashed:', err);
  process.exit(1);
});
