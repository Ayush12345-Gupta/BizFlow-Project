import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import businessService from '../../services/businessService.js';
import applicationService from '../../services/applicationService.js';
import documentService from '../../services/documentService.js';
import complianceService from '../../services/complianceService.js';
import approvalService from '../../services/approvalService.js';
import notificationService from '../../services/notificationService.js';
import adminService from '../../services/adminService.js';
import { getApiErrorMessage } from '../../services/api.js';
import Footer from './Footer.jsx';
import Header from './Header.jsx';
import Navbar from './Navbar.jsx';
import Sidebar from './Sidebar.jsx';
import OfficerHeader from '../officer/OfficerHeader.jsx';
import OfficerSidebar from '../officer/OfficerSidebar.jsx';
import AdminHeader from '../admin/AdminHeader.jsx';
import AdminSidebar from '../admin/AdminSidebar.jsx';

const EMPTY_ADMIN_DATA = {
  users: [],
  departments: [],
  approvals: [],
  categories: [],
  workflows: [],
  notifications: [],
  settings: {
    emailNotifications: true,
    weeklySummary: false,
    compactTables: false,
    timezone: 'Asia/Kolkata',
  },
  auditLogs: [],
};

function DashboardLayout({ variant = 'standard' }) {
  const { pathname } = useLocation();
  const adminPath = variant === 'admin' ? pathname : '';
  const [isSidebarOpen, setSidebarOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [businesses, setBusinesses] = useState([]);
  const [applications, setApplications] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [complianceRecords, setComplianceRecords] = useState([]);
  const [approvals, setApprovals] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [adminData, setAdminData] = useState(EMPTY_ADMIN_DATA);
  const [dataError, setDataError] = useState('');
  const [loading, setLoading] = useState(true);
  const [initialLoaded, setInitialLoaded] = useState(false);
  const loadedKeyRef = useRef(null);
  const loadKey = `${variant}:${adminPath}`;

  const loadData = useCallback(async ({ preserveView = false } = {}) => {
    setLoading(true);
    setDataError('');
    if (variant === 'admin' && !preserveView) setInitialLoaded(false);
    try {
      if (variant === 'business') {
        const [businessList, appsResult, documentList, complianceList, approvalList, notificationResult] = await Promise.all([
          businessService.listBusinesses(),
          applicationService.listApplications({ limit: 500 }),
          documentService.listDocuments(),
          complianceService.listComplianceRecords(),
          approvalService.listApprovals(),
          notificationService.listNotifications(),
        ]);
        setBusinesses(businessList);
        setApplications(appsResult.applications || []);
        setDocuments(documentList);
        setComplianceRecords(complianceList);
        setApprovals(approvalList);
        setNotifications(notificationResult.notifications || []);
      } else if (variant === 'officer') {
        const [businessList, appsResult, documentList, approvalList, notificationResult] = await Promise.all([
          businessService.listBusinesses(),
          applicationService.listApplications({ limit: 500 }),
          documentService.listDocuments(),
          approvalService.listApprovals(),
          notificationService.listNotifications(),
        ]);
        setBusinesses(businessList);
        setApplications(appsResult.applications || []);
        setDocuments(documentList);
        setApprovals(approvalList);
        setNotifications(notificationResult.notifications || []);
      } else if (variant === 'admin') {
        const settingsPromise = adminService.getSettings();
        const isAdminDetail = /^\/admin\/applications\/[^/]+$/.test(adminPath);

        if (adminPath === '/admin' || adminPath === '/admin/reports' || isAdminDetail) {
          const settings = await settingsPromise;
          setAdminData({ ...EMPTY_ADMIN_DATA, settings });
        } else if (adminPath === '/admin/users') {
          const [users, departments, settings] = await Promise.all([
            adminService.getUsers(),
            adminService.getDepartments(),
            settingsPromise,
          ]);
          setAdminData({ ...EMPTY_ADMIN_DATA, users, departments, settings });
        } else if (adminPath === '/admin/departments') {
          const [users, departments, approvalList, workflows, settings] = await Promise.all([
            adminService.getUsers(),
            adminService.getDepartments(),
            adminService.getApprovals(),
            adminService.getWorkflows(),
            settingsPromise,
          ]);
          setAdminData({ ...EMPTY_ADMIN_DATA, users, departments, approvals: approvalList, workflows, settings });
          setApplications([]);
        } else if (adminPath === '/admin/approvals') {
          const [approvalList, categories, departments, workflows, businessList, settings] = await Promise.all([
            adminService.getApprovals(),
            adminService.getCategories(),
            adminService.getDepartments(),
            adminService.getWorkflows(),
            businessService.listBusinesses(),
            settingsPromise,
          ]);
          setAdminData({ ...EMPTY_ADMIN_DATA, approvals: approvalList, categories, departments, workflows, settings });
          setApplications([]);
          setBusinesses(businessList);
        } else if (adminPath === '/admin/workflows') {
          const [workflows, departments, users, categories, settings] = await Promise.all([
            adminService.getWorkflows(),
            adminService.getDepartments(),
            adminService.getUsers(),
            adminService.getCategories(),
            settingsPromise,
          ]);
          setAdminData({ ...EMPTY_ADMIN_DATA, workflows, departments, users, categories, settings });
        } else if (adminPath === '/admin/applications') {
          const [users, departmentList, settings] = await Promise.all([
            adminService.getUsers(),
            adminService.getDepartments(),
            settingsPromise,
          ]);
          setAdminData({ ...EMPTY_ADMIN_DATA, users, departments: departmentList, settings });
          setApplications([]);
        } else if (adminPath === '/admin/audit-logs') {
          const settings = await settingsPromise;
          setAdminData({ ...EMPTY_ADMIN_DATA, settings });
        } else if (adminPath === '/admin/notifications') {
          const [announcements, settings] = await Promise.all([
            adminService.getAnnouncements(),
            settingsPromise,
          ]);
          setAdminData({ ...EMPTY_ADMIN_DATA, notifications: announcements, settings });
        } else {
          const settings = await settingsPromise;
          setAdminData({ ...EMPTY_ADMIN_DATA, settings });
        }
      }
    } catch (error) {
      setDataError(getApiErrorMessage(error, 'Unable to load workspace data. Please refresh the page.'));
    } finally {
      setLoading(false);
      setInitialLoaded(true);
    }
  }, [adminPath, variant]);

  const refreshData = useCallback(() => loadData({ preserveView: true }), [loadData]);

  useEffect(() => {
    if (loadedKeyRef.current === loadKey) return;
    loadedKeyRef.current = loadKey;
    loadData();
  }, [loadData, loadKey]);

  useEffect(() => {
    setSearchTerm('');
  }, [pathname]);

  const unreadNotificationIds = useMemo(
    () => notifications.filter((notification) => !notification.isRead).map((notification) => notification.id),
    [notifications],
  );

  const markAllNotificationsRead = useCallback(async () => {
    try {
      await notificationService.markAllNotificationsRead();
      setNotifications((current) => current.map((notification) => ({ ...notification, isRead: true })));
    } catch (error) {
      setDataError(getApiErrorMessage(error, 'Unable to update notifications.'));
    }
  }, []);

  const markNotificationRead = useCallback(async (id, read = true) => {
    try {
      await notificationService.markNotificationRead(id, read);
      setNotifications((current) => current.map((notification) => (
        notification.id === id ? { ...notification, isRead: read } : notification
      )));
    } catch (error) {
      setDataError(getApiErrorMessage(error, 'Unable to update the notification.'));
    }
  }, []);

  if (variant === 'business') {
    return (
      <div className="business-app">
        {isSidebarOpen && (
          <button
            aria-label="Close navigation"
            className="business-scrim"
            onClick={() => setSidebarOpen(false)}
            type="button"
          />
        )}
        <Sidebar
          isOpen={isSidebarOpen}
          unreadCount={unreadNotificationIds.length}
          onClose={() => setSidebarOpen(false)}
          variant="business"
        />
        <div className="business-workspace">
          <Header
            isSidebarOpen={isSidebarOpen}
            notifications={notifications}
            onMenuClick={() => setSidebarOpen((open) => !open)}
            onMarkAllNotificationsRead={markAllNotificationsRead}
            onSearchChange={setSearchTerm}
            unreadNotificationIds={unreadNotificationIds}
            searchTerm={searchTerm}
          />
          <main className="business-main">
            {dataError && <p className="admin-error admin-storage-error" role="alert">{dataError}</p>}
            {loading && !initialLoaded ? (
              <div aria-live="polite" className="apps-loading" role="status">
                <span className="apps-loading-spinner" /> Loading your workspace…
              </div>
            ) : (
              <Outlet context={{
                searchTerm,
                onSearchChange: setSearchTerm,
                businesses,
                setBusinesses,
                businessStorageError: dataError,
                documents,
                setDocuments,
                complianceRecords,
                setComplianceRecords,
                approvals,
                notifications,
                unreadNotificationIds,
                markAllNotificationsRead,
                markNotificationRead,
                applications,
                setApplications,
                applicationStorageError: dataError,
                refreshData,
                loading,
              }} />
            )}
          </main>
          <footer className="business-footer">© 2026 BizFlow · Business workspace</footer>
        </div>
      </div>
    );
  }

  if (variant === 'officer') {
    return (
      <div className="officer-app">
        {isSidebarOpen && (
          <button
            aria-label="Close officer navigation"
            className="officer-scrim"
            onClick={() => setSidebarOpen(false)}
            type="button"
          />
        )}
        <OfficerSidebar
          isOpen={isSidebarOpen}
          onClose={() => setSidebarOpen(false)}
        />
        <div className="officer-workspace">
          <OfficerHeader
            applications={applications}
            notifications={notifications}
            unreadNotificationIds={unreadNotificationIds}
            isSidebarOpen={isSidebarOpen}
            onMarkAllNotificationsRead={markAllNotificationsRead}
            onMarkNotificationRead={markNotificationRead}
            onMenuClick={() => setSidebarOpen((open) => !open)}
            onSearchChange={setSearchTerm}
            searchTerm={searchTerm}
          />
          <main className="officer-main">
            {dataError && <p className="admin-error admin-storage-error" role="alert">{dataError}</p>}
            {loading && !initialLoaded ? (
              <div aria-live="polite" className="officer-loading" role="status">
                Loading officer workspace…
              </div>
            ) : (
              <Outlet context={{
                searchTerm,
                onSearchChange: setSearchTerm,
                businesses,
                documents,
                setDocuments,
                approvals,
                notifications,
                unreadNotificationIds,
                markAllNotificationsRead,
                markNotificationRead,
                applications,
                setApplications,
                businessStorageError: dataError,
                applicationStorageError: dataError,
                refreshData,
                loading,
              }} />
            )}
          </main>
          <footer className="officer-footer">BizFlow Officer workspace · Shared application records</footer>
        </div>
      </div>
    );
  }

  if (variant === 'admin') {
    return (
      <div className={`admin-app${adminData.settings.compactTables ? ' admin-app--compact' : ''}`}>
        {isSidebarOpen && <button aria-label="Close admin navigation" className="admin-scrim" onClick={() => setSidebarOpen(false)} type="button" />}
        <AdminSidebar isOpen={isSidebarOpen} onClose={() => setSidebarOpen(false)} />
        <div className="admin-workspace">
          <AdminHeader
            isSidebarOpen={isSidebarOpen}
            onMenuClick={() => setSidebarOpen((open) => !open)}
            onSearchChange={setSearchTerm}
            searchTerm={searchTerm}
          />
          <main className="admin-main">
            {dataError && <p className="admin-error admin-storage-error" role="alert">{dataError}</p>}
            {loading && !initialLoaded ? (
              <div className="admin-empty-state" role="status">
                <h3>Loading admin workspace…</h3>
                <p>Fetching live records from the BizFlow database.</p>
              </div>
            ) : (
              <>
                {loading && (
                  <div aria-live="polite" className="admin-refresh-status" role="status">
                    <span aria-hidden="true" className="admin-refresh-spinner" /> Refreshing admin workspace…
                  </div>
                )}
                <Outlet context={{
                  searchTerm,
                  onSearchChange: setSearchTerm,
                  businesses,
                  businessStorageError: dataError,
                  applications,
                  setApplications,
                  applicationStorageError: dataError,
                  adminData,
                  refreshData,
                  refreshAdminData: refreshData,
                  loading,
                }} />
              </>
            )}
          </main>
          <footer className="admin-footer">BizFlow Administration · Connected to MongoDB</footer>
        </div>
      </div>
    );
  }

  return (
    <>
      <Navbar />
      <div className="dashboard-layout">
        <Sidebar />
        <main className="page-content"><Outlet /></main>
      </div>
      <Footer />
    </>
  );
}

export default DashboardLayout;
