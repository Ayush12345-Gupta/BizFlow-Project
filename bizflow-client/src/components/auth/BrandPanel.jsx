import { BadgeCheck, Check, FileCheck2, ShieldCheck, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';

const features = [
  { icon: FileCheck2, title: 'Simplified Approvals', detail: 'Move every submission forward.' },
  { icon: BadgeCheck, title: 'Transparent Tracking', detail: 'Know exactly where things stand.' },
  { icon: ShieldCheck, title: 'Smarter Compliance', detail: 'Stay prepared at every step.' },
];

function BrandPanel() {
  return (
    <aside className="brand-panel">
      <div aria-hidden="true" className="brand-orb brand-orb--top" />
      <div aria-hidden="true" className="brand-orb brand-orb--bottom" />
      <div className="brand-content">
        <Link aria-label="BizFlow home" className="brand-logo" to="/login">
          <span aria-hidden="true" className="brand-logo-mark"><Check size={19} strokeWidth={3} /></span>
          <span>BizFlow</span>
        </Link>

        <div className="brand-intro">
          <span className="brand-eyebrow"><Sparkles aria-hidden="true" size={14} /> BUSINESS, IN BETTER FLOW</span>
          <h1>Simplifying Business Approvals.</h1>
          <p>
            One platform to manage business registrations, regulatory approvals and compliance
            — with complete transparency.
          </p>
        </div>

        <div aria-label="BizFlow approval workflow preview" className="workflow-illustration">
          <div className="workflow-topline">
            <span className="workflow-window-dots"><i /><i /><i /></span>
            <span>APPLICATION OVERVIEW</span>
            <span className="workflow-menu">•••</span>
          </div>
          <div className="workflow-body">
            <div className="workflow-summary">
              <span className="workflow-document"><FileCheck2 size={20} /></span>
              <span><strong>Business registration</strong><small>Application #BF-2048</small></span>
              <span className="workflow-status"><span /> In review</span>
            </div>
            <div className="workflow-steps">
              <div className="workflow-step workflow-step--complete">
                <span className="workflow-step-icon"><Check size={12} /></span>
                <span><strong>Application submitted</strong><small>Today, 9:41 AM</small></span>
                <span className="workflow-step-label">Complete</span>
              </div>
              <div className="workflow-step workflow-step--active">
                <span className="workflow-step-icon"><span /></span>
                <span><strong>Department review</strong><small>Estimated 2–3 business days</small></span>
                <span className="workflow-step-label">In progress</span>
              </div>
              <div className="workflow-step workflow-step--upcoming">
                <span className="workflow-step-icon"><span /></span>
                <span><strong>Final approval</strong><small>Next step</small></span>
              </div>
            </div>
          </div>
          <div className="workflow-verified"><ShieldCheck size={15} /> Your progress is saved and secure</div>
        </div>

        <ul className="brand-features">
          {features.map(({ icon: Icon, title, detail }) => (
            <li key={title}>
              <span className="brand-feature-icon"><Icon aria-hidden="true" size={17} /></span>
              <span><strong>{title}</strong><small>{detail}</small></span>
            </li>
          ))}
        </ul>

        <p className="brand-footer">Built for businesses. Designed for transparency.</p>
      </div>
    </aside>
  );
}

export default BrandPanel;
