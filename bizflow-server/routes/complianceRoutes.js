import { Router } from 'express';
import { getComplianceRecords, getComplianceRecord } from '../controllers/complianceController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = Router();

router.use(protect);
router.get('/', getComplianceRecords);
router.get('/:id', getComplianceRecord);

export default router;
