import { lazy, Suspense } from 'react';
import { ArrowRight, BadgeCheck, Building2, CircleAlert, Clock3, Compass, FilePlus, Files } from 'lucide-react';
import { Link, useOutletContext } from 'react-router-dom';
import ActionRequired from '../../components/dashboard/ActionRequired.jsx';
import RecentApplications from '../../components/dashboard/RecentApplications.jsx';
import StatCard from '../../components/dashboard/StatCard.jsx';
import UpcomingRenewals from '../../components/dashboard/UpcomingRenewals.jsx';
import {
  APPLICATION_STATUSES,
  APPLICATION_STATUS_OPTIONS,
  getApplicationStatusLabel,
} from '../../data/applicationsDemoData.js';
import { getComplianceDaysRemaining } from '../../services/complianceService.js';

const ApplicationChart = lazy(() => import('../../components/dashboard/ApplicationChart.jsx'));

const statisticIcons = {
  files: Files,
  clock: Clock3,
  check: BadgeCheck,
  alert: CircleAlert,
};

const quickActions = [
  {
    label: 'Add Business',
    detail: 'Register another business',
    to: '/business/businesses',
    icon: Building2,
    tone: 'blue',
  },
  {
    label: 'Discover Approvals',
    detail: 'Find permits for your needs',
    to: '/business/approvals',
    icon: Compass,
    tone: 'violet',
  },
  {
    label: 'Submit Application',
    detail: 'Start a new submission',
    to: '/business/applications/new',
    icon: FilePlus,
    tone: 'green',
  },
];

function BusinessDashboard() {
  const { searchTerm = '', applications = [], complianceRecords = [] } = useOutletContext();
  const searchQuery = searchTerm.trim().toLowerCase();
  const upcomingRenewals = complianceRecords
    .map((record) => ({
      id: record.id,
      licenceName: record.approvalName,
      businessName: record.businessName,
      expiresOn: record.expiryDate,
      daysRemaining: getComplianceDaysRemaining(record.expiryDate),
    }))
    .filter((record) => record.daysRemaining !== null && record.daysRemaining >= 0 && record.daysRemaining <= 90)
    .sort((left, right) => left.daysRemaining - right.daysRemaining);
  const activeApplications = applications.filter((application) => application.status !== APPLICATION_STATUSES.DRAFT);
  const countByStatus = (status) => activeApplications.filter((application) => application.status === status).length;
  const pendingCount = [APPLICATION_STATUSES.SUBMITTED, APPLICATION_STATUSES.UNDER_REVIEW, APPLICATION_STATUSES.ACTION_REQUIRED]
    .reduce((count, status) => count + countByStatus(status), 0);
  const stats = [
    { label: 'Total Applications', value: activeApplications.length, detail: 'Across your application records', icon: 'files', tone: 'blue' },
    { label: 'Pending Applications', value: pendingCount, detail: 'Awaiting review or action', icon: 'clock', tone: 'amber' },
    { label: 'Approved Applications', value: countByStatus(APPLICATION_STATUSES.APPROVED), detail: 'Approved applications', icon: 'check', tone: 'green' },
    { label: 'Action Required', value: countByStatus(APPLICATION_STATUSES.ACTION_REQUIRED), detail: 'Applications requiring your attention', icon: 'alert', tone: 'rose' },
  ];
  const chartData = APPLICATION_STATUS_OPTIONS.map((status) => ({
    name: status.label,
    value: countByStatus(status.value),
    color: {
      submitted: '#f0a83b',
      'under-review': '#35a987',
      'action-required': '#e36c71',
      approved: '#3478f6',
      rejected: '#a8555f',
      draft: '#8a96a8',
    }[status.value],
  })).filter((status) => status.value > 0 && status.name !== 'Draft');
  const filteredApplications = activeApplications
    .filter((application) => (
    [
      application.id,
      application.businessName,
      application.approvalName,
      getApplicationStatusLabel(application.status),
    ].some((value) => (value || '').toLowerCase().includes(searchQuery))
    ))
    .sort((left, right) => new Date(right.submittedAt || 0) - new Date(left.submittedAt || 0))
    .map((application) => ({
      ...application,
      approvalType: application.approvalName,
      statusLabel: getApplicationStatusLabel(application.status),
    }));
  const actionRequiredApplications = applications
    .filter((application) => application.status === APPLICATION_STATUSES.ACTION_REQUIRED)
    .map((application) => ({
      id: application.id,
      businessName: application.businessName,
      title: 'Review the requested action',
      detail: application.officerRemarks?.[application.officerRemarks.length - 1]?.text || 'This application has an action requirement.',
      dueLabel: 'Needs attention',
      icon: 'file',
    }));

  return (
    <div className="business-dashboard">
      <div className="dashboard-demo-note">
        <span aria-hidden="true" className="demo-note-indicator" />
        Live workspace <span>·</span> Showing your application data
      </div>

      <section aria-label="Application statistics" className="dashboard-stats-grid">
        {stats.map((stat) => (
          <StatCard
            detail={stat.detail}
            icon={statisticIcons[stat.icon]}
            key={stat.label}
            label={stat.label}
            tone={stat.tone}
            value={stat.value}
          />
        ))}
      </section>

      <div className="dashboard-grid dashboard-grid--overview">
        <Suspense fallback={<section aria-label="Loading application status chart" className="dashboard-card chart-loading" />}>
          <ApplicationChart data={chartData} />
        </Suspense>
        <UpcomingRenewals renewals={upcomingRenewals} />
      </div>

      <div className="dashboard-grid dashboard-grid--activity">
        <RecentApplications applications={filteredApplications} />
        <ActionRequired actions={actionRequiredApplications} />
      </div>

      <section aria-labelledby="quick-actions-title" className="quick-actions-section">
        <div className="quick-actions-heading">
          <div>
            <h2 id="quick-actions-title">Quick Actions</h2>
            <p>Keep your business moving forward.</p>
          </div>
        </div>
        <div className="quick-actions-grid">
          {quickActions.map(({ label, detail, to, icon: Icon, tone }) => (
            <Link className="quick-action-card" key={to} to={to}>
              <span className={`quick-action-icon quick-action-icon--${tone}`}><Icon aria-hidden="true" size={19} /></span>
              <span className="quick-action-copy"><strong>{label}</strong><small>{detail}</small></span>
              <ArrowRight aria-hidden="true" className="quick-action-arrow" size={17} />
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}

export default BusinessDashboard;
