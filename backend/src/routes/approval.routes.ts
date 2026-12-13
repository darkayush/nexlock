import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { apiRateLimiter, sensitiveActionRateLimiter } from '../middleware/rateLimit.middleware.js';
import {
  getDevice,
  registerDevice,
  getRecoveryBlob,
  removeDevice,
  createRequest,
  listPending,
  respondToRequest,
  getRequestStatus,
  cancelRequest,
} from '../controllers/approval.controller.js';

const router = Router();

router.use(authenticate);
router.use(apiRateLimiter);

// The approver device (phone)
router.get('/device', getDevice);
router.post('/device', sensitiveActionRateLimiter, registerDevice);
router.get('/device/recovery', sensitiveActionRateLimiter, getRecoveryBlob);
router.post('/device/remove', sensitiveActionRateLimiter, removeDevice);

// Requests to open a protected password
router.post('/requests', createRequest);
router.get('/requests/pending', listPending);
router.get('/requests/:id', getRequestStatus);
router.post('/requests/:id/respond', respondToRequest);
router.post('/requests/:id/cancel', cancelRequest);

export default router;
