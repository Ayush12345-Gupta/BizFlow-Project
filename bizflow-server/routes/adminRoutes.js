import { Router } from 'express';
import {
  getUsers,
  createUser,
  updateUser,
  updateUserStatus,
  getDepartments,
  createDepartment,
  updateDepartment,
  deleteDepartment,
  getCategories,
  addCategory,
  deleteCategory,
  getWorkflows,
  createWorkflow,
  updateWorkflow,
  deleteWorkflow,
  getAdminSettings,
  updateAdminSettings,
  getAnnouncements,
  createAnnouncement,
  updateAnnouncement,
  deleteAnnouncement,
  getAdminApplications,
  getAdminApplication,
  assignApplication,
  getAuditLogs,
  getReports,
  getDashboard,
} from '../controllers/adminController.js';
import {
  listAllApprovalsForAdmin,
  createApproval,
  updateApproval,
  deleteApproval,
} from '../controllers/approvalController.js';
import { protect } from '../middleware/authMiddleware.js';
import { authorize } from '../middleware/roleMiddleware.js';

const router = Router();

router.use(protect, authorize('admin'));

router.get('/dashboard', getDashboard);
router.get('/reports', getReports);

router.get('/users', getUsers);
router.post('/users', createUser);
router.patch('/users/:id', updateUser);
router.patch('/users/:id/status', updateUserStatus);

router.get('/departments', getDepartments);
router.post('/departments', createDepartment);
router.put('/departments/:id', updateDepartment);
router.delete('/departments/:id', deleteDepartment);

router.get('/approvals', listAllApprovalsForAdmin);
router.post('/approvals', createApproval);
router.put('/approvals/:id', updateApproval);
router.delete('/approvals/:id', deleteApproval);

router.get('/categories', getCategories);
router.post('/categories', addCategory);
router.delete('/categories/:category', deleteCategory);

router.get('/workflows', getWorkflows);
router.post('/workflows', createWorkflow);
router.put('/workflows/:id', updateWorkflow);
router.delete('/workflows/:id', deleteWorkflow);

router.get('/settings', getAdminSettings);
router.put('/settings', updateAdminSettings);

router.get('/notifications', getAnnouncements);
router.post('/notifications', createAnnouncement);
router.patch('/notifications/:id', updateAnnouncement);
router.delete('/notifications/:id', deleteAnnouncement);

router.get('/applications', getAdminApplications);
router.get('/applications/:id', getAdminApplication);
router.patch('/applications/:id/assign', assignApplication);

router.get('/audit-logs', getAuditLogs);

export default router;
