import { useEffect, useState } from 'react';
import { Save, Settings2 } from 'lucide-react';
import { updateSettings } from '../../services/adminService.js';
import { getApiErrorMessage } from '../../services/api.js';
import { AdminPageHeading, DemoNotice, ErrorNotice, useAdminWorkspace } from './adminShared.jsx';

const TIME_ZONES = ['Asia/Kolkata', 'UTC', 'America/New_York', 'Europe/London'];

function AdminSettings() {
  const { adminData, refreshData } = useAdminWorkspace();
  const [settings, setSettings] = useState(adminData.settings);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => setSettings(adminData.settings), [adminData.settings]);

  async function saveSettings(event) {
    event.preventDefault();
    setSaving(true);
    try {
      await updateSettings(settings);
      await refreshData();
      setError('');
      setNotice('Preferences saved.');
    } catch (saveError) {
      setNotice('');
      setError(getApiErrorMessage(saveError, 'Unable to save preferences.'));
    } finally {
      setSaving(false);
    }
  }

  function updateBoolean(event) {
    setSettings((current) => ({ ...current, [event.target.name]: event.target.checked }));
    setNotice('');
  }

  return (
    <section className="admin-page">
      <AdminPageHeading title="Settings" description="Choose display and notification preferences for the admin workspace." />
      <DemoNotice>Preferences are stored in MongoDB and applied across admin sessions. Email delivery is not connected to an external service.</DemoNotice>
      {notice && <p className="admin-success" role="status">{notice}</p>}
      <ErrorNotice>{error}</ErrorNotice>
      <form className="admin-panel admin-settings-form" onSubmit={saveSettings}>
        <div className="admin-panel-heading"><div><h3><Settings2 size={18} /> Workspace preferences</h3><p>These settings affect the admin workspace.</p></div></div>
        <label className="admin-preference-row"><span><strong>Email notifications</strong><small>Preference for admin notifications. No email is sent by the current deployment.</small></span><input checked={settings.emailNotifications} name="emailNotifications" onChange={updateBoolean} type="checkbox" /></label>
        <label className="admin-preference-row"><span><strong>Weekly summary</strong><small>Opt in to a weekly summary preference; scheduling is not enabled.</small></span><input checked={settings.weeklySummary} name="weeklySummary" onChange={updateBoolean} type="checkbox" /></label>
        <label className="admin-preference-row"><span><strong>Compact tables</strong><small>Use denser rows in the admin tables.</small></span><input checked={settings.compactTables} name="compactTables" onChange={updateBoolean} type="checkbox" /></label>
        <label className="admin-timezone">Time zone<select onChange={(event) => { setSettings((current) => ({ ...current, timezone: event.target.value })); setNotice(''); }} value={settings.timezone}>{TIME_ZONES.map((zone) => <option key={zone}>{zone}</option>)}</select></label>
        <div className="admin-form-actions"><button className="admin-button admin-button--primary" disabled={saving} type="submit"><Save size={16} /> {saving ? 'Saving…' : 'Save preferences'}</button></div>
      </form>
    </section>
  );
}

export default AdminSettings;
