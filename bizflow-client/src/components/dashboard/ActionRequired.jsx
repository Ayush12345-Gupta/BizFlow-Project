import { ArrowUpRight, FileWarning, MessageSquareText } from 'lucide-react';
import { Link } from 'react-router-dom';

function ActionRequired({ actions }) {
  return (
    <section aria-labelledby="action-required-title" className="dashboard-card action-required-card">
      <div className="dashboard-card-heading">
        <div className="action-heading">
          <span className="action-heading-icon"><FileWarning aria-hidden="true" size={17} /></span>
          <div>
            <h2 id="action-required-title">Action Required</h2>
            <p>Items waiting on you.</p>
          </div>
        </div>
        <span aria-label={`${actions.length} items need attention`} className="action-count">{actions.length}</span>
      </div>

      {actions.length === 0 ? (
        <p className="action-empty">No actions need your attention right now.</p>
      ) : (
        <div className="action-list">
          {actions.map((action) => {
            const ActionIcon = action.icon === 'message' ? MessageSquareText : FileWarning;

            return (
              <article className="action-item" key={action.id}>
                <span aria-hidden="true" className="action-item-icon"><ActionIcon size={16} /></span>
                <div className="action-item-copy">
                  <span className="action-business">{action.businessName} · {action.id}</span>
                  <strong>{action.title}</strong>
                  <p>{action.detail}</p>
                  <span className="action-due">{action.dueLabel}</span>
                </div>
                <Link
                  aria-label={`Review required action for ${action.businessName}`}
                  className="action-open"
                  to={`/business/applications/${action.id}`}
                >
                  <ArrowUpRight aria-hidden="true" size={16} />
                </Link>
              </article>
            );
          })}
        </div>
      )}
      <Link className="dashboard-text-link action-all-link" to="/business/applications">
        Review all items <ArrowUpRight aria-hidden="true" size={15} />
      </Link>
    </section>
  );
}

export default ActionRequired;
