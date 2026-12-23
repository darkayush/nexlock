import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { apiRateLimiter, authRateLimiter, lookupRateLimiter } from '../middleware/rateLimit.middleware.js';
import {
  setUserKeys,
  getUserPublicKey,
  createOrganization,
  listOrganizations,
  inviteOrgMember,
  getBiometricRegisterOptions,
  verifyBiometricRegister,
  getBiometricLoginOptions,
  verifyBiometricLogin,
  nominateTrustee,
  listEmergencyGrantors,
  listEmergencyTrustees,
  requestEmergencyAccess,
  approveEmergencyAccess,
  rejectEmergencyAccess,
  retrieveEmergencySVK,
  getAuditLogs,
  getAdminStats,
  getAdminMembers,
  removeAdminMember,
} from '../controllers/enterprise.controller.js';
import {
  listOrgSecrets,
  getOrgSecret,
  createOrgSecret,
  updateOrgSecret,
  deleteOrgSecret,
} from '../controllers/orgsecret.controller.js';

const router = Router();

// Biometrics login (does NOT require authenticated session since it logs the user in!)
router.get('/biometric/login/options', lookupRateLimiter, getBiometricLoginOptions);
router.post('/biometric/login/verify', authRateLimiter, verifyBiometricLogin);

// All other routes require authentication
router.use(authenticate);
router.use(apiRateLimiter);

// Keys & Secure Sharing
router.post('/user/keys', setUserKeys);
router.get('/users/:email/public-key', getUserPublicKey);

// Organizations & Team Vaults
router.post('/org', createOrganization);
router.get('/org', listOrganizations);
router.post('/org/:orgId/members', inviteOrgMember);

// Shared secrets (e.g. project .env files). Read: any member. Write: OWNER/ADMIN.
router.get('/org/:orgId/secrets', listOrgSecrets);
router.post('/org/:orgId/secrets', createOrgSecret);
router.get('/org/:orgId/secrets/:secretId', getOrgSecret);
router.put('/org/:orgId/secrets/:secretId', updateOrgSecret);
router.delete('/org/:orgId/secrets/:secretId', deleteOrgSecret);

// Biometrics Registration
router.get('/biometric/register/options', getBiometricRegisterOptions);
router.post('/biometric/register/verify', verifyBiometricRegister);

// Emergency Access
router.post('/emergency/nominate', nominateTrustee);
router.get('/emergency/grantors', listEmergencyGrantors);
router.get('/emergency/trustees', listEmergencyTrustees);
router.post('/emergency/request/:accessId', requestEmergencyAccess);
router.post('/emergency/approve/:accessId', approveEmergencyAccess);
router.post('/emergency/reject/:accessId', rejectEmergencyAccess);
router.get('/emergency/retrieve/:accessId', retrieveEmergencySVK);

// Audit Logging
router.get('/audit-logs', getAuditLogs);

// Admin Dashboard
router.get('/admin/stats', getAdminStats);
router.get('/admin/members', getAdminMembers);
router.delete('/admin/members/:membershipId', removeAdminMember);

export default router;
