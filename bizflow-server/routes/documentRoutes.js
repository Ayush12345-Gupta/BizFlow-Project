import { Router } from 'express';
import {
  getDocuments,
  uploadManualDocument,
  getDocument,
  downloadDocument,
  replaceDocument,
  verifyDocument,
  deleteDocument,
} from '../controllers/documentController.js';
import { protect } from '../middleware/authMiddleware.js';
import { authorize } from '../middleware/roleMiddleware.js';
import { upload, validateUploadedFiles } from '../middleware/uploadMiddleware.js';

const router = Router();

router.use(protect);

router.get('/', getDocuments);
router.post('/', authorize('business', 'admin'), upload.single('file'), validateUploadedFiles, uploadManualDocument);
router.get('/:id', getDocument);
router.get('/:id/download', downloadDocument);
router.put('/:id/replace', authorize('business', 'admin'), upload.single('file'), validateUploadedFiles, replaceDocument);
router.patch('/:id/verify', authorize('officer', 'admin'), verifyDocument);
router.delete('/:id', authorize('business', 'admin'), deleteDocument);

export default router;
