import { ArrowRight, CheckCircle2, Mail, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import Button from '../../components/common/Button.jsx';
import Input from '../../components/common/Input.jsx';
import PasswordInput from '../../components/auth/PasswordInput.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { getRoleHomePath, getRoleLabel, isValidAuthUser } from '../../services/authService.js';
import { getApiErrorMessage } from '../../services/api.js';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function getPostLoginDestination(user, location) {
  const home = getRoleHomePath(user);
  const from = location.state?.from;
  const pathname = typeof from === 'string' ? from : from?.pathname;
  if (pathname && pathname !== home && pathname.startsWith(`${home}/`)) {
    const search = typeof from === 'object' && from?.search ? from.search : '';
    return `${pathname}${search}`;
  }
  return home;
}

function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ email: '', password: '', remember: false });
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [submitState, setSubmitState] = useState('normal');
  const [signedInUser, setSignedInUser] = useState(null);
  const [notice] = useState(() => location.state?.message || '');
  const { authLoading, isAuthenticated, user, login } = useAuth();

  useEffect(() => {
    if (!authLoading && isAuthenticated && isValidAuthUser(user)) {
      navigate(getPostLoginDestination(user, location), { replace: true });
    }
  }, [authLoading, isAuthenticated, location, navigate, user]);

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

    if (!form.email.trim()) nextErrors.email = 'Enter your email address.';
    else if (!emailPattern.test(form.email.trim())) nextErrors.email = 'Enter a valid email address.';
    if (!form.password) nextErrors.password = 'Enter your password.';

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setSubmitState('error');
      return;
    }

    setSubmitState('loading');
    setServerError('');
    try {
      const authenticatedUser = await login({
        email: form.email.trim(),
        password: form.password,
        remember: form.remember,
      });
      setSignedInUser(authenticatedUser);
      setSubmitState('success');
      navigate(getPostLoginDestination(authenticatedUser, location), { replace: true });
    } catch (error) {
      setServerError(getApiErrorMessage(error, 'Unable to sign in. Please check your credentials.'));
      setSubmitState('error');
    }
  }

  return (
    <div className="auth-form-shell auth-form-shell--login">
      <div className="auth-form-heading">
        <span className="auth-kicker">YOUR WORKSPACE, READY</span>
        <h2>Welcome back</h2>
        <p>Sign in to continue managing your business approvals.</p>
      </div>

      <form className="auth-form" noValidate onSubmit={handleSubmit}>
        {notice && (
          <p className="form-status form-status--success" role="status">{notice}</p>
        )}
        <Input
          autoComplete="email"
          error={errors.email}
          id="login-email"
          label="Email Address"
          leadingIcon={Mail}
          name="email"
          onChange={updateField}
          placeholder="you@gmail.com"
          type="email"
          value={form.email}
        />
        <PasswordInput
          autoComplete="current-password"
          error={errors.password}
          id="login-password"
          label="Password"
          name="password"
          onChange={updateField}
          placeholder="Enter your password"
          value={form.password}
        />

        <div className="auth-form-options">
          <label className="checkbox-label">
            <input checked={form.remember} name="remember" onChange={updateField} type="checkbox" />
            <span>Remember me</span>
          </label>
          <Link className="text-link" to="/forgot-password">Forgot password?</Link>
        </div>

        <Button className="auth-submit" state={submitState} type="submit">
          {submitState === 'loading' ? 'Signing in…' : submitState === 'success' ? 'Signed in' : 'Sign In'}
          {submitState === 'normal' && <ArrowRight aria-hidden="true" size={17} />}
          {submitState === 'success' && <CheckCircle2 aria-hidden="true" size={17} />}
        </Button>
        {submitState === 'error' && (
          <p className="form-status form-status--error" role="alert">
            {serverError || 'Check the highlighted fields and try again.'}
          </p>
        )}
        {submitState === 'success' && (
          <p className="form-status form-status--success" role="status">
            Signed in. Opening your {getRoleLabel(signedInUser?.role)} workspace…
          </p>
        )}
      </form>

      <div className="auth-divider"><span>OR</span></div>
      <p className="auth-switch">New to BizFlow? <Link to="/register">Create an account</Link></p>
      <p className="auth-security"><ShieldCheck aria-hidden="true" size={16} /> Your business information is protected with secure access.</p>
    </div>
  );
}

export default Login;
