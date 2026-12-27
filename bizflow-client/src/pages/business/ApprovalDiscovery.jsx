import {
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  Building2,
  CircleCheck,
  CircleHelp,
  ClipboardList,
  FileCheck2,
  FileText,
  LoaderCircle,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import ApprovalCard from '../../components/approvals/ApprovalCard.jsx';
import Modal from '../../components/common/Modal.jsx';
import {
  APPROVAL_DISCOVERY_STATUSES,
} from '../../data/approvalDiscoveryDemoData.js';

const ALL_FILTER_VALUE = 'all';
const DEMO_DISCLAIMER = 'DEMO DATA — These sample approval names, department mappings, eligibility notes, document examples and statuses are unverified. They are not official requirements or legal advice. Confirm current rules with the relevant authority before acting.';

function ApprovalDiscovery({ mode = 'discovery' }) {
  const { searchTerm = '', onSearchChange = () => {}, businesses, approvals = [], loading = false } = useOutletContext();
  const approvalCatalogue = approvals;
  const [businessId, setBusinessId] = useState(businesses[0]?.id || '');
  const [categoryFilter, setCategoryFilter] = useState(ALL_FILTER_VALUE);
  const [departmentFilter, setDepartmentFilter] = useState(ALL_FILTER_VALUE);
  const [statusFilter, setStatusFilter] = useState(ALL_FILTER_VALUE);
  const [selectedApproval, setSelectedApproval] = useState(null);
  const selectedBusiness = businesses.find((business) => business.id === businessId);
  const normalizedSearch = searchTerm.trim().toLowerCase();
  const departments = [...new Set(approvalCatalogue.map((approval) => approval.department))].sort();
  const possibleApprovals = selectedBusiness
    ? approvalCatalogue.filter((approval) => approval.categories.includes(selectedBusiness.category))
    : [];
  const summaryCards = [
    { label: 'Relevant approvals', value: possibleApprovals.length, icon: ClipboardList, tone: 'total' },
    {
      label: 'Potential matches',
      value: possibleApprovals.filter((approval) => approval.status === 'potential').length,
      icon: CircleCheck,
      tone: 'potential',
    },
    {
      label: 'Verify eligibility',
      value: possibleApprovals.filter((approval) => approval.status === 'verify').length,
      icon: CircleHelp,
      tone: 'verify',
    },
    {
      label: 'Information only',
      value: possibleApprovals.filter((approval) => approval.status === 'information').length,
      icon: FileCheck2,
      tone: 'information',
    },
  ];
  const matchingApprovals = possibleApprovals.filter((approval) => {
    const matchesCategory = categoryFilter === ALL_FILTER_VALUE || approval.categories.includes(categoryFilter);
    const matchesDepartment = departmentFilter === ALL_FILTER_VALUE || approval.department === departmentFilter;
    const matchesStatus = statusFilter === ALL_FILTER_VALUE || approval.status === statusFilter;
    const searchableText = [
      approval.name,
      approval.department,
      approval.shortDescription,
      approval.eligibility,
      ...approval.categories,
      ...approval.requiredDocuments,
    ].join(' ').toLowerCase();

    return matchesCategory && matchesDepartment && matchesStatus && searchableText.includes(normalizedSearch);
  });
  const selectedStatus = selectedApproval
    ? APPROVAL_DISCOVERY_STATUSES.find((status) => status.value === selectedApproval.status)
    : null;
  const hasDemoApprovals = approvalCatalogue.some((approval) => approval.isDemoData);

  useEffect(() => {
    onSearchChange('');
  }, [onSearchChange]);

  useEffect(() => {
    if (businesses.length > 0 && !businesses.some((business) => business.id === businessId)) {
      setBusinessId(businesses[0].id);
    }
  }, [businesses, businessId]);

  function clearFilters() {
    setCategoryFilter(ALL_FILTER_VALUE);
    setDepartmentFilter(ALL_FILTER_VALUE);
    setStatusFilter(ALL_FILTER_VALUE);
    onSearchChange('');
  }

  function closeDetails() {
    setSelectedApproval(null);
  }

  const applicationUrl = selectedApproval && selectedBusiness
    ? `/business/applications/new?approval=${encodeURIComponent(selectedApproval.id)}&business=${encodeURIComponent(selectedBusiness.id)}`
    : '/business/applications/new';
  const isChecklist = mode === 'checklist';

  return (
    <section
      aria-labelledby="approval-discovery-title"
      className={`approval-discovery-page${isChecklist ? ' approval-discovery-page--checklist' : ''}`}
    >
      <div className="approval-discovery-intro">
        <div>
          <span className="approval-discovery-eyebrow">{isChecklist ? 'BUSINESS READINESS' : 'APPROVAL DIRECTORY'}</span>
          <h2 id="approval-discovery-title">
            {isChecklist ? 'Your business approval checklist' : 'Find approvals for your business'}
          </h2>
          <p>
            {isChecklist
              ? 'Review relevant approvals and required documents that may apply to your business.'
              : 'Explore approvals based on your business category and location.'}
          </p>
        </div>
        <span className="approval-location-chip"><Building2 aria-hidden="true" size={14} /> Maharashtra</span>
      </div>

      {hasDemoApprovals && (
        <aside aria-label="Demo data notice" className="approval-demo-warning" role="note">
          <ShieldAlert aria-hidden="true" size={19} />
          <div>
            <strong>DEMO DATA — Not verified or official</strong>
            <p>{DEMO_DISCLAIMER.replace('DEMO DATA — ', '')}</p>
          </div>
        </aside>
      )}

      {businesses.length > 0 ? (
        <>
          <div className="approval-business-selector">
            <label htmlFor="approval-business-select">
              <span>{isChecklist ? 'Checklist for a registered business' : 'Discover for a registered business'}</span>
              <small>We’ll show entries tagged for its category.</small>
            </label>
            <select
              id="approval-business-select"
              onChange={(event) => {
                setBusinessId(event.target.value);
                setSelectedApproval(null);
                clearFilters();
              }}
              value={businessId}
            >
              {businesses.map((business) => (
                <option key={business.id} value={business.id}>
                  {business.businessName} · {business.category}
                </option>
              ))}
            </select>
          </div>

          <section aria-label="Approval summary" className="approval-summary-grid">
            {summaryCards.map(({ icon: Icon, label, tone, value }) => (
              <article className={`approval-summary-card approval-summary-card--${tone}`} key={tone}>
                <span aria-hidden="true" className="approval-summary-icon"><Icon size={17} /></span>
                <div>
                  <span>{label}</span>
                  <strong>{value}</strong>
                </div>
              </article>
            ))}
          </section>

          <div className="approval-filter-toolbar">
            <label className="approval-filter-select">
              <span>Category</span>
              <select onChange={(event) => setCategoryFilter(event.target.value)} value={categoryFilter}>
                <option value={ALL_FILTER_VALUE}>All matching categories</option>
                {[...new Set(approvalCatalogue.flatMap((approval) => approval.categories))].sort().map((category) => (
                  <option key={category} value={category}>{category}</option>
                ))}
              </select>
            </label>
            <label className="approval-filter-select">
              <span>Department</span>
              <select onChange={(event) => setDepartmentFilter(event.target.value)} value={departmentFilter}>
                <option value={ALL_FILTER_VALUE}>All departments</option>
                {departments.map((department) => <option key={department} value={department}>{department}</option>)}
              </select>
            </label>
            <label className="approval-filter-select">
              <span>Approval status</span>
              <select onChange={(event) => setStatusFilter(event.target.value)} value={statusFilter}>
                <option value={ALL_FILTER_VALUE}>All statuses</option>
                {APPROVAL_DISCOVERY_STATUSES.map((status) => (
                  <option key={status.value} value={status.value}>{status.label}</option>
                ))}
              </select>
            </label>
            {(normalizedSearch || categoryFilter !== ALL_FILTER_VALUE || departmentFilter !== ALL_FILTER_VALUE || statusFilter !== ALL_FILTER_VALUE) && (
              <button className="approval-clear-filters" onClick={clearFilters} type="button">
                Clear filters
              </button>
            )}
          </div>

          <div className="approval-results-heading">
            <div>
              <h3>Potentially applicable approvals</h3>
              <p>
                {selectedBusiness
                  ? `Matches for ${selectedBusiness.category} businesses`
                  : 'Choose a business to see matching approvals'}
              </p>
            </div>
            <span>{matchingApprovals.length} {matchingApprovals.length === 1 ? 'result' : 'results'}</span>
          </div>

          {loading ? (
            <div aria-live="polite" className="approval-loading-state" role="status">
              <LoaderCircle aria-hidden="true" className="approval-loading-spinner" size={22} />
              <span>Loading approvals for {selectedBusiness?.businessName || 'your business'}…</span>
            </div>
          ) : matchingApprovals.length > 0 ? (
            <div className="approval-results-grid">
              {matchingApprovals.map((approval) => {
                const status = APPROVAL_DISCOVERY_STATUSES.find((item) => item.value === approval.status);

                return (
                  <ApprovalCard
                    approval={{ ...approval, statusLabel: status?.label || 'Approval entry' }}
                    key={approval.id}
                    onView={setSelectedApproval}
                  />
                );
              })}
            </div>
          ) : (
            <div className="approval-empty-state">
              <span aria-hidden="true"><Search size={23} /></span>
              <h3>No matching approvals</h3>
              <p>Try clearing a filter or selecting another registered business to explore its category.</p>
              <button className="business-secondary-button" onClick={clearFilters} type="button">Clear filters</button>
            </div>
          )}
        </>
      ) : (
        <div className="approval-empty-state">
          <span aria-hidden="true"><Building2 size={24} /></span>
          <h3>Add a business to discover approvals</h3>
          <p>Choose one of your business profiles to see approval categories that may be relevant.</p>
          <Link className="business-primary-button" to="/business/businesses">Go to My Businesses <ArrowRight size={15} /></Link>
        </div>
      )}

      <Modal
        className="approval-details-modal"
        isOpen={Boolean(selectedApproval)}
        onClose={closeDetails}
        title={selectedApproval?.name || 'Approval details'}
      >
        {selectedApproval && (
          <div className="approval-details-content">
            <div className="approval-details-meta">
              <span className={`approval-status-chip approval-status-chip--${selectedApproval.status}`}>
                <BadgeCheck aria-hidden="true" size={12} /> {selectedStatus?.label}
              </span>
              <span className="approval-detail-department">{selectedApproval.department}</span>
            </div>
            <p className="approval-detail-description">{selectedApproval.description}</p>

            <section className="approval-detail-section">
              <h3><Building2 aria-hidden="true" size={15} /> Category match</h3>
              <p>Selected business: <strong>{selectedBusiness?.businessName || 'No business selected'}</strong></p>
              <div className="approval-category-tags">
                {selectedApproval.categories.map((category) => <span key={category}>{category}</span>)}
              </div>
            </section>

            <section className="approval-detail-section">
              <h3><BadgeCheck aria-hidden="true" size={15} /> Eligibility information</h3>
              <p>{selectedApproval.eligibility}</p>
            </section>

            <section className="approval-detail-section">
              <h3><FileText aria-hidden="true" size={15} /> Required documents</h3>
              <ul className="approval-document-list">
                {selectedApproval.requiredDocuments.map((document) => <li key={document}>{document}</li>)}
              </ul>
              <p className="approval-detail-caveat">Confirm these document requirements with the relevant authority before applying.</p>
            </section>

            {selectedApproval.isDemoData && (
              <div className="approval-detail-warning">
                <AlertTriangle aria-hidden="true" size={16} />
                <p>{DEMO_DISCLAIMER}</p>
              </div>
            )}

            <div className="approval-details-footer">
              <span className="approval-demo-tag">{selectedApproval.isDemoData ? 'DEMO DATA · UNVERIFIED' : 'CATALOGUE ENTRY'}</span>
              <Link className="business-primary-button" onClick={closeDetails} to={applicationUrl}>
                Start Application <ArrowRight aria-hidden="true" size={15} />
              </Link>
            </div>
          </div>
        )}
      </Modal>
    </section>
  );
}

export default ApprovalDiscovery;
