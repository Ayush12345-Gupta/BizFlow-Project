import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import AdminLayout from '../layouts/AdminLayout.jsx';
import AuthLayout from '../layouts/AuthLayout.jsx';
import BusinessLayout from '../layouts/BusinessLayout.jsx';
import OfficerLayout from '../layouts/OfficerLayout.jsx';
import ProtectedRoute from './ProtectedRoute.jsx';
import RoleBasedRoute from './RoleBasedRoute.jsx';

const Login = lazy(() => import('../pages/auth/Login.jsx'));
const Register = lazy(() => import('../pages/auth/Register.jsx'));
const ForgotPassword = lazy(() => import('../pages/auth/ForgotPassword.jsx'));

const BusinessDashboard = lazy(() => import('../pages/business/BusinessDashboard.jsx'));
const BusinessNotifications = lazy(() => import('../pages/business/BusinessNotifications.jsx'));
const BusinessProfile = lazy(() => import('../pages/business/BusinessProfile.jsx'));
const ApprovalDiscovery = lazy(() => import('../pages/business/ApprovalDiscovery.jsx'));
const MyBusinesses = lazy(() => import('../pages/business/MyBusinesses.jsx'));
const MyApplications = lazy(() => import('../pages/business/MyApplications.jsx'));
const NewApplication = lazy(() => import('../pages/business/NewApplication.jsx'));
const ApprovalChecklist = lazy(() => import('../pages/business/ApprovalChecklist.jsx'));
const ApplicationDetails = lazy(() => import('../pages/business/ApplicationDetails.jsx'));
const Documents = lazy(() => import('../pages/business/Documents.jsx'));
const Compliance = lazy(() => import('../pages/business/Compliance.jsx'));

const OfficerDashboard = lazy(() => import('../pages/officer/OfficerDashboard.jsx'));
const AssignedApplications = lazy(() => import('../pages/officer/AssignedApplications.jsx'));
const ReviewApplication = lazy(() => import('../pages/officer/ReviewApplication.jsx'));
const DepartmentTasks = lazy(() => import('../pages/officer/DepartmentTasks.jsx'));
const ApplicationReviews = lazy(() => import('../pages/officer/ApplicationReviews.jsx'));
const DocumentVerification = lazy(() => import('../pages/officer/DocumentVerification.jsx'));
const Notifications = lazy(() => import('../pages/officer/Notifications.jsx'));
const ActivityHistory = lazy(() => import('../pages/officer/ActivityHistory.jsx'));
const OfficerProfile = lazy(() => import('../pages/officer/OfficerProfile.jsx'));
const OfficerSettings = lazy(() => import('../pages/officer/OfficerSettings.jsx'));

const AdminDashboard = lazy(() => import('../pages/admin/AdminDashboard.jsx'));
const AdminApplications = lazy(() => import('../pages/admin/AdminApplications.jsx'));
const AdminApplicationDetails = lazy(() => import('../pages/admin/AdminApplicationDetails.jsx'));
const ManageUsers = lazy(() => import('../pages/admin/ManageUsers.jsx'));
const ManageDepartments = lazy(() => import('../pages/admin/ManageDepartments.jsx'));
const ManageApprovals = lazy(() => import('../pages/admin/ManageApprovals.jsx'));
const ManageWorkflows = lazy(() => import('../pages/admin/ManageWorkflows.jsx'));
const Reports = lazy(() => import('../pages/admin/Reports.jsx'));
const AuditLogs = lazy(() => import('../pages/admin/AuditLogs.jsx'));
const AdminNotifications = lazy(() => import('../pages/admin/Notifications.jsx'));
const AdminProfile = lazy(() => import('../pages/admin/AdminProfile.jsx'));
const AdminSettings = lazy(() => import('../pages/admin/AdminSettings.jsx'));

const NotFound = lazy(() => import('../pages/NotFound.jsx'));

function RouteLoadingFallback() {
  return (
    <div aria-live="polite" className="apps-loading" role="status">
      <span className="apps-loading-spinner" /> Loading page…
    </div>
  );
}

function AppRoutes() {
  return (
    <Suspense fallback={<RouteLoadingFallback />}>
      <Routes>
        <Route element={<AuthLayout />}>
          <Route index element={<Navigate replace to="/login" />} />
          <Route path="login" element={<Login />} />
          <Route path="register" element={<Register />} />
          <Route path="forgot-password" element={<ForgotPassword />} />
        </Route>
        <Route element={<ProtectedRoute />}>
          <Route element={<RoleBasedRoute allowedRoles={['business']} />}>
            <Route element={<BusinessLayout />} path="business">
              <Route index element={<BusinessDashboard />} />
              <Route path="businesses" element={<MyBusinesses />} />
              <Route path="profile" element={<BusinessProfile />} />
              <Route path="applications" element={<MyApplications />} />
              <Route path="applications/new" element={<NewApplication />} />
              <Route path="applications/:applicationId" element={<ApplicationDetails />} />
              <Route path="checklist" element={<ApprovalChecklist />} />
              <Route path="documents" element={<Documents />} />
              <Route path="compliance" element={<Compliance />} />
              <Route path="approvals" element={<ApprovalDiscovery />} />
              <Route
                path="notifications"
                element={<BusinessNotifications />}
              />
              <Route path="settings" element={<Navigate replace to="/business/profile" />} />
            </Route>
          </Route>
          <Route element={<RoleBasedRoute allowedRoles={['officer']} />}>
            <Route element={<OfficerLayout />} path="officer">
              <Route index element={<OfficerDashboard />} />
              <Route path="applications" element={<AssignedApplications />} />
              <Route path="applications/:applicationId/review" element={<ReviewApplication />} />
              <Route path="reviews" element={<ApplicationReviews />} />
              <Route path="tasks" element={<DepartmentTasks />} />
              <Route path="documents" element={<DocumentVerification />} />
              <Route path="notifications" element={<Notifications />} />
              <Route path="activity" element={<ActivityHistory />} />
              <Route path="profile" element={<OfficerProfile />} />
              <Route path="settings" element={<OfficerSettings />} />
            </Route>
          </Route>
          <Route element={<RoleBasedRoute allowedRoles={['admin']} />}>
            <Route element={<AdminLayout />} path="admin">
              <Route index element={<AdminDashboard />} />
              <Route path="applications" element={<AdminApplications />} />
              <Route path="applications/:applicationId" element={<AdminApplicationDetails />} />
              <Route path="users" element={<ManageUsers />} />
              <Route path="departments" element={<ManageDepartments />} />
              <Route path="approvals" element={<ManageApprovals />} />
              <Route path="workflows" element={<ManageWorkflows />} />
              <Route path="reports" element={<Reports />} />
              <Route path="audit-logs" element={<AuditLogs />} />
              <Route path="notifications" element={<AdminNotifications />} />
              <Route path="profile" element={<AdminProfile />} />
              <Route path="settings" element={<AdminSettings />} />
            </Route>
          </Route>
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}

export default AppRoutes;
