import { Router } from 'express';
import {
  getApplications,
  getApplicationSummary,
  getApplication,
  createApplication,
  updateApplication,
  submitApplication,
  deleteApplication,
  uploadApplicationDocuments,
} from '../controllers/applicationController.js';
import { protect } from '../middleware/authMiddleware.js';
import { authorize } from '../middleware/roleMiddleware.js';
import { upload, validateUploadedFiles } from '../middleware/uploadMiddleware.js';

const router = Router();

router.use(protect);

router.get('/', getApplications);
router.get('/summary', getApplicationSummary);
router.post('/', authorize('business'), createApplication);
router.post('/:id/documents', authorize('business'), upload.array('files', 10), validateUploadedFiles, uploadApplicationDocuments);
router.post('/:id/submit', authorize('business'), submitApplication);
router.get('/:id', getApplication);
router.put('/:id', authorize('business'), updateApplication);
router.delete('/:id', authorize('business'), deleteApplication);

export default router;
