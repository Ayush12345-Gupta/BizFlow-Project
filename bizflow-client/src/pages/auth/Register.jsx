import { ArrowRight, CheckCircle2, Mail, Phone, ShieldCheck, UserRound } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Button from '../../components/common/Button.jsx';
import Input from '../../components/common/Input.jsx';
import Modal from '../../components/common/Modal.jsx';
import PasswordInput from '../../components/auth/PasswordInput.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { getApiErrorMessage } from '../../services/api.js';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const phonePattern = /^\+?[0-9\s().-]{7,20}$/;

function Register() {
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: '',
    confirmPassword: '',
    acceptTerms: false,
  });
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [submitState, setSubmitState] = useState('normal');
  const [showTerms, setShowTerms] = useState(false);
  const { register } = useAuth();
  const navigate = useNavigate();

  function updateField(event) {
    const { name, value, checked, type } = event.target;
    setForm((current) => ({ ...current, [name]: type === 'checkbox' ? checked : value }));
    setErrors((current) => ({ ...current, [name]: '' }));
    setServerError('');
    setSubmitState('normal');
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const nextErrors = {};

    if (!form.fullName.trim()) nextErrors.fullName = 'Enter your full name.';
    if (!form.email.trim()) nextErrors.email = 'Enter your email address.';
    else if (!emailPattern.test(form.email.trim())) nextErrors.email = 'Enter a valid email address.';
    if (!form.phone.trim()) nextErrors.phone = 'Enter your phone number.';
    else {
      const digitCount = form.phone.replace(/\D/g, '').length;
      if (!phonePattern.test(form.phone.trim()) || digitCount < 7 || digitCount > 15) {
        nextErrors.phone = 'Enter a valid phone number.';
      }
    }
    if (!form.password) nextErrors.password = 'Create a password.';
    if (!form.confirmPassword) nextErrors.confirmPassword = 'Confirm your password.';
    else if (form.password !== form.confirmPassword) nextErrors.confirmPassword = 'Passwords do not match.';
    if (!form.acceptTerms) nextErrors.acceptTerms = 'Accept the terms to continue.';

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setSubmitState('error');
      return;
    }

    setSubmitState('loading');
    setServerError('');
    try {
      await register({
        name: form.fullName.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        role: 'business',
        password: form.password,
      });
      setSubmitState('success');
      navigate('/login', {
        replace: true,
        state: { message: 'Registration successful! Please log in.' },
      });
    } catch (error) {
      setServerError(getApiErrorMessage(error, 'Unable to create your account. Please try again.'));
      setSubmitState('error');
    }
  }

  return (
    <div className="auth-form-shell auth-form-shell--register">
      <div className="auth-form-heading">
        <span className="auth-kicker">START WITH BIZFLOW</span>
        <h2>Create your account</h2>
        <p>Get started with smarter business approval management.</p>
      </div>

      <form className="auth-form auth-form--register" noValidate onSubmit={handleSubmit}>
        <Input
          autoComplete="name"
          error={errors.fullName}
          id="register-name"
          label="Full Name"
          leadingIcon={UserRound}
          name="fullName"
          onChange={updateField}
          placeholder="Enter your full name"
          value={form.fullName}
        />
        <div className="form-control">
          <label className="form-label" htmlFor="register-role">Account Role</label>
          <div className="input-shell">
            <ShieldCheck aria-hidden="true" className="input-icon" size={18} />
            <input
              aria-describedby="register-role-hint"
              aria-readonly="true"
              className="form-input"
              id="register-role"
              name="role"
              readOnly
              type="text"
              value="Business Owner"
            />
          </div>
          <p className="field-hint" id="register-role-hint">
            Public registration creates Business Owner accounts. Officer and Administrator accounts are created by an administrator.
          </p>
        </div>
        <Input
          autoComplete="email"
          error={errors.email}
          id="register-email"
          label="Email Address"
          leadingIcon={Mail}
          name="email"
          onChange={updateField}
          placeholder="you@gmail.com"
          type="email"
          value={form.email}
        />
        <Input
          autoComplete="tel"
          error={errors.phone}
          id="register-phone"
          label="Phone Number"
          leadingIcon={Phone}
          name="phone"
          onChange={updateField}
          placeholder="+91 98765 43210"
          type="tel"
          value={form.phone}
        />
        <PasswordInput
          autoComplete="new-password"
          error={errors.password}
          id="register-password"
          label="Password"
          name="password"
          onChange={updateField}
          placeholder="Create a password"
          value={form.password}
        />
        <PasswordInput
          autoComplete="new-password"
          error={errors.confirmPassword}
          id="register-confirm-password"
          label="Confirm Password"
          name="confirmPassword"
          onChange={updateField}
          placeholder="Re-enter your password"
          value={form.confirmPassword}
        />

        <div className="terms-field">
          <label className="checkbox-label">
            <input checked={form.acceptTerms} name="acceptTerms" onChange={updateField} type="checkbox" />
            <span>I agree to the <a href="#terms" onClick={(event) => { event.preventDefault(); setShowTerms(true); }}>Terms and Conditions</a></span>
          </label>
          {errors.acceptTerms && <p className="field-error" role="alert">{errors.acceptTerms}</p>}
        </div>

        <Button className="auth-submit" state={submitState} type="submit">
          {submitState === 'loading' ? 'Creating account…' : submitState === 'success' ? 'Account created' : 'Create Account'}
          {submitState === 'normal' && <ArrowRight aria-hidden="true" size={17} />}
          {submitState === 'success' && <CheckCircle2 aria-hidden="true" size={17} />}
        </Button>
        {submitState === 'error' && (
          <p className="form-status form-status--error" role="alert">
            {serverError || 'Check the highlighted fields and try again.'}
          </p>
        )}
        {submitState === 'success' && (
          <p className="form-status form-status--success" role="status">Registration successful! Please log in.</p>
        )}
      </form>

      <p className="auth-switch auth-switch--register">Already have an account? <Link to="/login">Sign in</Link></p>
      <Modal isOpen={showTerms} onClose={() => setShowTerms(false)} title="Terms and Conditions">
        <div className="terms-copy">
          <p>BizFlow is a demonstration platform for managing business approval applications and compliance records. It does not issue official government approvals or certificates.</p>
          <p>You are responsible for the accuracy of the information and documents you submit. Upload only files you are authorised to share, and keep your account credentials confidential.</p>
          <p>Administrators may review, verify, or request corrections to submitted records as part of the application workflow. Do not use BizFlow for unlawful activity or to upload harmful content.</p>
        </div>
      </Modal>
    </div>
  );
}

export default Register;
