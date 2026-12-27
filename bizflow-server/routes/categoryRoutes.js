import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';
import { getBusinessCategories } from '../controllers/approvalController.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const router = Router();

router.get('/', protect, asyncHandler(async (req, res) => {
  const categories = await getBusinessCategories();
  res.json({ categories });
}));

export default router;
