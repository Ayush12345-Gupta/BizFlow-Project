import { ArrowUpRight, BadgeCheck, Building2, FileText } from 'lucide-react';

function ApprovalCard({ approval, onView }) {
  const firstDocuments = approval.requiredDocuments.slice(0, 2);

  return (
    <article className="dashboard-card approval-result-card">
      <div className="approval-card-top">
        <span aria-hidden="true" className="approval-card-icon"><Building2 size={19} /></span>
        <span className={`approval-status-chip approval-status-chip--${approval.status}`}>
          <BadgeCheck aria-hidden="true" size={12} />
          {approval.statusLabel}
        </span>
      </div>
      <span className="approval-department">{approval.department}</span>
      <h2>{approval.name}</h2>
      <p className="approval-short-description">{approval.shortDescription}</p>

      <div className="approval-category-tags">
        {approval.categories.map((category) => <span key={category}>{category}</span>)}
      </div>

      <div className="approval-documents-preview">
        <span className="approval-section-label"><FileText aria-hidden="true" size={13} /> Required documents</span>
        <ul>
          {firstDocuments.map((document) => <li key={document}>{document}</li>)}
        </ul>
        {approval.requiredDocuments.length > firstDocuments.length && (
          <span className="approval-more-documents">+{approval.requiredDocuments.length - firstDocuments.length} more in details</span>
        )}
      </div>

      <div className="approval-eligibility-preview">
        <strong>Eligibility snapshot</strong>
        <p>{approval.eligibility}</p>
      </div>

      <div className="approval-card-footer">
        <span className="approval-demo-tag">{approval.isDemoData ? 'DEMO DATA · UNVERIFIED' : 'CATALOGUE ENTRY'}</span>
        <button className="approval-view-button" onClick={() => onView(approval)} type="button">
          View details <ArrowUpRight aria-hidden="true" size={14} />
        </button>
      </div>
    </article>
  );
}

export default ApprovalCard;
