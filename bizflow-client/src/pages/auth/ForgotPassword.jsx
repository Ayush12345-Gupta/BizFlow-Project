import { ArrowLeft, ArrowRight, Mail, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import Button from '../../components/common/Button.jsx';
import Input from '../../components/common/Input.jsx';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function handleSubmit(event) {
    event.preventDefault();
    if (!email.trim()) {
      setError('Enter your email address.');
      return;
    }
    if (!emailPattern.test(email.trim())) {
      setError('Enter a valid email address.');
      return;
    }
    setError('');
    setMessage('Password reset by email is not enabled in this deployment. Contact your BizFlow administrator to reset your password.');
  }

  return (
    <div className="auth-form-shell auth-form-shell--forgot">
      <div className="auth-form-heading">
        <span className="auth-kicker">ACCOUNT RECOVERY</span>
        <h2>Forgot your password?</h2>
        <p>Email-based password recovery is not available in this deployment. Enter your email to see how to regain access.</p>
      </div>

      <form className="auth-form" noValidate onSubmit={handleSubmit}>
        <Input
          autoComplete="email"
          error={error}
          id="forgot-email"
          label="Email Address"
          leadingIcon={Mail}
          onChange={(event) => {
            setEmail(event.target.value);
            setError('');
            setMessage('');
          }}
          placeholder="Enter your business email"
          type="email"
          value={email}
        />
        <Button className="auth-submit" state={message ? 'success' : 'normal'} type="submit">
          View recovery guidance <ArrowRight aria-hidden="true" size={17} />
        </Button>
        {message && (
          <p className="form-status" role="status">
            <ShieldAlert aria-hidden="true" size={15} /> {message}
          </p>
        )}
      </form>
      <Link className="back-link" to="/login"><ArrowLeft aria-hidden="true" size={16} /> Back to Login</Link>
    </div>
  );
}

export default ForgotPassword;
