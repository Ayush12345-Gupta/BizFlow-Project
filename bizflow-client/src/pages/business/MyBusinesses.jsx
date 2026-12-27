import { Building2, CircleCheck, Plus, Search, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import BusinessCard from '../../components/business/BusinessCard.jsx';
import BusinessForm from '../../components/forms/BusinessForm.jsx';
import Modal from '../../components/common/Modal.jsx';
import {
  createBusiness,
  deleteBusiness as deleteBusinessApi,
  updateBusiness,
} from '../../services/businessService.js';
import { listCategories } from '../../services/approvalService.js';
import { getApiErrorMessage } from '../../services/api.js';

function MyBusinesses() {
  const {
    searchTerm = '',
    onSearchChange = () => {},
    businesses,
    setBusinesses,
    applications = [],
    complianceRecords = [],
    documents = [],
  } = useOutletContext();
  const [businessCategories, setBusinessCategories] = useState([]);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [dialogMode, setDialogMode] = useState(null);
  const [selectedBusiness, setSelectedBusiness] = useState(null);
  const [feedback, setFeedback] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    listCategories()
      .then((categories) => {
        if (active) setBusinessCategories(categories);
      })
      .catch(() => {
        if (active) setBusinessCategories([]);
      });
    return () => { active = false; };
  }, []);

  const normalizedSearch = searchTerm.trim().toLowerCase();
  const linkedRecordCount = selectedBusiness
    ? applications.filter((application) => application.businessId === selectedBusiness.id).length
      + complianceRecords.filter((record) => record.businessId === selectedBusiness.id).length
      + documents.filter((document) => document.businessId === selectedBusiness.id).length
    : 0;
  const visibleBusinesses = businesses.filter((business) => {
    const matchesName = business.businessName.toLowerCase().includes(normalizedSearch);
    const matchesCategory = categoryFilter === 'all' || business.category === categoryFilter;
    return matchesName && matchesCategory;
  });

  function closeDialog() {
    if (saving) return;
    setDialogMode(null);
    setSelectedBusiness(null);
    setFormError('');
  }

  function openAddDialog() {
    setFeedback('');
    setFormError('');
    setSelectedBusiness(null);
    setDialogMode('form');
  }

  function openViewDialog(business) {
    setFeedback('');
    setFormError('');
    setSelectedBusiness(business);
    setDialogMode('view');
  }

  function openEditDialog(business) {
    setFeedback('');
    setFormError('');
    setSelectedBusiness(business);
    setDialogMode('form');
  }

  function openDeleteDialog(business) {
    setFeedback('');
    setFormError('');
    setSelectedBusiness(business);
    setDialogMode('delete');
  }

  async function saveBusiness(values) {
    setSaving(true);
    setFormError('');
    try {
      if (selectedBusiness) {
        const updated = await updateBusiness(selectedBusiness.id, values);
        setBusinesses((current) => current.map((business) => (
          business.id === selectedBusiness.id ? updated : business
        )));
        setFeedback(`${values.businessName} was updated.`);
      } else {
        const created = await createBusiness(values);
        setBusinesses((current) => [created, ...current]);
        setFeedback(`${values.businessName} was added.`);
      }
      setCategoryFilter('all');
      onSearchChange('');
      setDialogMode(null);
      setSelectedBusiness(null);
    } catch (error) {
      setFormError(getApiErrorMessage(error, 'Unable to save the business profile.'));
    } finally {
      setSaving(false);
    }
  }

  async function deleteBusiness() {
    if (!selectedBusiness) return;
    setSaving(true);
    setFormError('');
    try {
      await deleteBusinessApi(selectedBusiness.id);
      setBusinesses((current) => current.filter((business) => business.id !== selectedBusiness.id));
      setFeedback(`${selectedBusiness.businessName} was deleted.`);
      setDialogMode(null);
      setSelectedBusiness(null);
    } catch (error) {
      setFormError(getApiErrorMessage(error, 'Unable to delete the business.'));
    } finally {
      setSaving(false);
    }
  }

  const dialogTitle = dialogMode === 'view'
    ? 'Business details'
    : dialogMode === 'delete'
      ? 'Delete business?'
      : selectedBusiness
        ? 'Edit business'
        : 'Add a business';

  return (
    <section aria-labelledby="businesses-page-title" className="businesses-page">
      <div className="businesses-page-intro">
        <div>
          <span className="businesses-eyebrow">BUSINESS PORTFOLIO</span>
          <h2 id="businesses-page-title">Manage your business profiles</h2>
          <p>Keep your registrations and business details organised in one place.</p>
        </div>
        <button className="business-primary-button businesses-add-button" onClick={openAddDialog} type="button">
          <Plus aria-hidden="true" size={17} /> Add Business
        </button>
      </div>

      {feedback && (
        <p aria-live="polite" className="business-feedback" role="status">
          <CircleCheck aria-hidden="true" size={16} /> {feedback}
        </p>
      )}

      <div className="businesses-toolbar">
        <div className="businesses-results">
          <span className="businesses-results-icon"><Building2 aria-hidden="true" size={17} /></span>
          <div>
            <strong>{visibleBusinesses.length} {visibleBusinesses.length === 1 ? 'business' : 'businesses'}</strong>
            <span>{normalizedSearch || categoryFilter !== 'all' ? 'Matching your filters' : 'In your portfolio'}</span>
          </div>
        </div>
        <div className="businesses-filter-tools">
          <label className="business-category-filter">
            <SlidersHorizontal aria-hidden="true" size={15} />
            <span className="visually-hidden">Filter by category</span>
            <select aria-label="Filter by category" onChange={(event) => setCategoryFilter(event.target.value)} value={categoryFilter}>
              <option value="all">All categories</option>
              {businessCategories.map((category) => <option key={category} value={category}>{category}</option>)}
            </select>
          </label>
          {(normalizedSearch || categoryFilter !== 'all') && (
            <button
              className="business-clear-filters"
              onClick={() => {
                setCategoryFilter('all');
                onSearchChange('');
              }}
              type="button"
            >
              <X aria-hidden="true" size={14} /> Clear filters
            </button>
          )}
        </div>
      </div>

      {businesses.length === 0 ? (
        <div className="businesses-empty-state">
          <span aria-hidden="true"><Building2 size={26} /></span>
          <h3>No businesses added yet</h3>
          <p>Add your first business profile to organise registrations and approvals.</p>
          <button className="business-primary-button" onClick={openAddDialog} type="button">
            <Plus aria-hidden="true" size={16} /> Add your first business
          </button>
        </div>
      ) : visibleBusinesses.length === 0 ? (
        <div className="businesses-empty-state businesses-empty-state--filtered">
          <span aria-hidden="true"><Search size={24} /></span>
          <h3>No matching businesses</h3>
          <p>Try a different business name or category.</p>
          <button
            className="business-clear-filters"
            onClick={() => {
              setCategoryFilter('all');
              onSearchChange('');
            }}
            type="button"
          >
            Clear filters
          </button>
        </div>
      ) : (
        <div className="businesses-card-grid">
          {visibleBusinesses.map((business) => (
            <BusinessCard
              business={business}
              key={business.id}
              onDelete={openDeleteDialog}
              onEdit={openEditDialog}
              onView={openViewDialog}
            />
          ))}
        </div>
      )}

      <Modal className="business-modal" isOpen={Boolean(dialogMode)} onClose={closeDialog} title={dialogTitle}>
        {dialogMode === 'form' && (
          <>
            {formError && <p className="field-error" role="alert">{formError}</p>}
            <BusinessForm
              business={selectedBusiness}
              categories={businessCategories}
              onCancel={closeDialog}
              onSubmit={saveBusiness}
            />
          </>
        )}
        {dialogMode === 'view' && selectedBusiness && (
          <div className="business-details-modal">
            <div className="business-details-heading">
              <span aria-hidden="true" className="business-card-mark"><Building2 size={19} /></span>
              <div><h3>{selectedBusiness.businessName}</h3><span>{selectedBusiness.category}</span></div>
            </div>
            <dl className="business-details-grid">
              <div><dt>Business Type</dt><dd>{selectedBusiness.businessType}</dd></div>
              <div><dt>Registration Number</dt><dd>{selectedBusiness.registrationNumber}</dd></div>
              <div><dt>State</dt><dd>{selectedBusiness.state}</dd></div>
              <div><dt>District</dt><dd>{selectedBusiness.district}</dd></div>
              <div><dt>City</dt><dd>{selectedBusiness.city}</dd></div>
              <div><dt>Pincode</dt><dd>{selectedBusiness.pincode}</dd></div>
              <div className="business-details-field--wide"><dt>Full Address</dt><dd>{selectedBusiness.fullAddress}</dd></div>
              <div className="business-details-field--wide"><dt>Description</dt><dd>{selectedBusiness.description || 'No description added.'}</dd></div>
            </dl>
            <div className="business-form-footer business-details-footer">
              <span>Business profile</span>
              <div>
                <button className="business-secondary-button" onClick={closeDialog} type="button">Close</button>
                <button className="business-primary-button" onClick={() => openEditDialog(selectedBusiness)} type="button">Edit Business</button>
              </div>
            </div>
          </div>
        )}
        {dialogMode === 'delete' && selectedBusiness && (
          <div className="business-delete-dialog">
            <span aria-hidden="true" className="business-delete-icon"><Building2 size={21} /></span>
            <p>Are you sure you want to delete <strong>{selectedBusiness.businessName}</strong>? This removes the business profile from your account.</p>
            {linkedRecordCount > 0 && <p className="business-delete-warning" role="alert">This business is linked to {linkedRecordCount} application, compliance or document record{linkedRecordCount === 1 ? '' : 's'} and cannot be deleted.</p>}
            {formError && <p className="field-error" role="alert">{formError}</p>}
            <div className="business-delete-actions">
              <button className="business-secondary-button" onClick={closeDialog} disabled={saving} type="button">Cancel</button>
              <button className="business-danger-button" disabled={linkedRecordCount > 0 || saving} onClick={deleteBusiness} type="button">{saving ? 'Deleting…' : 'Delete Business'}</button>
            </div>
          </div>
        )}
      </Modal>
    </section>
  );
}

export default MyBusinesses;
