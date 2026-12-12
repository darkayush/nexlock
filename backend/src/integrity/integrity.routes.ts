import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { apiRateLimiter, lookupRateLimiter } from '../middleware/rateLimit.middleware.js';
import {
  getStatus,
  getVaultCommitment,
  bootstrapVaultCommitment,
  getProof,
  getAuditChain,
} from './integrity.controller.js';

const router = Router();

router.get('/status', lookupRateLimiter, getStatus);

router.use(authenticate);
router.use(apiRateLimiter);

router.get('/vault-commitment', getVaultCommitment);
router.post('/vault-commitment', bootstrapVaultCommitment);
router.get('/proof', getProof);
router.get('/audit', getAuditChain);

export default router;
