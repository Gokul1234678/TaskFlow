import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CheckCircle2, Loader2 } from 'lucide-react';
import AuthShell from '../components/AuthShell.jsx';
import CaptchaField from '../components/CaptchaField.jsx';
import OtpInput from '../components/OtpInput.jsx';
import PasswordChecklist from '../components/PasswordChecklist.jsx';
import api, { getErrorMessage, getFieldErrors } from '../services/api.js';
import { EMAIL_REGEX, isPasswordStrong } from '../services/validation.js';

export default function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState('request'); // 'request' | 'reset' | 'done'
  const [email, setEmail] = useState('');
  const [captchaId, setCaptchaId] = useState('');
  const [captchaAnswer, setCaptchaAnswer] = useState('');
  const [captchaRefresh, setCaptchaRefresh] = useState(0);

  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [notice, setNotice] = useState('');
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const handleRequest = async (e) => {
    e.preventDefault();
    setFormError('');
    const nextErrors = {};
    if (!EMAIL_REGEX.test(email.trim())) nextErrors.email = 'Enter a valid email address.';
    if (!captchaAnswer.trim()) nextErrors.captchaAnswer = 'Enter the CAPTCHA characters.';
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setLoading(true);
    try {
      const res = await api.post('/api/auth/forgot-password', {
        email: email.trim(),
        captchaId,
        captchaAnswer: captchaAnswer.trim(),
      });
      setStep('reset');
      setCooldown(res.data?.data?.resendCooldownSeconds || 60);
      setNotice(res.data?.message || 'If your email exists, a reset code has been sent.');
      setErrors({});
    } catch (err) {
      setFormError(getErrorMessage(err, 'Could not start password reset.'));
      setCaptchaRefresh((n) => n + 1);
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async (e) => {
    e.preventDefault();
    setFormError('');
    const nextErrors = {};
    if (!/^\d{6}$/.test(otp)) nextErrors.otp = 'Enter the 6-digit reset code.';
    if (!isPasswordStrong(newPassword)) nextErrors.newPassword = 'Password does not meet all rules.';
    if (confirmPassword !== newPassword) nextErrors.confirmPassword = 'Passwords do not match.';
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setLoading(true);
    try {
      await api.post('/api/auth/reset-password', {
        email: email.trim(),
        otp,
        newPassword,
        confirmPassword,
      });
      setStep('done');
    } catch (err) {
      const fieldErrs = getFieldErrors(err);
      if (Object.keys(fieldErrs).length > 0) setErrors(fieldErrs);
      setFormError(getErrorMessage(err, 'Password reset failed.'));
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0) return;
    try {
      const res = await api.post('/api/auth/resend-otp', {
        email: email.trim(),
        purpose: 'password_reset',
      });
      setCooldown(res.data?.data?.resendCooldownSeconds || 60);
      setNotice(res.data?.message || 'Reset code sent.');
    } catch (err) {
      setFormError(getErrorMessage(err, 'Could not resend code.'));
    }
  };

  if (step === 'done') {
    return (
      <AuthShell
        title="Password updated"
        subtitle="All existing sessions have been signed out for security."
      >
        <div className="form-stack" style={{ alignItems: 'center', textAlign: 'center', padding: '8px 0' }}>
          <CheckCircle2 size={44} color="var(--color-success)" aria-hidden="true" />
          <p style={{ fontSize: '14px', color: 'var(--color-text-secondary)' }}>
            Sign in using your new password and email verification code.
          </p>
          <button type="button" className="btn btn-primary btn-block" onClick={() => navigate('/login')}>
            Return to sign in
          </button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title={step === 'request' ? 'Reset your password' : 'Set a new password'}
      subtitle={
        step === 'request'
          ? 'Verify your email with a one-time code to regain access.'
          : `Enter the 6-digit code sent to ${email.trim()}`
      }
      footer={
        <>
          Remembered your password? <Link to="/login">Sign in</Link>
        </>
      }
    >
      {step === 'request' ? (
        <form onSubmit={handleRequest} className="form-stack" noValidate>
          {formError && <div className="alert alert-error">{formError}</div>}

          <div className="form-group">
            <label htmlFor="fp-email" className="form-label">
              Email address
            </label>
            <input
              id="fp-email"
              type="email"
              className={`form-input ${errors.email ? 'is-error' : ''}`}
              placeholder="you@company.com"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (errors.email) setErrors((prev) => ({ ...prev, email: '' }));
              }}
              disabled={loading}
            />
            {errors.email && <span className="form-error">{errors.email}</span>}
          </div>

          <CaptchaField
            value={captchaAnswer}
            onChange={(val) => {
              setCaptchaAnswer(val);
              if (errors.captchaAnswer) setErrors((prev) => ({ ...prev, captchaAnswer: '' }));
            }}
            onCaptchaIdChange={setCaptchaId}
            refreshSignal={captchaRefresh}
            error={errors.captchaAnswer}
            disabled={loading}
          />

          <button type="submit" className="btn btn-primary btn-block" disabled={loading}>
            {loading && <Loader2 size={16} className="spin" />}
            Send reset code
          </button>
        </form>
      ) : (
        <form onSubmit={handleReset} className="form-stack" noValidate>
          {notice && <div className="alert alert-info">{notice}</div>}
          {formError && <div className="alert alert-error">{formError}</div>}

          <OtpInput value={otp} onChange={setOtp} disabled={loading} error={errors.otp} />

          <div className="form-group">
            <label htmlFor="fp-new-pass" className="form-label">
              New password
            </label>
            <input
              id="fp-new-pass"
              type="password"
              className={`form-input ${errors.newPassword ? 'is-error' : ''}`}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              disabled={loading}
            />
            <PasswordChecklist password={newPassword} />
            {errors.newPassword && <span className="form-error">{errors.newPassword}</span>}
          </div>

          <div className="form-group">
            <label htmlFor="fp-confirm-pass" className="form-label">
              Confirm new password
            </label>
            <input
              id="fp-confirm-pass"
              type="password"
              className={`form-input ${errors.confirmPassword ? 'is-error' : ''}`}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              disabled={loading}
            />
            {errors.confirmPassword && <span className="form-error">{errors.confirmPassword}</span>}
          </div>

          <button type="submit" className="btn btn-primary btn-block" disabled={loading}>
            {loading && <Loader2 size={16} className="spin" />}
            Reset password
          </button>

          <div className="otp-resend-row">
            <span>Need another code?</span>
            <button type="button" className="btn-link" onClick={handleResend} disabled={cooldown > 0}>
              {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend OTP'}
            </button>
          </div>
        </form>
      )}
    </AuthShell>
  );
}
