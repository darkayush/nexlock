import { Router } from 'express';
import {
  getVaultItems,
  getTrashItems,
  createVaultItem,
  updateVaultItem,
  toggleFavorite,
  moveToTrash,
  restoreFromTrash,
  deleteVaultItem,
} from '../controllers/vault.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { apiRateLimiter } from '../middleware/rateLimit.middleware.js';

const router = Router();

router.use(authenticate);
router.use(apiRateLimiter);

router.get('/items', getVaultItems);
router.get('/trash', getTrashItems);
router.post('/items', createVaultItem);
router.put('/items/:itemId', updateVaultItem);
router.patch('/items/:itemId/favorite', toggleFavorite);
router.patch('/items/:itemId/trash', moveToTrash);
router.patch('/items/:itemId/restore', restoreFromTrash);
router.delete('/items/:itemId', deleteVaultItem);

export default router;
