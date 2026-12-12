import { Router } from 'express';
import {
  getSalt,
  register,
  login,
  refresh,
  logout,
  setup2FA,
  verifyAndEnable2FA,
  disable2FA,
  getSessions,
  revokeSession,
  me,
} from '../controllers/auth.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import {
  authRateLimiter,
  lookupRateLimiter,
  sensitiveActionRateLimiter,
} from '../middleware/rateLimit.middleware.js';

const router = Router();

router.get('/salt', lookupRateLimiter, getSalt);
router.post('/register', authRateLimiter, register);
router.post('/login', authRateLimiter, login);
router.post('/refresh', lookupRateLimiter, refresh);
router.post('/logout', authenticate, logout);
router.get('/me', authenticate, me);

// 2FA Routes
router.post('/2fa/setup', authenticate, sensitiveActionRateLimiter, setup2FA);
router.post('/2fa/enable', authenticate, sensitiveActionRateLimiter, verifyAndEnable2FA);
router.post('/2fa/disable', authenticate, sensitiveActionRateLimiter, disable2FA);

// Session Routes
router.get('/sessions', authenticate, getSessions);
router.delete('/sessions/:sessionId', authenticate, revokeSession);

export default router;
