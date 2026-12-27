import { useMemo, useState } from 'react';
import { Edit3, Plus, Search, Trash2 } from 'lucide-react';
import AdminModal from '../../components/admin/AdminModal.jsx';
import { APPROVAL_DISCOVERY_STATUSES } from '../../data/approvalDiscoveryDemoData.js';
import {
  addCategory as addCategoryRequest,
  createApproval,
  deleteApproval as deleteApprovalRequest,
  deleteCategory as deleteCategoryRequest,
  updateApproval,
} from '../../services/adminService.js';
import { getApiErrorMessage } from '../../services/api.js';
import { matchesSearchTerms } from '../../utils/helpers.js';
import { AdminPageHeading, DemoNotice, EmptyState, ErrorNotice, FormActions, useAdminWorkspace } from './adminShared.jsx';

const emptyApproval = { name: '', department: '', categories: [], status: 'potential', shortDescription: '', description: '', eligibility: '', requiredDocuments: '', estimatedProcessingDays: 0, renewalInformation: '' };
const ADMIN_APPROVAL_STATUSES = [
  ...APPROVAL_DISCOVERY_STATUSES,
  { value: 'inactive', label: 'Inactive' },
];

function ManageApprovals() {
  const { adminData, businesses, searchTerm, refreshData } = useAdminWorkspace();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [editorOpen, setEditorOpen] = useState(false);
  const [categoryEditorOpen, setCategoryEditorOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyApproval);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [categoryError, setCategoryError] = useState('');
  const [saving, setSaving] = useState(false);
  const approvals = useMemo(() => adminData.approvals.filter((approval) => (
    matchesSearchTerms([approval.name, approval.department, ...(approval.categories || [])], query, searchTerm)
    && (statusFilter === 'all' || approval.status === statusFilter)
  )), [adminData.approvals, query, searchTerm, statusFilter]);
  const departments = adminData.departments.map((department) => department.name);
  const categories = adminData.categories || [];

  function openEditor(approval = null) {
    setEditing(approval);
    setForm(approval
      ? {
        ...emptyApproval,
        ...approval,
        categories: [...(approval.categories || [])],
        requiredDocuments: (approval.requiredDocuments || []).join('\n'),
        estimatedProcessingDays: approval.estimatedProcessingDays || 0,
        renewalInformation: approval.renewalInformation || '',
      }
      : emptyApproval);
    setError('');
    setEditorOpen(true);
  }

  async function saveApproval(event) {
    event.preventDefault();
    const name = form.name.trim();
    const requiredDocuments = form.requiredDocuments.split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
    if (!name || !form.department || form.categories.length === 0 || requiredDocuments.length === 0) {
      setError('Enter an approval name, department, at least one category, and one required document.');
      return;
    }
    if (adminData.approvals.some((item) => item.name.toLowerCase() === name.toLowerCase() && item.id !== editing?.id)) {
      setError('An approval with this name already exists.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name,
        department: form.department,
        categories: form.categories,
        status: form.status,
        shortDescription: (form.shortDescription || '').trim(),
        description: (form.description || '').trim(),
        eligibility: (form.eligibility || '').trim(),
        estimatedProcessingDays: Math.max(0, Number(form.estimatedProcessingDays) || 0),
        renewalInformation: (form.renewalInformation || '').trim(),
        requiredDocuments,
      };
      if (editing) {
        await updateApproval(editing.id, payload);
      } else {
        await createApproval(payload);
      }
      await refreshData();
      setEditorOpen(false);
      setError('');
      setNotice(editing ? 'Approval catalogue entry updated.' : 'Approval catalogue entry created.');
    } catch (saveError) {
      setError(getApiErrorMessage(saveError, 'Unable to save the approval entry.'));
    } finally {
      setSaving(false);
    }
  }

  async function removeApproval(approval) {
    const prompt = `Delete “${approval.name}” from the catalogue? Approvals linked to applications will be deactivated instead of deleted.`;
    if (!window.confirm(prompt)) return;
    try {
      const result = await deleteApprovalRequest(approval.id);
      await refreshData();
      setError('');
      const deactivated = Boolean(result?.deactivated);
      setNotice(deactivated
        ? `“${approval.name}” was deactivated because linked applications exist.`
        : `“${approval.name}” removed from the catalogue.`);
    } catch (deleteError) {
      setError(getApiErrorMessage(deleteError, 'Unable to delete the approval entry.'));
    }
  }

  function toggleCategory(category) {
    setForm((current) => ({
      ...current,
      categories: current.categories.includes(category)
        ? current.categories.filter((item) => item !== category)
        : [...current.categories, category],
    }));
  }

  async function createCategory(event) {
    event.preventDefault();
    const category = newCategory.trim();
    if (!category) {
      setCategoryError('Enter a category name.');
      return;
    }
    if (categories.some((item) => item.toLowerCase() === category.toLowerCase())) {
      setCategoryError('That category already exists.');
      return;
    }
    try {
      await addCategoryRequest(category);
      await refreshData();
      setNewCategory('');
      setCategoryError('');
    } catch (addError) {
      setCategoryError(getApiErrorMessage(addError, 'Unable to add the category.'));
    }
  }

  async function removeCategory(category) {
    const isInUse = businesses.some((business) => business.category === category)
      || adminData.approvals.some((approval) => approval.categories.includes(category))
      || adminData.workflows.some((workflow) => workflow.category === category);
    if (isInUse) {
      setCategoryError(`“${category}” is in use by a business, approval or workflow. Reassign those records before deleting it.`);
      return;
    }
    if (!window.confirm(`Delete the business category “${category}”?`)) return;
    try {
      await deleteCategoryRequest(category);
      await refreshData();
      setCategoryError('');
    } catch (deleteError) {
      setCategoryError(getApiErrorMessage(deleteError, 'Unable to delete the category.'));
    }
  }

  return (
    <section className="admin-page">
      <AdminPageHeading title="Approval catalogue" description="Manage approval entries, categories, departments and required documents." action={<div className="admin-actions-inline"><button className="admin-button admin-button--secondary" onClick={() => { setCategoryError(''); setCategoryEditorOpen(true); }} type="button">Manage categories</button><button className="admin-button admin-button--primary" onClick={() => openEditor()} type="button"><Plus size={16} /> Add approval</button></div>} />
      <DemoNotice>Approval catalogue entries are stored in MongoDB. Entries created by the seed script are labelled DEMO DATA; verify all requirements with the relevant authority before relying on them.</DemoNotice>
      {notice && <p className="admin-success" role="status">{notice}</p>}
      {error && !editorOpen && <ErrorNotice>{error}</ErrorNotice>}
      <section className="admin-panel">
        <div className="admin-toolbar"><label className="admin-filter-search"><Search size={16} /><input aria-label="Search approval catalogue" onChange={(event) => setQuery(event.target.value)} placeholder="Search approvals, departments or categories" value={query} /></label><label className="admin-select-filter"><span>Status</span><select onChange={(event) => setStatusFilter(event.target.value)} value={statusFilter}><option value="all">All statuses</option>{ADMIN_APPROVAL_STATUSES.map((status) => <option key={status.value} value={status.value}>{status.label}</option>)}</select></label><span className="admin-result-count">{approvals.length} entries</span></div>
        {approvals.length ? <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Approval type</th><th>Categories</th><th>Department</th><th>Required documents</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>
          {approvals.map((approval) => <tr key={approval.id}>
            <td><strong>{approval.name}</strong><small>{approval.shortDescription}{approval.isDemoData ? ' · DEMO DATA' : ''}</small></td>
            <td><div className="admin-tag-list">{(approval.categories || []).map((category) => <span key={category}>{category}</span>)}</div></td>
            <td>{approval.department}</td><td>{approval.requiredDocuments?.length || 0} documents</td><td><span className={`admin-status admin-status--${approval.status}`}>{ADMIN_APPROVAL_STATUSES.find((item) => item.value === approval.status)?.label || 'Catalogue entry'}</span></td>
            <td><div className="admin-row-actions"><button aria-label={`Edit ${approval.name}`} className="admin-icon-button" onClick={() => openEditor(approval)} title="Edit approval" type="button"><Edit3 size={16} /></button><button aria-label={`Delete ${approval.name}`} className="admin-icon-button admin-icon-button--danger" onClick={() => removeApproval(approval)} title="Delete approval" type="button"><Trash2 size={16} /></button></div></td>
          </tr>)}
        </tbody></table></div> : <EmptyState title="No approval entries found" description="Try clearing your search or status filter, or add a catalogue entry." />}
      </section>
      {editorOpen && <AdminModal onClose={() => setEditorOpen(false)} title={editing ? 'Edit approval entry' : 'Add approval entry'} wide>
        <form className="admin-form" onSubmit={saveApproval}>
          <label>Approval type/name<input maxLength={120} onChange={(event) => setForm({ ...form, name: event.target.value })} required value={form.name} /></label>
          <label>Department<select onChange={(event) => setForm({ ...form, department: event.target.value })} required value={form.department}><option value="">Select a department</option>{departments.map((department) => <option key={department} value={department}>{department}</option>)}</select></label>
          <fieldset className="admin-checkbox-group"><legend>Business categories</legend>{categories.map((category) => <label key={category}><input checked={form.categories.includes(category)} onChange={() => toggleCategory(category)} type="checkbox" />{category}</label>)}</fieldset>
          <label>Catalogue status<select onChange={(event) => setForm({ ...form, status: event.target.value })} value={form.status}>{ADMIN_APPROVAL_STATUSES.map(({ label, value }) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label>Short description<input maxLength={240} onChange={(event) => setForm({ ...form, shortDescription: event.target.value })} value={form.shortDescription} /></label>
          <label>Description<textarea maxLength={1200} onChange={(event) => setForm({ ...form, description: event.target.value })} rows="3" value={form.description} /></label>
          <label>Eligibility note<textarea maxLength={1000} onChange={(event) => setForm({ ...form, eligibility: event.target.value })} rows="3" value={form.eligibility} /></label>
          <label>Estimated processing days<input min="0" onChange={(event) => setForm({ ...form, estimatedProcessingDays: event.target.value })} type="number" value={form.estimatedProcessingDays} /><small>Shown to business owners as a demo estimate, not an official service-level commitment.</small></label>
          <label>Renewal information<textarea maxLength={500} onChange={(event) => setForm({ ...form, renewalInformation: event.target.value })} placeholder="Optional renewal guidance for this approval" rows="2" value={form.renewalInformation} /></label>
          <label>Required documents<textarea onChange={(event) => setForm({ ...form, requiredDocuments: event.target.value })} placeholder={'One document per line'} required rows="4" value={form.requiredDocuments} /><small>These documents become required upload slots for new applications.</small></label>
          <ErrorNotice>{error}</ErrorNotice>
          <FormActions onCancel={() => setEditorOpen(false)} submitLabel={saving ? 'Saving…' : editing ? 'Save entry' : 'Add entry'} />
        </form>
      </AdminModal>}
      {categoryEditorOpen && <AdminModal onClose={() => setCategoryEditorOpen(false)} title="Manage business categories">
        <form className="admin-form" onSubmit={createCategory}>
          <label>New category<input maxLength={80} onChange={(event) => setNewCategory(event.target.value)} placeholder="e.g. Professional Services" value={newCategory} /></label>
          <button className="admin-button admin-button--primary" type="submit"><Plus size={15} /> Add category</button>
          <ErrorNotice>{categoryError}</ErrorNotice>
          <ul className="admin-category-list">{categories.map((category) => <li key={category}><span>{category}</span><button aria-label={`Delete category ${category}`} className="admin-icon-button admin-icon-button--danger" onClick={() => removeCategory(category)} title="Delete category" type="button"><Trash2 size={15} /></button></li>)}</ul>
          <p className="admin-form-hint">Categories in use by businesses, approvals, or workflows cannot be removed. New categories appear in business profile and approval forms.</p>
          <div className="admin-form-actions"><button className="admin-button admin-button--secondary" onClick={() => setCategoryEditorOpen(false)} type="button">Done</button></div>
        </form>
      </AdminModal>}
    </section>
  );
}

export default ManageApprovals;
