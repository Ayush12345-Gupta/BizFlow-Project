import { KeyRound, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../../hooks/useAuth.js';
import { changePassword } from '../../services/authService.js';
import { getApiErrorMessage } from '../../services/api.js';

function OfficerSettings() {
  const { user } = useAuth();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);

  function updateField(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    setError('');
    setNotice('');
  }

  async function savePassword(event) {
    event.preventDefault();
    if (!form.currentPassword) {
      setError('Enter your current password.');
      return;
    }
    if (!form.newPassword) {
      setError('Enter a new password.');
      return;
    }
    if (form.newPassword !== form.confirmPassword) {
      setError('New passwords do not match.');
      return;
    }
    setSaving(true);
    setNotice('');
    try {
      await changePassword({
        currentPassword: form.currentPassword,
        newPassword: form.newPassword,
      });
      setForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setNotice('Password changed successfully.');
    } catch (changeError) {
      setError(getApiErrorMessage(changeError, 'Unable to change your password.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="officer-settings-title" className="officer-page">
      <header className="officer-page-heading">
        <div>
          <span className="officer-eyebrow">ACCOUNT SETTINGS</span>
          <h2 id="officer-settings-title">Settings</h2>
          <p>Manage your officer account security.</p>
        </div>
        <span className="officer-demo-pill">OFFICER ACCOUNT</span>
      </header>
      <div className="officer-demo-banner officer-demo-banner--compact" role="note">
        <ShieldCheck aria-hidden="true" size={17} />
        <p>Password changes take effect immediately across previously issued sessions.</p>
      </div>
      {notice && <p aria-live="polite" className="officer-success-notice" role="status">{notice}</p>}

      <section className="officer-panel officer-profile-card">
        <div className="officer-panel-heading">
          <div>
            <h3><KeyRound aria-hidden="true" size={18} /> Change password</h3>
            <p>Signed in as {user?.email}</p>
          </div>
        </div>
        <form className="officer-profile-form" onSubmit={savePassword}>
          <div className="officer-profile-fields">
            <label>Current password<input autoComplete="current-password" id="officer-current-password" name="currentPassword" onChange={updateField} required type="password" value={form.currentPassword} /></label>
            <label>New password<input autoComplete="new-password" id="officer-new-password" name="newPassword" onChange={updateField} required type="password" value={form.newPassword} /></label>
            <label>Confirm new password<input autoComplete="new-password" id="officer-confirm-password" name="confirmPassword" onChange={updateField} required type="password" value={form.confirmPassword} /></label>
          </div>
          {error && <p className="officer-field-error" role="alert">{error}</p>}
          <div className="officer-profile-actions">
            <button className="officer-primary-button" disabled={saving} type="submit">
              <KeyRound aria-hidden="true" size={16} /> {saving ? 'Updating…' : 'Change password'}
            </button>
          </div>
        </form>
      </section>
    </section>
  );
}

export default OfficerSettings;
