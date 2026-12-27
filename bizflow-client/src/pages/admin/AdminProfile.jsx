import { useState } from 'react';
import { KeyRound, Save, ShieldCheck, UserRound } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth.js';
import { changePassword, updateProfile } from '../../services/authService.js';
import { getApiErrorMessage } from '../../services/api.js';
import { AdminPageHeading, DemoNotice, ErrorNotice } from './adminShared.jsx';

function AdminProfile() {
  const { user, setUser } = useAuth();
  const [form, setForm] = useState({ name: user?.name || '', email: user?.email || '', phone: user?.phone || '', designation: user?.designation || 'Platform Administrator' });
  const [passwordForm, setPasswordForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [passwordNotice, setPasswordNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  async function saveProfile(event) {
    event.preventDefault();
    const name = form.name.trim();
    const designation = form.designation.trim();
    const phone = form.phone.trim();
    const digits = phone.replace(/\D/g, '');
    if (!name || !designation) {
      setError('Enter your name and designation.');
      return;
    }
    if (phone && (digits.length < 7 || digits.length > 15)) {
      setError('Enter a phone number containing 7 to 15 digits.');
      return;
    }
    setSaving(true);
    try {
      const updatedUser = await updateProfile({ name, phone, designation });
      setUser(updatedUser);
      setForm((current) => ({ ...current, name, phone, designation }));
      setError('');
      setNotice('Profile details saved.');
    } catch (saveError) {
      setNotice('');
      setError(getApiErrorMessage(saveError, 'Unable to save profile details.'));
    } finally {
      setSaving(false);
    }
  }

  async function savePassword(event) {
    event.preventDefault();
    setPasswordError('');
    setPasswordNotice('');
    if (!passwordForm.currentPassword) {
      setPasswordError('Enter your current password.');
      return;
    }
    if (!passwordForm.newPassword) {
      setPasswordError('Enter a new password.');
      return;
    }
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setPasswordError('New passwords do not match.');
      return;
    }
    setSavingPassword(true);
    try {
      await changePassword({
        currentPassword: passwordForm.currentPassword,
        newPassword: passwordForm.newPassword,
      });
      setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setPasswordNotice('Password changed successfully.');
    } catch (passwordSaveError) {
      setPasswordNotice('');
      setPasswordError(getApiErrorMessage(passwordSaveError, 'Unable to change your password.'));
    } finally {
      setSavingPassword(false);
    }
  }

  return (
    <section className="admin-page">
      <AdminPageHeading title="My profile" description="Update the administrator details attached to your account." />
      <DemoNotice>Profile details are stored in MongoDB and are visible to other administrators in audit records.</DemoNotice>
      {notice && <p className="admin-success" role="status">{notice}</p>}
      <form className="admin-panel admin-profile-form" onSubmit={saveProfile}>
        <div className="admin-profile-avatar"><span><UserRound size={28} /></span><div><strong>{form.name || 'Administrator'}</strong><small><ShieldCheck size={13} /> Administrator</small></div></div>
        <div className="admin-form-grid">
          <label>Full name<input autoComplete="name" maxLength={100} onChange={(event) => setForm({ ...form, name: event.target.value })} required value={form.name} /></label>
          <label>Email address<input autoComplete="email" disabled value={form.email} /><small>Email changes are managed by another administrator.</small></label>
          <label>Designation<input maxLength={100} onChange={(event) => setForm({ ...form, designation: event.target.value })} required value={form.designation} /></label>
          <label>Phone number<input autoComplete="tel" maxLength={25} onChange={(event) => setForm({ ...form, phone: event.target.value })} type="tel" value={form.phone} /></label>
        </div>
        <ErrorNotice>{error}</ErrorNotice>
        <div className="admin-form-actions"><button className="admin-button admin-button--primary" disabled={saving} type="submit"><Save size={16} /> {saving ? 'Saving…' : 'Save profile'}</button></div>
      </form>

      <form className="admin-panel admin-profile-form" onSubmit={savePassword}>
        <div className="admin-profile-avatar"><span><KeyRound size={26} /></span><div><strong>Change password</strong><small><ShieldCheck size={13} /> Administrator account security</small></div></div>
        <div className="admin-form-grid">
          <label>Current password<input autoComplete="current-password" onChange={(event) => { setPasswordForm({ ...passwordForm, currentPassword: event.target.value }); setPasswordError(''); setPasswordNotice(''); }} required type="password" value={passwordForm.currentPassword} /></label>
          <label>New password<input autoComplete="new-password" onChange={(event) => { setPasswordForm({ ...passwordForm, newPassword: event.target.value }); setPasswordError(''); setPasswordNotice(''); }} required type="password" value={passwordForm.newPassword} /></label>
          <label>Confirm new password<input autoComplete="new-password" onChange={(event) => { setPasswordForm({ ...passwordForm, confirmPassword: event.target.value }); setPasswordError(''); setPasswordNotice(''); }} required type="password" value={passwordForm.confirmPassword} /></label>
        </div>
        {passwordNotice && <p className="admin-success" role="status">{passwordNotice}</p>}
        <ErrorNotice>{passwordError}</ErrorNotice>
        <div className="admin-form-actions"><button className="admin-button admin-button--primary" disabled={savingPassword} type="submit"><KeyRound size={16} /> {savingPassword ? 'Updating…' : 'Change password'}</button></div>
      </form>
    </section>
  );
}

export default AdminProfile;
