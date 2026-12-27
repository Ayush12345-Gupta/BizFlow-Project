import { useMemo, useState } from 'react';
import { Bell, Edit3, Plus, Search, Trash2 } from 'lucide-react';
import AdminModal from '../../components/admin/AdminModal.jsx';
import {
  createAnnouncement,
  deleteAnnouncement,
  formatAdminDate,
  updateAnnouncement,
} from '../../services/adminService.js';
import { getApiErrorMessage } from '../../services/api.js';
import { matchesSearchTerms } from '../../utils/helpers.js';
import { AdminPageHeading, DemoNotice, EmptyState, ErrorNotice, FormActions, useAdminWorkspace } from './adminShared.jsx';

const emptyNotification = { title: '', message: '', audience: 'Everyone', active: true };

function Notifications() {
  const { adminData, searchTerm, refreshData } = useAdminWorkspace();
  const [query, setQuery] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyNotification);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const notifications = useMemo(() => adminData.notifications.filter((notice) => (
    matchesSearchTerms([notice.title, notice.message, notice.audience], query, searchTerm)
  )), [adminData.notifications, query, searchTerm]);

  function openEditor(notice = null) {
    setEditing(notice);
    setForm(notice ? { title: notice.title, message: notice.message, audience: notice.audience, active: notice.active } : emptyNotification);
    setError('');
    setEditorOpen(true);
  }

  async function saveNotification(event) {
    event.preventDefault();
    const title = form.title.trim();
    const message = form.message.trim();
    if (!title || !message) {
      setError('Enter both a notification title and message.');
      return;
    }
    setSaving(true);
    try {
      const payload = { title, message, audience: form.audience, active: form.active };
      if (editing) {
        await updateAnnouncement(editing.id, payload);
      } else {
        await createAnnouncement(payload);
      }
      await refreshData();
      setEditorOpen(false);
      setError('');
    } catch (saveError) {
      setError(getApiErrorMessage(saveError, 'Unable to save the announcement.'));
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(notice) {
    try {
      await updateAnnouncement(notice.id, { active: !notice.active });
      await refreshData();
    } catch (toggleError) {
      setError(getApiErrorMessage(toggleError, 'Unable to update the announcement.'));
    }
  }

  async function removeNotification(notice) {
    if (!window.confirm(`Delete the announcement “${notice.title}”?`)) return;
    try {
      await deleteAnnouncement(notice.id);
      await refreshData();
      setError('');
    } catch (deleteError) {
      setError(getApiErrorMessage(deleteError, 'Unable to delete the announcement.'));
    }
  }

  return (
    <section className="admin-page">
      <AdminPageHeading title="Notifications" description="Publish, pause, and remove platform announcements." action={<button className="admin-button admin-button--primary" onClick={() => openEditor()} type="button"><Plus size={16} /> Create announcement</button>} />
      <DemoNotice>Announcements are stored in MongoDB and delivered to the selected audience inside BizFlow. No external notification service is connected.</DemoNotice>
      {error && !editorOpen && <ErrorNotice>{error}</ErrorNotice>}
      <section className="admin-panel">
        <div className="admin-toolbar"><label className="admin-filter-search"><Search size={16} /><input aria-label="Search announcements" onChange={(event) => setQuery(event.target.value)} placeholder="Search notifications" value={query} /></label><span className="admin-result-count">{notifications.length} notifications</span></div>
        {notifications.length ? <div className="admin-notification-list">{notifications.map((notice) => <article className="admin-notification-card" key={notice.id}>
          <span className="admin-square-icon"><Bell size={18} /></span><div className="admin-notification-copy"><div><h3>{notice.title}</h3><span className={`admin-status admin-status--${notice.active ? 'active' : 'inactive'}`}>{notice.active ? 'Active' : 'Paused'}</span></div><p>{notice.message}</p><small>{notice.audience} · {formatAdminDate(notice.createdAt, adminData.settings.timezone, false)}</small></div>
          <div className="admin-row-actions"><button aria-label={`Edit ${notice.title}`} className="admin-icon-button" onClick={() => openEditor(notice)} title="Edit announcement" type="button"><Edit3 size={16} /></button><button className="admin-button admin-button--secondary admin-button--small" onClick={() => toggleActive(notice)} type="button">{notice.active ? 'Pause' : 'Publish'}</button><button aria-label={`Delete ${notice.title}`} className="admin-icon-button admin-icon-button--danger" onClick={() => removeNotification(notice)} title="Delete announcement" type="button"><Trash2 size={16} /></button></div>
        </article>)}</div> : <EmptyState title="No notifications found" description="Create an announcement to publish it in the platform notification center." />}
      </section>
      {editorOpen && <AdminModal onClose={() => setEditorOpen(false)} title={editing ? 'Edit announcement' : 'Create announcement'}>
        <form className="admin-form" onSubmit={saveNotification}>
          <label>Title<input maxLength={120} onChange={(event) => setForm({ ...form, title: event.target.value })} required value={form.title} /></label>
          <label>Message<textarea maxLength={1200} onChange={(event) => setForm({ ...form, message: event.target.value })} required rows="5" value={form.message} /></label>
          <label>Audience<select onChange={(event) => setForm({ ...form, audience: event.target.value })} value={form.audience}><option>Everyone</option><option>Business Owners</option><option>Officers</option><option>Administrators</option></select></label>
          <label className="admin-inline-checkbox"><input checked={form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })} type="checkbox" /> Publish immediately</label>
          <ErrorNotice>{error}</ErrorNotice>
          <FormActions onCancel={() => setEditorOpen(false)} submitLabel={saving ? 'Saving…' : editing ? 'Save announcement' : 'Create announcement'} />
        </form>
      </AdminModal>}
    </section>
  );
}

export default Notifications;
