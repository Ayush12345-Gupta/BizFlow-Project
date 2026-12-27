import { useState } from 'react';
import { Camera, Save, ShieldCheck, UserRound } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth.js';
import { getOfficerIdentity } from '../../services/officerReviewService.js';
import { updateProfile } from '../../services/authService.js';
import { getApiErrorMessage } from '../../services/api.js';

const MAX_PROFILE_PHOTO_BYTES = 1.5 * 1024 * 1024;

function OfficerProfile() {
  const { user, setUser } = useAuth();
  const officer = getOfficerIdentity(user);
  const [form, setForm] = useState({
    name: officer.name,
    designation: officer.designation || '',
    department: officer.department,
    phone: officer.phone || '',
    avatarDataUrl: officer.avatarDataUrl || '',
  });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);

  function updateField(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    setError('');
    setNotice('');
  }

  function handlePhotoChange(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png'].includes(file.type)) {
      setError('Choose a JPG or PNG image.');
      event.target.value = '';
      return;
    }
    if (file.size > MAX_PROFILE_PHOTO_BYTES) {
      setError('Profile photos must be 1.5 MB or smaller.');
      event.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        setError('The selected photo could not be read.');
        return;
      }
      setForm((current) => ({ ...current, avatarDataUrl: reader.result }));
      setError('');
      setNotice('');
    };
    reader.onerror = () => setError('The selected photo could not be read.');
    reader.readAsDataURL(file);
    event.target.value = '';
  }

  async function saveProfile(event) {
    event.preventDefault();
    const name = form.name.trim();
    const designation = form.designation.trim();
    const department = form.department.trim();
    const phone = form.phone.trim();
    const phoneDigits = phone.replace(/\D/g, '');
    if (!name || !designation || !department || !phone) {
      setError('Complete your name, designation, department and phone number.');
      return;
    }
    if (phoneDigits.length < 7 || phoneDigits.length > 15) {
      setError('Enter a phone number containing 7 to 15 digits.');
      return;
    }

    setSaving(true);
    setNotice('');
    try {
      const updatedUser = await updateProfile({
        name,
        designation,
        department,
        phone,
        avatarDataUrl: form.avatarDataUrl,
      });
      setUser(updatedUser);
      setForm((current) => ({
        ...current,
        name: updatedUser.name,
        designation: updatedUser.designation || '',
        department: updatedUser.department || department,
        phone: updatedUser.phone || '',
        avatarDataUrl: updatedUser.avatarDataUrl || '',
      }));
      setError('');
      setNotice('Profile saved successfully.');
    } catch (saveError) {
      setError(getApiErrorMessage(saveError, 'Unable to save your profile.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="officer-profile-title" className="officer-page">
      <header className="officer-page-heading">
        <div>
          <span className="officer-eyebrow">ACCOUNT SETTINGS</span>
          <h2 id="officer-profile-title">My Profile</h2>
          <p>Manage the officer details shown in your BizFlow workspace.</p>
        </div>
        <span className="officer-demo-pill">OFFICER ACCOUNT</span>
      </header>
      <div className="officer-demo-banner officer-demo-banner--compact" role="note">
        <ShieldCheck aria-hidden="true" size={17} />
        <p>Profile changes are saved to your BizFlow account.</p>
      </div>
      {notice && <p aria-live="polite" className="officer-success-notice" role="status">{notice}</p>}

      <form className="officer-profile-form" onSubmit={saveProfile}>
        <section className="officer-panel officer-profile-card">
          <div className="officer-panel-heading">
            <div><h3><UserRound aria-hidden="true" size={18} /> Officer information</h3><p>Fields are used for application review across the workspace.</p></div>
          </div>
          <div className="officer-profile-photo-row">
            {form.avatarDataUrl
              ? <img alt="Officer profile" className="officer-profile-photo" src={form.avatarDataUrl} />
              : <span aria-hidden="true" className="officer-profile-photo officer-profile-photo--empty"><UserRound size={28} /></span>}
            <div>
              <strong>Profile photo</strong>
              <p>JPG or PNG, up to 1.5 MB.</p>
              <label className="officer-secondary-button officer-upload-photo">
                <Camera aria-hidden="true" size={16} /> Choose photo
                <input accept="image/jpeg,image/png" aria-label="Upload officer profile photo" onChange={handlePhotoChange} type="file" />
              </label>
              {form.avatarDataUrl && <button className="officer-link-button" onClick={() => setForm((current) => ({ ...current, avatarDataUrl: '' }))} type="button">Remove photo</button>}
            </div>
          </div>

          <div className="officer-profile-fields">
            <label>Full name<input autoComplete="name" maxLength={100} name="name" onChange={updateField} required value={form.name} /></label>
            <label>Designation<input maxLength={100} name="designation" onChange={updateField} required value={form.designation} /></label>
            <label>Department<input maxLength={120} name="department" onChange={updateField} required value={form.department} /></label>
            <label>Phone<input autoComplete="tel" maxLength={25} name="phone" onChange={updateField} required type="tel" value={form.phone} /></label>
          </div>
          {error && <p className="officer-field-error" role="alert">{error}</p>}
          <div className="officer-profile-actions"><button className="officer-primary-button" disabled={saving} type="submit"><Save aria-hidden="true" size={16} /> {saving ? 'Saving…' : 'Save profile'}</button></div>
        </section>
      </form>
    </section>
  );
}

export default OfficerProfile;
