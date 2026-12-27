import { useMemo, useState } from 'react';
import { Building2, Edit3, Plus, Search, Trash2, Users } from 'lucide-react';
import AdminModal from '../../components/admin/AdminModal.jsx';
import {
  createDepartment,
  deleteDepartment,
  updateDepartment,
} from '../../services/adminService.js';
import { getApiErrorMessage } from '../../services/api.js';
import { matchesSearchTerms } from '../../utils/helpers.js';
import {
  DEPARTMENT_DELETE_BLOCKED_MESSAGE,
  getDepartmentDependencies,
  hasDepartmentDependencies,
} from '../../utils/departmentDependencies.js';
import { AdminPageHeading, DemoNotice, EmptyState, ErrorNotice, FormActions, useAdminWorkspace } from './adminShared.jsx';

const emptyDepartment = { name: '', description: '', officerIds: [] };

function ManageDepartments() {
  const { adminData, applications = [], searchTerm, refreshData } = useAdminWorkspace();
  const [query, setQuery] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyDepartment);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const users = Array.isArray(adminData.users) ? adminData.users : [];
  const officers = users.filter((person) => person.role === 'officer' && person.status === 'active');

  function resolveDependencies(department) {
    if (department?.dependencyCounts && typeof department.dependencyCounts === 'object') {
      return {
        approvals: Number(department.dependencyCounts.approvals) || 0,
        applications: Number(department.dependencyCounts.applications) || 0,
        officers: Number(department.dependencyCounts.officers) || 0,
        workflows: Number(department.dependencyCounts.workflows) || 0,
      };
    }
    return getDepartmentDependencies(department, {
      approvals: adminData.approvals,
      applications,
      users,
      workflows: adminData.workflows,
    });
  }
  const departments = useMemo(() => (Array.isArray(adminData.departments) ? adminData.departments : []).filter((department) => (
    matchesSearchTerms([department?.name, department?.description], query, searchTerm)
  )), [adminData.departments, query, searchTerm]);

  function openEditor(department = null) {
    setEditing(department);
    setForm(department ? { name: department.name, description: department.description || '', officerIds: department.officerIds || [] } : emptyDepartment);
    setError('');
    setEditorOpen(true);
  }

  async function saveDepartment(event) {
    event.preventDefault();
    const name = form.name.trim();
    if (!name) {
      setError('Enter a department name.');
      return;
    }
    if (adminData.departments.some((department) => department.name.toLowerCase() === name.toLowerCase() && department.id !== editing?.id)) {
      setError('A department with this name already exists.');
      return;
    }
    setSaving(true);
    try {
      const payload = { name, description: form.description.trim(), officerIds: form.officerIds };
      if (editing) {
        await updateDepartment(editing.id, payload);
      } else {
        await createDepartment(payload);
      }
      await refreshData();
      setEditorOpen(false);
      setError('');
    } catch (saveError) {
      setError(getApiErrorMessage(saveError, 'Unable to save the department.'));
    } finally {
      setSaving(false);
    }
  }

  async function removeDepartment(department) {
    if (hasDepartmentDependencies(resolveDependencies(department))) {
      setError(DEPARTMENT_DELETE_BLOCKED_MESSAGE);
      return;
    }
    if (!window.confirm(`Delete the department “${department.name}”?`)) return;
    try {
      await deleteDepartment(department.id);
      await refreshData();
      setError('');
    } catch (deleteError) {
      setError(getApiErrorMessage(deleteError, 'Unable to delete the department.'));
    }
  }

  return (
    <section className="admin-page">
      <AdminPageHeading title="Manage departments" description="Maintain the department directory and assign active officers." action={<button className="admin-button admin-button--primary" onClick={() => openEditor()} type="button"><Plus size={16} /> Add department</button>} />
      <DemoNotice>Department names and officer assignments are stored in MongoDB and are used for application ownership and assignment.</DemoNotice>
      {error && !editorOpen && <ErrorNotice>{error}</ErrorNotice>}
      <section className="admin-panel">
        <div className="admin-toolbar"><label className="admin-filter-search"><Search size={16} /><input aria-label="Search departments" onChange={(event) => setQuery(event.target.value)} placeholder="Search departments" value={query} /></label><span className="admin-result-count">{departments.length} departments</span></div>
        {departments.length ? <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Department</th><th>Description</th><th>Assigned officers</th><th>Dependencies</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>
          {departments.map((department) => {
            const dependencies = resolveDependencies(department);
            const hasDependencies = hasDepartmentDependencies(dependencies);
            const officerIds = Array.isArray(department.officerIds) ? department.officerIds : [];
            const assigned = officers.filter((officer) => officerIds.includes(officer.id));
            return <tr key={department.id}>
              <td><span className="admin-department-cell"><span className="admin-square-icon"><Building2 size={18} /></span><span><strong>{department.name}</strong><small>{department.status === 'active' ? 'Active department' : 'Inactive department'}</small></span></span></td>
              <td>{department.description || '—'}</td>
              <td><span className="admin-assignee"><Users size={15} />{assigned.length ? assigned.map((person) => person.name).join(', ') : 'Unassigned'}</span></td>
              <td><span className="admin-tag-list admin-dependency-list" title={hasDependencies ? DEPARTMENT_DELETE_BLOCKED_MESSAGE : undefined}><span>Approvals: {dependencies.approvals}</span><span>Applications: {dependencies.applications}</span><span>Officers: {dependencies.officers}</span><span>Workflows: {dependencies.workflows}</span></span></td>
              <td><div className="admin-row-actions"><button aria-label={`Edit ${department.name}`} className="admin-icon-button" onClick={() => openEditor(department)} title="Edit department" type="button"><Edit3 size={16} /></button><button aria-label={`Delete ${department.name}`} className="admin-icon-button admin-icon-button--danger" disabled={hasDependencies} onClick={() => removeDepartment(department)} title={hasDependencies ? DEPARTMENT_DELETE_BLOCKED_MESSAGE : 'Delete department'} type="button"><Trash2 size={16} /></button></div></td>
            </tr>;
          })}
        </tbody></table></div> : <EmptyState title="No departments found" description="Try another search, or create a department to get started." />}
      </section>
      {editorOpen && <AdminModal onClose={() => setEditorOpen(false)} title={editing ? 'Edit department' : 'Add department'}>
        <form className="admin-form" onSubmit={saveDepartment}>
          <label>Department name<input autoComplete="organization" maxLength={120} onChange={(event) => setForm({ ...form, name: event.target.value })} required value={form.name} /></label>
          <label>Description<textarea maxLength={300} onChange={(event) => setForm({ ...form, description: event.target.value })} rows="3" value={form.description} /></label>
          <label>Assign officers<select multiple onChange={(event) => setForm({ ...form, officerIds: Array.from(event.target.selectedOptions, (option) => option.value) })} value={form.officerIds}>{officers.map((officer) => <option key={officer.id} value={officer.id}>{officer.name} · {officer.email}</option>)}</select><small>Use Ctrl/Command to select multiple officers.</small></label>
          {!officers.length && <p className="admin-form-hint">No active officers are currently listed. Add or activate an officer in Manage Users first.</p>}
          <ErrorNotice>{error}</ErrorNotice>
          <FormActions onCancel={() => setEditorOpen(false)} submitLabel={saving ? 'Saving…' : editing ? 'Save department' : 'Add department'} />
        </form>
      </AdminModal>}
    </section>
  );
}

export default ManageDepartments;
