import { useState } from 'react';
import { CircleCheck, KeyRound, Save, UserRound } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth.js';
import { changePassword, updateProfile } from '../../services/authService.js';
import { getApiErrorMessage } from '../../services/api.js';

function BusinessProfile() {
  const { user, setUser } = useAuth();
  const [profile, setProfile] = useState({
    name: user?.name || '',
    email: user?.email || '',
    phone: user?.phone || '',
    designation: user?.designation || '',
  });
  const [profileError, setProfileError] = useState('');
  const [profileNotice, setProfileNotice] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  const [passwordForm, setPasswordForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [passwordError, setPasswordError] = useState('');
  const [passwordNotice, setPasswordNotice] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  async function saveProfile(event) {
    event.preventDefault();
    setProfileError('');
    setProfileNotice('');
    const name = profile.name.trim();
    const phone = profile.phone.trim();
    const designation = profile.designation.trim();
    if (!name) {
      setProfileError('Enter your full name.');
      return;
    }
    if (phone) {
      const digits = phone.replace(/\D/g, '');
      if (digits.length < 7 || digits.length > 15) {
        setProfileError('Enter a valid phone number containing 7 to 15 digits.');
        return;
      }
    }
    setSavingProfile(true);
    try {
      const updated = await updateProfile({ name, phone, designation });
      setUser(updated);
      setProfile({ name: updated.name, email: updated.email, phone: updated.phone || '', designation: updated.designation || '' });
      setProfileNotice('Profile saved successfully.');
    } catch (error) {
      setProfileError(getApiErrorMessage(error, 'Unable to save your profile.'));
    } finally {
      setSavingProfile(false);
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
    } catch (error) {
      setPasswordError(getApiErrorMessage(error, 'Unable to change your password.'));
    } finally {
      setSavingPassword(false);
    }
  }

  return (
    <section aria-labelledby="business-profile-title" className="businesses-page">
      <div className="businesses-page-intro">
        <div>
          <span className="businesses-eyebrow">ACCOUNT SETTINGS</span>
          <h2 id="business-profile-title">Business profile</h2>
          <p>Manage your account contact details and password.</p>
        </div>
      </div>

      {profileNotice && <p className="business-feedback" role="status"><CircleCheck aria-hidden="true" size={16} /> {profileNotice}</p>}

      <form className="business-form" onSubmit={saveProfile}>
        <div className="business-form-grid">
          <div className="business-form-field">
            <label className="form-label" htmlFor="profile-name">Full name <span aria-hidden="true">*</span></label>
            <input
              autoComplete="name"
              className="form-input"
              id="profile-name"
              maxLength={100}
              onChange={(event) => { setProfile({ ...profile, name: event.target.value }); setProfileError(''); setProfileNotice(''); }}
              required
              value={profile.name}
            />
          </div>
          <div className="business-form-field">
            <label className="form-label" htmlFor="profile-email">Email address</label>
            <input
              autoComplete="email"
              className="form-input"
              disabled
              id="profile-email"
              value={profile.email}
            />
            <span className="new-app-hint">Email is your sign-in identity and cannot be changed here.</span>
          </div>
          <div className="business-form-field">
            <label className="form-label" htmlFor="profile-phone">Phone number</label>
            <input
              autoComplete="tel"
              className="form-input"
              id="profile-phone"
              maxLength={25}
              onChange={(event) => { setProfile({ ...profile, phone: event.target.value }); setProfileError(''); setProfileNotice(''); }}
              type="tel"
              value={profile.phone}
            />
          </div>
          <div className="business-form-field">
            <label className="form-label" htmlFor="profile-designation">Designation / role</label>
            <input
              className="form-input"
              id="profile-designation"
              maxLength={100}
              onChange={(event) => { setProfile({ ...profile, designation: event.target.value }); setProfileError(''); setProfileNotice(''); }}
              placeholder="e.g. Owner, Director"
              value={profile.designation}
            />
          </div>
        </div>
        {profileError && <p className="field-error" role="alert">{profileError}</p>}
        <div className="business-form-footer">
          <span><UserRound aria-hidden="true" size={14} /> Signed in as {user?.email}</span>
          <div>
            <button className="business-primary-button" disabled={savingProfile} type="submit">
              <Save aria-hidden="true" size={15} /> {savingProfile ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </div>
      </form>

      <div className="businesses-toolbar" style={{ marginTop: '1.5rem' }}>
        <div className="businesses-results">
          <span className="businesses-results-icon"><KeyRound aria-hidden="true" size={17} /></span>
          <div>
            <strong>Change password</strong>
            <span>Choose any non-empty password</span>
          </div>
        </div>
      </div>

      <form className="business-form" onSubmit={savePassword}>
        <div className="business-form-grid">
          <div className="business-form-field">
            <label className="form-label" htmlFor="profile-current-password">Current password <span aria-hidden="true">*</span></label>
            <input
              autoComplete="current-password"
              className="form-input"
              id="profile-current-password"
              onChange={(event) => { setPasswordForm({ ...passwordForm, currentPassword: event.target.value }); setPasswordError(''); setPasswordNotice(''); }}
              required
              type="password"
              value={passwordForm.currentPassword}
            />
          </div>
          <div className="business-form-field">
            <label className="form-label" htmlFor="profile-new-password">New password <span aria-hidden="true">*</span></label>
            <input
              autoComplete="new-password"
              className="form-input"
              id="profile-new-password"
              onChange={(event) => { setPasswordForm({ ...passwordForm, newPassword: event.target.value }); setPasswordError(''); setPasswordNotice(''); }}
              required
              type="password"
              value={passwordForm.newPassword}
            />
          </div>
          <div className="business-form-field">
            <label className="form-label" htmlFor="profile-confirm-password">Confirm new password <span aria-hidden="true">*</span></label>
            <input
              autoComplete="new-password"
              className="form-input"
              id="profile-confirm-password"
              onChange={(event) => { setPasswordForm({ ...passwordForm, confirmPassword: event.target.value }); setPasswordError(''); setPasswordNotice(''); }}
              required
              type="password"
              value={passwordForm.confirmPassword}
            />
          </div>
        </div>
        {passwordError && <p className="field-error" role="alert">{passwordError}</p>}
        {passwordNotice && <p className="business-feedback" role="status"><CircleCheck aria-hidden="true" size={16} /> {passwordNotice}</p>}
        <div className="business-form-footer">
          <span>Passwords are hashed securely before storage.</span>
          <div>
            <button className="business-primary-button" disabled={savingPassword} type="submit">
              <KeyRound aria-hidden="true" size={15} /> {savingPassword ? 'Updating…' : 'Change Password'}
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}

export default BusinessProfile;
