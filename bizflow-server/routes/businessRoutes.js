import { Router } from 'express';
import {
  getBusinesses,
  getBusinessById,
  createBusiness,
  updateBusiness,
  deleteBusiness,
} from '../controllers/businessController.js';
import { protect } from '../middleware/authMiddleware.js';
import { authorize } from '../middleware/roleMiddleware.js';

const router = Router();

router.use(protect);

router.get('/', getBusinesses);
router.post('/', authorize('business'), createBusiness);
router.get('/:id', getBusinessById);
router.put('/:id', authorize('business', 'admin'), updateBusiness);
router.delete('/:id', authorize('business', 'admin'), deleteBusiness);

export default router;
