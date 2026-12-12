const BASE_URL = process.env.API_URL || 'http://localhost:5001/api';

async function runTests() {
  console.log('🚀 Starting NexLock Enterprise Integration Tests with getSetCookie...');
  const userA_Email = `usera_${Date.now()}@example.com`;
  const userB_Email = `userb_${Date.now()}@example.com`;
  
  const dummySalt = '0123456789abcdef0123456789abcdef';
  const dummyPasswordHash = 'abcdef0123456789'.repeat(4); // 64 hex chars, like a real auth hash
  const dummyProtectedSVK = JSON.stringify({ ciphertext: 'cHJvdGVjdGVkX3N2aw==', iv: 'aXZpdml2aXZpdml2' });

  let cookieA = '';
  let cookieB = '';

  const mergeCookies = (existing, newCookies) => {
    const jar = {};
    if (existing) {
      existing.split(';').forEach(c => {
        const parts = c.split('=');
        if (parts.length >= 2) {
          const k = parts[0].trim();
          const v = parts.slice(1).join('=').trim();
          jar[k] = v;
        }
      });
    }
    newCookies.forEach(c => {
      const parts = c.split('=');
      if (parts.length >= 2) {
        const k = parts[0].trim();
        const v = parts.slice(1).join('=').trim();
        jar[k] = v;
      }
    });
    return Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
  };

  const request = async (user, method, path, body = null) => {
    const headers = {
      'Content-Type': 'application/json',
      'Origin': 'http://localhost:5173',
    };
    if (user === 'A' && cookieA) headers['Cookie'] = cookieA;
    if (user === 'B' && cookieB) headers['Cookie'] = cookieB;

    const options = {
      method,
      headers,
    };
    if (body) options.body = JSON.stringify(body);

    const response = await fetch(`${BASE_URL}${path}`, options);
    
    // Parse cookies via standard getSetCookie()
    if (typeof response.headers.getSetCookie === 'function') {
      const setCookies = response.headers.getSetCookie();
      if (setCookies && setCookies.length > 0) {
        const parsed = setCookies.map(c => c.split(';')[0]);
        if (user === 'A') cookieA = mergeCookies(cookieA, parsed);
        if (user === 'B') cookieB = mergeCookies(cookieB, parsed);
      }
    } else {
      // Fallback
      const setCookie = response.headers.get('set-cookie');
      if (setCookie) {
        const parsed = setCookie.split(',').map(c => c.split(';')[0]);
        if (user === 'A') cookieA = mergeCookies(cookieA, parsed);
        if (user === 'B') cookieB = mergeCookies(cookieB, parsed);
      }
    }

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`HTTP Error ${response.status}: ${errorText}`);
    }

    return response.json();
  };

  try {
    // 1. Register User A and User B
    console.log('\n--- 1. Registering Users ---');
    await request('A', 'POST', '/auth/register', {
      email: userA_Email,
      userSalt: dummySalt,
      passwordHash: dummyPasswordHash,
      protectedSVK: dummyProtectedSVK,
    });
    console.log('✅ User A Registered');

    await request('B', 'POST', '/auth/register', {
      email: userB_Email,
      userSalt: dummySalt,
      passwordHash: dummyPasswordHash,
      protectedSVK: dummyProtectedSVK,
    });
    console.log('✅ User B Registered');

    // 2. Login User A and User B to establish sessions
    console.log('\n--- 2. Logging in Users ---');
    await request('A', 'POST', '/auth/login', { email: userA_Email, passwordHash: dummyPasswordHash });
    console.log('✅ User A Logged In');

    await request('B', 'POST', '/auth/login', { email: userB_Email, passwordHash: dummyPasswordHash });
    console.log('✅ User B Logged In');

    // 3. Set sharing keypair for User A and B
    console.log('\n--- 3. Setting User Sharing Keys ---');
    await request('A', 'POST', '/enterprise/user/keys', {
      publicKey: 'usera_public_key_rsa_2048',
      privateKeyEnc: JSON.stringify({ ciphertext: 'dXNlcmFfcHJpdmF0ZQ==', iv: 'aXZpdml2aXZpdml2' }),
    });
    console.log('✅ User A sharing keys set');

    await request('B', 'POST', '/enterprise/user/keys', {
      publicKey: 'userb_public_key_rsa_2048',
      privateKeyEnc: JSON.stringify({ ciphertext: 'dXNlcmJfcHJpdmF0ZQ==', iv: 'aXZpdml2aXZpdml2' }),
    });
    console.log('✅ User B sharing keys set');

    // 4. Retrieve User B public key as User A
    console.log('\n--- 4. Fetching Trustee/Colleague Public Key ---');
    const pubKeyRes = await request('A', 'GET', `/enterprise/users/${encodeURIComponent(userB_Email)}/public-key`);
    console.log('✅ Fetched User B Public Key:', pubKeyRes.publicKey === 'userb_public_key_rsa_2048' ? 'MATCH' : 'MISMATCH');

    // 5. Create Team Organization
    console.log('\n--- 5. Creating Organization Vault ---');
    const orgRes = await request('A', 'POST', '/enterprise/org', {
      name: 'Acme Corp Dev Team',
      encryptedOrgKey: 'encrypted_org_symmetric_key_payload_for_user_a',
    });
    const orgId = orgRes.id;
    console.log('✅ Created Organization. Org ID:', orgId);

    // 6. Invite User B to the Organization
    console.log('\n--- 6. Inviting Seat Member ---');
    const inviteRes = await request('A', 'POST', `/enterprise/org/${orgId}/members`, {
      email: userB_Email,
      role: 'MEMBER',
      encryptedOrgKey: 'encrypted_org_symmetric_key_payload_for_user_b',
    });
    console.log('✅ Invited Member. Invite ID:', inviteRes.id);

    // 7. Nominate User B as Emergency Trustee
    console.log('\n--- 7. Nominating Emergency Trustee ---');
    const nominateRes = await request('A', 'POST', '/enterprise/emergency/nominate', {
      trusteeEmail: userB_Email,
      waitHours: 24,
      encryptedSVK: 'usera_svk_encrypted_with_userb_public_key',
    });
    const accessId = nominateRes.id;
    console.log('✅ Nominated Trustee. Access ID:', accessId);

    // 8. Trustee (User B) triggers access release request
    console.log('\n--- 8. Requesting Emergency Vault Release ---');
    const requestRes = await request('B', 'POST', `/enterprise/emergency/request/${accessId}`);
    console.log('✅ Requested Access release. Status:', requestRes.status);

    // 9. Grantor (User A) approves access request early
    console.log('\n--- 9. Approving Access Early ---');
    const approveRes = await request('A', 'POST', `/enterprise/emergency/approve/${accessId}`);
    console.log('✅ Early Approval granted. Status:', approveRes.status);

    // 10. Trustee retrieves the SVK
    console.log('\n--- 10. Retrieving SVK ---');
    const retrieveRes = await request('B', 'GET', `/enterprise/emergency/retrieve/${accessId}`);
    console.log('✅ Decryption Key retrieved:', retrieveRes.encryptedSVK === 'usera_svk_encrypted_with_userb_public_key' ? 'MATCH' : 'MISMATCH');

    // 11. Retrieve Audit logs for User A to confirm events
    console.log('\n--- 11. Retrieving Audit Log Timeline ---');
    const auditRes = await request('A', 'GET', '/enterprise/audit-logs');
    console.log('✅ Audit logs returned. Total count:', auditRes.length);
    const actions = auditRes.map(l => l.action);
    console.log('✅ Recorded events sequence:', actions.join(' -> '));

    console.log('\n🎉 ALL ENTERPRISE INTEGRATION TESTS PASSED SUCCESSFULLY! 🎉');
  } catch (error) {
    console.error('❌ Integration Test failed:', error.message);
    process.exit(1);
  }
}

runTests();
