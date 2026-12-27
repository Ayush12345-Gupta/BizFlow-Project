import { Building2, MapPin, Pencil, Trash2 } from 'lucide-react';

function BusinessCard({ business, onView, onEdit, onDelete }) {
  return (
    <article className="business-profile-card">
      <div className="business-profile-card-top">
        <span aria-hidden="true" className="business-card-mark"><Building2 size={20} /></span>
        <span className="business-category-chip">{business.category}</span>
      </div>
      <h2>{business.businessName}</h2>
      <p className="business-card-description">
        {business.description || 'No business description has been added.'}
      </p>

      <div className="business-card-location">
        <MapPin aria-hidden="true" size={14} />
        <span>{business.city}, {business.district}, {business.state}</span>
      </div>

      <div className="business-card-meta">
        <span>Business type</span>
        <strong>{business.businessType}</strong>
      </div>
      <div className="business-card-meta">
        <span>Registration number</span>
        <strong>{business.registrationNumber}</strong>
      </div>

      <div className="business-card-actions">
        <button className="business-card-view" onClick={() => onView(business)} type="button">View details</button>
        <button
          aria-label={`Edit ${business.businessName}`}
          className="business-card-icon-action"
          onClick={() => onEdit(business)}
          title="Edit business"
          type="button"
        >
          <Pencil aria-hidden="true" size={15} />
        </button>
        <button
          aria-label={`Delete ${business.businessName}`}
          className="business-card-icon-action business-card-icon-action--delete"
          onClick={() => onDelete(business)}
          title="Delete business"
          type="button"
        >
          <Trash2 aria-hidden="true" size={15} />
        </button>
      </div>
    </article>
  );
}

export default BusinessCard;
