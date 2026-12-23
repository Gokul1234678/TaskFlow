import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Eye, EyeOff, Loader2 } from 'lucide-react';
import AuthShell from '../components/AuthShell.jsx';
import CaptchaField from '../components/CaptchaField.jsx';
import OtpInput from '../components/OtpInput.jsx';
import api, { getErrorMessage, getFieldErrors } from '../services/api.js';
import { validateLogin } from '../services/validation.js';
import { useAuth } from '../hooks/useAuth.js';
import { useToast } from '../context/ToastContext.jsx';

export default function LoginPage() {
  const { setSession } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectPath = location.state?.from?.pathname || '/dashboard';

  const [step, setStep] = useState('credentials'); // 'credentials' | 'otp'
  const [form, setForm] = useState({ email: '', password: '', captchaAnswer: '' });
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

  const handleCredentialsSubmit = async (e) => {
    e.preventDefault();
    setFormError('');

    const clientErrors = validateLogin(form);
    if (Object.keys(clientErrors).length > 0) {
      setErrors(clientErrors);
      return;
    }

    setLoading(true);
    try {
      const res = await api.post('/api/auth/login', {
        email: form.email.trim(),
        password: form.password,
        captchaId,
        captchaAnswer: form.captchaAnswer.trim(),
      });
      const data = res.data?.data;
      setStep('otp');
      setOtp('');
      setErrors({});
      setCooldown(data?.resendCooldownSeconds || 60);
      setDeliveryNotice(res.data?.message || 'A 6-digit login code has been sent to your email.');
    } catch (err) {
      const fieldErrs = getFieldErrors(err);
      if (fieldErrs.email === 'EMAIL_NOT_VERIFIED') {
        setFormError('Your email is not verified yet. Redirecting you to verify your account...');
        showToast('Please verify your email address first.', 'info');
        navigate('/register', { state: { verifyEmail: form.email.trim() } });
        return;
      }
      if (Object.keys(fieldErrs).length > 0) setErrors(fieldErrs);
      setFormError(getErrorMessage(err, 'Invalid email or password.'));
      // Server CAPTCHA is single-use, so always refresh on failed submission
      setCaptchaRefresh((n) => n + 1);
    } finally {
      setLoading(false);
    }
  };

  const handleOtpSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    if (!/^\d{6}$/.test(otp)) {
      setErrors({ otp: 'Enter all 6 digits of your verification code.' });
      return;
    }

    setLoading(true);
    try {
      const res = await api.post('/api/auth/verify-login', {
        email: form.email.trim(),
        otp,
      });
      const payload = res.data?.data;
      if (payload?.accessToken && payload?.user) {
        setSession(payload);
        showToast(`Welcome back, ${payload.user.name}.`, 'success');
        navigate(redirectPath, { replace: true });
      }
    } catch (err) {
      setFormError(getErrorMessage(err, 'Invalid or expired verification code.'));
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
        purpose: 'login',
      });
      setCooldown(res.data?.data?.resendCooldownSeconds || 60);
      setDeliveryNotice(res.data?.message || 'A new verification code has been sent.');
      showToast('New login code sent.', 'success');
    } catch (err) {
      const retryAfter = err?.response?.data?.retryAfterSeconds;
      if (retryAfter) setCooldown(retryAfter);
      setFormError(getErrorMessage(err, 'Could not resend OTP right now.'));
    } finally {
      setResending(false);
    }
  };

  if (step === 'otp') {
    return (
      <AuthShell
        title="Verify your sign-in"
        subtitle={`Enter the 6-digit code sent to ${form.email.trim()}`}
        footer={
          <button
            type="button"
            className="btn-link"
            onClick={() => {
              setStep('credentials');
              setFormError('');
              setOtp('');
              setCaptchaRefresh((n) => n + 1);
            }}
          >
            <ArrowLeft size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: '4px' }} />
            Back to sign in
          </button>
        }
      >
        <form onSubmit={handleOtpSubmit} className="form-stack" noValidate>
          {deliveryNotice && <div className="alert alert-info">{deliveryNotice}</div>}
          {formError && <div className="alert alert-error">{formError}</div>}

          <OtpInput value={otp} onChange={setOtp} disabled={loading} error={errors.otp} />

          <button type="submit" className="btn btn-primary btn-block" disabled={loading}>
            {loading && <Loader2 size={16} className="spin" />}
            Verify &amp; sign in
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
      title="Sign in to TaskFlow"
      subtitle="Enter your credentials and verification code to continue."
      footer={
        <>
          Don&apos;t have an account? <Link to="/register">Create account</Link>
        </>
      }
    >
      <form onSubmit={handleCredentialsSubmit} className="form-stack" noValidate>
        {formError && <div className="alert alert-error">{formError}</div>}

        <div className="form-group">
          <label htmlFor="login-email" className="form-label">
            Email address
          </label>
          <input
            id="login-email"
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
          <div className="auth-meta-row">
            <label htmlFor="login-password" className="form-label">
              Password
            </label>
            <Link to="/forgot-password" style={{ fontSize: '12px', fontWeight: 600 }}>
              Forgot password?
            </Link>
          </div>
          <div className="input-with-action">
            <input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              className={`form-input ${errors.password ? 'is-error' : ''}`}
              placeholder="Enter your password"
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
          {errors.password && <span className="form-error">{errors.password}</span>}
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
          Continue to verification
        </button>
      </form>
    </AuthShell>
  );
}
