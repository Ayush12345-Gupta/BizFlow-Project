import { useMemo, useState } from 'react';
import { Edit3, Plus, Search, UserRound, UserRoundX } from 'lucide-react';
import AdminModal from '../../components/admin/AdminModal.jsx';
import {
  ADMIN_ROLES,
  createUser,
  formatAdminDate,
  updateUser,
  updateUserStatus,
} from '../../services/adminService.js';
import { getApiErrorMessage } from '../../services/api.js';
import { matchesSearchTerms } from '../../utils/helpers.js';
import { AdminPageHeading, DemoNotice, EmptyState, ErrorNotice, FormActions, useAdminWorkspace } from './adminShared.jsx';

const blankUser = { name: '', email: '', role: 'business', status: 'active', password: '', departmentId: '' };

function ManageUsers() {
  const { adminData, searchTerm, currentUser, refreshData } = useAdminWorkspace();
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(blankUser);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const filteredUsers = useMemo(() => adminData.users.filter((person) => (
    matchesSearchTerms([person.name, person.email, person.role, person.department], query, searchTerm)
    && (roleFilter === 'all' || person.role === roleFilter)
    && (statusFilter === 'all' || person.status === statusFilter)
  )), [adminData.users, query, searchTerm, roleFilter, statusFilter]);
  const roleOptions = ADMIN_ROLES.filter(({ value }) => value !== 'admin');
  const isEditingOtherAdmin = Boolean(editing && editing.role === 'admin' && editing.id !== currentUser?.id);

  function openEditor(person = null) {
    setEditing(person);
    setForm(person
      ? { name: person.name, email: person.email, role: person.role, status: person.status, password: '', departmentId: person.departmentId || '' }
      : blankUser);
    setError('');
    setNotice('');
    setEditorOpen(true);
  }

  async function saveUser(event) {
    event.preventDefault();
    const name = form.name.trim();
    const email = form.email.trim().toLowerCase();
    if (!name || (!isEditingOtherAdmin && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
      setError('Enter a name and a valid email address.');
      return;
    }
    if (form.role === 'officer' && !form.departmentId) {
      setError('Select a department for the officer account.');
      return;
    }
    if (!editing && !form.password) {
      setError('Enter a temporary password.');
      return;
    }
    if (editing && editing.role === 'admin' && form.password.trim()) {
      setError("You cannot change another administrator's password.");
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        const payload = { name };
        if (!isEditingOtherAdmin) payload.email = email;
        if (editing.role !== 'admin' && editing.id !== currentUser?.id) payload.role = form.role;
        if (form.role === 'officer') payload.department = form.departmentId || null;
        if (editing.role !== 'admin' && editing.id !== currentUser?.id) payload.status = form.status;
        if (form.password.trim()) payload.password = form.password;
        await updateUser(editing.userId || editing.id, payload);
      } else {
        await createUser({
          name,
          email,
          password: form.password,
          role: form.role,
          department: form.role === 'officer' ? form.departmentId : undefined,
        });
      }
      await refreshData();
      setEditorOpen(false);
      setError('');
      setNotice(editing
        ? (form.password.trim() ? 'User account and password updated.' : 'User account updated.')
        : 'User account created. The new user can sign in with the temporary password.');
    } catch (saveError) {
      setError(getApiErrorMessage(saveError, 'Unable to save the user account.'));
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(person) {
    if (person.id === currentUser?.id || person.role === 'admin') return;
    const nextStatus = person.status === 'active' ? 'inactive' : 'active';
    const label = nextStatus === 'active' ? 'activate' : 'deactivate';
    if (!window.confirm(`Are you sure you want to ${label} ${person.name}?`)) return;
    try {
      await updateUserStatus(person.userId || person.id, nextStatus);
      await refreshData();
      setNotice(`${person.name} is now ${nextStatus}.`);
    } catch (statusError) {
      setNotice('');
      setError(getApiErrorMessage(statusError, 'Unable to update the account status.'));
    }
  }

  return (
    <section className="admin-page">
      <AdminPageHeading title="Manage users" description="Search platform accounts, create officer accounts, and manage access." action={<button className="admin-button admin-button--primary" onClick={() => openEditor()} type="button"><Plus size={16} /> Add user</button>} />
      <DemoNotice>All accounts shown here are stored in MongoDB. Public self-registration creates Business Owner accounts only; administrators can create Officer and Business Owner accounts here.</DemoNotice>
      {notice && <p className="admin-success" role="status">{notice}</p>}
      <ErrorNotice>{error && !editorOpen ? error : ''}</ErrorNotice>
      <section className="admin-panel">
        <div className="admin-toolbar">
          <label className="admin-filter-search"><Search size={16} /><input aria-label="Search users" onChange={(event) => setQuery(event.target.value)} placeholder="Search name, email or role" value={query} /></label>
          <label className="admin-select-filter"><span>Role</span><select onChange={(event) => setRoleFilter(event.target.value)} value={roleFilter}><option value="all">All roles</option>{ADMIN_ROLES.map(({ label, value }) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label className="admin-select-filter"><span>Status</span><select onChange={(event) => setStatusFilter(event.target.value)} value={statusFilter}><option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
        </div>
        {filteredUsers.length ? <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>User</th><th>Role</th><th>Department</th><th>Status</th><th>Created</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>
          {filteredUsers.map((person) => <tr key={person.id}>
            <td><span className="admin-person-cell"><span className="admin-avatar admin-avatar--small">{person.name.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase()}</span><span><strong>{person.name}</strong><small>{person.email}</small></span></span></td>
            <td><span className={`admin-role-pill admin-role-pill--${person.role}`}>{ADMIN_ROLES.find((role) => role.value === person.role)?.label || person.role}</span></td>
            <td>{person.department || '—'}</td>
            <td><span className={`admin-status admin-status--${person.status}`}>{person.status === 'active' ? 'Active' : 'Inactive'}</span></td>
            <td>{person.createdAt ? formatAdminDate(person.createdAt, adminData.settings.timezone, false) : '—'}</td>
            <td><div className="admin-row-actions"><button aria-label={`Edit ${person.name}`} className="admin-icon-button" onClick={() => openEditor(person)} title="Edit user" type="button"><Edit3 size={16} /></button><button aria-label={`${person.status === 'active' ? 'Deactivate' : 'Activate'} ${person.name}`} className="admin-icon-button" disabled={person.id === currentUser?.id || person.role === 'admin'} onClick={() => toggleStatus(person)} title={person.id === currentUser?.id ? 'You cannot deactivate your own account' : person.role === 'admin' ? 'Administrator accounts cannot be deactivated' : 'Change account status'} type="button">{person.status === 'active' ? <UserRoundX size={16} /> : <UserRound size={16} />}</button></div></td>
          </tr>)}
        </tbody></table></div> : <EmptyState title="No users match these filters" description="Try another search or clear a role or status filter." />}
      </section>
      {editorOpen && <AdminModal onClose={() => setEditorOpen(false)} title={editing ? 'Edit user' : 'Add user'}>
        <form className="admin-form" onSubmit={saveUser}>
          <label>Full name<input autoComplete="name" maxLength={100} onChange={(event) => setForm({ ...form, name: event.target.value })} required value={form.name} /></label>
          <label>Email address<input autoComplete="email" disabled={isEditingOtherAdmin} maxLength={254} onChange={(event) => setForm({ ...form, email: event.target.value })} required type="email" value={form.email} />{isEditingOtherAdmin && <small>Another administrator&apos;s email cannot be changed from this page.</small>}</label>
          <label>Role<select disabled={editing?.role === 'admin' || editing?.id === currentUser?.id} onChange={(event) => setForm({ ...form, role: event.target.value, departmentId: event.target.value === 'officer' ? form.departmentId : '' })} value={form.role}>{form.role === 'admin' && <option value="admin">Administrator</option>}{roleOptions.map(({ label, value }) => <option key={value} value={value}>{label}</option>)}</select></label>
          {form.role === 'officer' && <label>Department<select onChange={(event) => setForm({ ...form, departmentId: event.target.value })} required value={form.departmentId}><option value="">Select a department</option>{adminData.departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label>}
          {!editing && <label>Temporary password<input autoComplete="new-password" onChange={(event) => setForm({ ...form, password: event.target.value })} required type="password" value={form.password} /><small>Share it securely; the user can change it after signing in.</small></label>}
          {editing && editing.role !== 'admin' && <label>Reset password (optional)<input autoComplete="new-password" onChange={(event) => setForm({ ...form, password: event.target.value })} placeholder="Leave blank to keep the current password" type="password" value={form.password} /><small>Entering a new password signs this user out of existing sessions.</small></label>}
          {editing && <label>Status<select disabled={editing.id === currentUser?.id || editing.role === 'admin'} onChange={(event) => setForm({ ...form, status: event.target.value })} value={form.status}><option value="active">Active</option><option value="inactive">Inactive</option></select>{editing.role === 'admin' && <small>Administrator accounts cannot be deactivated.</small>}{editing.role === 'officer' && form.status === 'active' && !form.departmentId && <small>Select a department before activating this officer.</small>}</label>}
          <p className="admin-form-hint">Public self-registration creates Business Owner accounts only. Administrators can create Officer and Business Owner accounts here; Administrator accounts cannot be created from this page.</p>
          <ErrorNotice>{error}</ErrorNotice>
          <FormActions onCancel={() => setEditorOpen(false)} submitLabel={saving ? 'Saving…' : editing ? 'Save user' : 'Create account'} />
        </form>
      </AdminModal>}
    </section>
  );
}

export default ManageUsers;
