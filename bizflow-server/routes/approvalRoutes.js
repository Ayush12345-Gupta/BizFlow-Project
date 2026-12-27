import { Router } from 'express';
import { listApprovals, getApprovalById } from '../controllers/approvalController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = Router();

router.use(protect);
router.get('/', listApprovals);
router.get('/:id', getApprovalById);

export default router;
