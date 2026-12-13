import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { apiRateLimiter } from '../middleware/rateLimit.middleware.js';
import {
  getFilesInfo,
  startUpload,
  receiveContent,
  completeUpload,
  getDownload,
  sendContent,
} from '../controllers/files.controller.js';

const router = Router();

router.use(authenticate);
router.use(apiRateLimiter);

router.get('/', getFilesInfo);
router.post('/uploads', startUpload);
router.put('/blobs/:id/content', ...receiveContent);
router.post('/blobs/:id/complete', completeUpload);
router.get('/blobs/:id/download', getDownload);
router.get('/blobs/:id/content', sendContent);

export default router;
