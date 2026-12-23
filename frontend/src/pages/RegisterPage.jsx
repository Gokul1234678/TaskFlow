import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { CheckCircle2, Eye, EyeOff, Loader2 } from 'lucide-react';
import AuthShell from '../components/AuthShell.jsx';
import CaptchaField from '../components/CaptchaField.jsx';
import OtpInput from '../components/OtpInput.jsx';
import PasswordChecklist from '../components/PasswordChecklist.jsx';
import api, { getErrorMessage, getFieldErrors } from '../services/api.js';
import { validateRegistration } from '../services/validation.js';
import { useToast } from '../context/ToastContext.jsx';

export default function RegisterPage() {
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const prefillVerifyEmail = location.state?.verifyEmail || '';

  const [step, setStep] = useState(prefillVerifyEmail ? 'otp' : 'form'); // 'form' | 'otp' | 'done'
  const [form, setForm] = useState({
    name: '',
    email: prefillVerifyEmail,
    password: '',
    confirmPassword: '',
    captchaAnswer: '',
  });
  const [captchaId, setCaptchaId] = useState('');
  const [captchaRefresh, setCaptchaRefresh] = useState(0);
  const [showPassword, setShowPassword] = useState(false);

  const [otp, setOtp] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [deliveryNotice, setDeliveryNotice] = useState('');

  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const handleField = (field) => (e) => {
    const val = e.target.value;
    setForm((prev) => ({ ...prev, [field]: val }));
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: '' }));
  };

  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    setFormError('');

    const clientErrors = validateRegistration(form);
    if (Object.keys(clientErrors).length > 0) {
      setErrors(clientErrors);
      return;
    }

    setLoading(true);
    try {
      const res = await api.post('/api/auth/register', {
        name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
        confirmPassword: form.confirmPassword,
        captchaId,
        captchaAnswer: form.captchaAnswer.trim(),
      });
      setStep('otp');
      setOtp('');
      setErrors({});
      setCooldown(res.data?.data?.resendCooldownSeconds || 60);
      setDeliveryNotice(res.data?.message || 'A 6-digit verification code has been sent to your email.');
    } catch (err) {
      const fieldErrs = getFieldErrors(err);
      if (Object.keys(fieldErrs).length > 0) setErrors(fieldErrs);
      setFormError(getErrorMessage(err, 'Registration failed. Please check your entries.'));
      setCaptchaRefresh((n) => n + 1);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifySubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    if (!/^\d{6}$/.test(otp)) {
      setErrors({ otp: 'Enter all 6 digits of your verification code.' });
      return;
    }

    setLoading(true);
    try {
      await api.post('/api/auth/verify-email', {
        email: form.email.trim(),
        otp,
      });
      setStep('done');
      showToast('Email verified! You can now sign in.', 'success');
    } catch (err) {
      setFormError(getErrorMessage(err, 'Verification failed. Please check the code.'));
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0 || resending) return;
    setFormError('');
    setResending(true);
    try {
      const res = await api.post('/api/auth/resend-otp', {
        email: form.email.trim(),
        purpose: 'registration',
      });
      if (res.data?.data?.alreadyVerified) {
        setStep('done');
        return;
      }
      setCooldown(res.data?.data?.resendCooldownSeconds || 60);
      setDeliveryNotice(res.data?.message || 'A new verification code has been sent.');
      showToast('New verification code sent.', 'success');
    } catch (err) {
      const retryAfter = err?.response?.data?.retryAfterSeconds;
      if (retryAfter) setCooldown(retryAfter);
      setFormError(getErrorMessage(err, 'Could not resend OTP.'));
    } finally {
      setResending(false);
    }
  };

  if (step === 'done') {
    return (
      <AuthShell
        title="Account verified"
        subtitle="Your email address has been confirmed and your account is now active."
      >
        <div className="form-stack" style={{ alignItems: 'center', textAlign: 'center', padding: '8px 0' }}>
          <CheckCircle2 size={44} color="var(--color-success)" aria-hidden="true" />
          <p style={{ fontSize: '14px', color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
            Sign in with your email, password, and two-step verification code to open TaskFlow.
          </p>
          <button
            type="button"
            className="btn btn-primary btn-block"
            onClick={() => navigate('/login', { replace: true })}
          >
            Go to sign in
          </button>
        </div>
      </AuthShell>
    );
  }

  if (step === 'otp') {
    return (
      <AuthShell
        title="Verify your email"
        subtitle={`Enter the 6-digit code sent to ${form.email.trim()}`}
        footer={
          <>
            Already verified? <Link to="/login">Sign in</Link>
          </>
        }
      >
        <form onSubmit={handleVerifySubmit} className="form-stack" noValidate>
          {deliveryNotice && <div className="alert alert-info">{deliveryNotice}</div>}
          {formError && <div className="alert alert-error">{formError}</div>}

          <OtpInput value={otp} onChange={setOtp} disabled={loading} error={errors.otp} />

          <button type="submit" className="btn btn-primary btn-block" disabled={loading}>
            {loading && <Loader2 size={16} className="spin" />}
            Verify email address
          </button>

          <div className="otp-resend-row">
            <span>Didn&apos;t receive a code?</span>
            <button
              type="button"
              className="btn-link"
              onClick={handleResend}
              disabled={cooldown > 0 || resending}
            >
              {resending ? 'Sending...' : cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend OTP'}
            </button>
          </div>
        </form>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Create your account"
      subtitle="Join TaskFlow as a team member. You'll verify your email with a 6-digit code."
      footer={
        <>
          Already have an account? <Link to="/login">Sign in</Link>
        </>
      }
    >
      <form onSubmit={handleRegisterSubmit} className="form-stack" noValidate>
        {formError && <div className="alert alert-error">{formError}</div>}

        <div className="form-group">
          <label htmlFor="reg-name" className="form-label">
            Full name
          </label>
          <input
            id="reg-name"
            type="text"
            autoComplete="name"
            className={`form-input ${errors.name ? 'is-error' : ''}`}
            placeholder="Jordan Lee"
            value={form.name}
            onChange={handleField('name')}
            disabled={loading}
          />
          {errors.name && <span className="form-error">{errors.name}</span>}
        </div>

        <div className="form-group">
          <label htmlFor="reg-email" className="form-label">
            Email address
          </label>
          <input
            id="reg-email"
            type="email"
            autoComplete="email"
            className={`form-input ${errors.email ? 'is-error' : ''}`}
            placeholder="you@company.com"
            value={form.email}
            onChange={handleField('email')}
            disabled={loading}
          />
          {errors.email && <span className="form-error">{errors.email}</span>}
        </div>

        <div className="form-group">
          <label htmlFor="reg-password" className="form-label">
            Password
          </label>
          <div className="input-with-action">
            <input
              id="reg-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              className={`form-input ${errors.password ? 'is-error' : ''}`}
              placeholder="Create a strong password"
              value={form.password}
              onChange={handleField('password')}
              disabled={loading}
            />
            <button
              type="button"
              className="input-action-btn"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              onClick={() => setShowPassword((prev) => !prev)}
            >
              {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </div>
          <PasswordChecklist password={form.password} />
          {errors.password && <span className="form-error">{errors.password}</span>}
        </div>

        <div className="form-group">
          <label htmlFor="reg-confirm" className="form-label">
            Confirm password
          </label>
          <input
            id="reg-confirm"
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            className={`form-input ${errors.confirmPassword ? 'is-error' : ''}`}
            placeholder="Re-enter your password"
            value={form.confirmPassword}
            onChange={handleField('confirmPassword')}
            disabled={loading}
          />
          {errors.confirmPassword && <span className="form-error">{errors.confirmPassword}</span>}
        </div>

        <CaptchaField
          value={form.captchaAnswer}
          onChange={(val) => {
            setForm((prev) => ({ ...prev, captchaAnswer: val }));
            if (errors.captchaAnswer) setErrors((prev) => ({ ...prev, captchaAnswer: '' }));
          }}
          onCaptchaIdChange={setCaptchaId}
          refreshSignal={captchaRefresh}
          error={errors.captchaAnswer}
          disabled={loading}
        />

        <button type="submit" className="btn btn-primary btn-block" disabled={loading}>
          {loading && <Loader2 size={16} className="spin" />}
          Create account
        </button>
      </form>
    </AuthShell>
  );
}
