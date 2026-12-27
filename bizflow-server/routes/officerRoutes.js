import { Router } from 'express';
import {
  getOfficerApplications,
  getOfficerApplication,
  updateApplicationStatus,
  addInternalNote,
  getOfficerDashboard,
} from '../controllers/officerController.js';
import { getDocuments, verifyDocument } from '../controllers/documentController.js';
import { protect } from '../middleware/authMiddleware.js';
import { authorize } from '../middleware/roleMiddleware.js';

const router = Router();

router.use(protect, authorize('officer'));

router.get('/dashboard', getOfficerDashboard);
router.get('/applications', getOfficerApplications);
router.get('/applications/:id', getOfficerApplication);
router.patch('/applications/:id/status', updateApplicationStatus);
router.post('/applications/:id/notes', addInternalNote);
router.patch('/applications/:id/documents/:documentId', (req, res, next) => {
  req.expectedApplicationId = req.params.id;
  req.params.id = req.params.documentId;
  return verifyDocument(req, res, next);
});
router.get('/documents', getDocuments);

export default router;
