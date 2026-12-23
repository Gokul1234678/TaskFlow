import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, LogOut } from 'lucide-react';
import { useAuth } from '../hooks/useAuth.js';
import { useToast } from '../context/ToastContext.jsx';
import api, { getErrorMessage, getFieldErrors } from '../services/api.js';
import { formatShortDate, isPasswordStrong } from '../services/validation.js';
import PasswordChecklist from '../components/PasswordChecklist.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';

export default function ProfilePage() {
  const { user, updateUser, logoutAllDevices } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [name, setName] = useState(user?.name || '');
  const [nameError, setNameError] = useState('');
  const [nameFeedback, setNameFeedback] = useState('');
  const [savingName, setSavingName] = useState(false);

  const [passwords, setPasswords] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [passErrors, setPassErrors] = useState({});
  const [passMessage, setPassMessage] = useState('');
  const [passServerError, setPassServerError] = useState('');
  const [savingPass, setSavingPass] = useState(false);

  const [confirmLogoutAll, setConfirmLogoutAll] = useState(false);
  const [loggingOutAll, setLoggingOutAll] = useState(false);

  const handleSaveName = async (e) => {
    e.preventDefault();
    setNameError('');
    setNameFeedback('');

    const trimmed = name.trim();
    if (trimmed.length < 2 || trimmed.length > 80) {
      setNameError('Name must be between 2 and 80 characters.');
      return;
    }

    setSavingName(true);
    try {
      const res = await api.patch('/api/users/me', { name: trimmed });
      if (res.data?.data) {
        updateUser(res.data.data);
        setName(res.data.data.name);
      }
      setNameFeedback('Your profile name has been updated.');
      showToast('Profile updated.', 'success');
    } catch (err) {
      setNameError(getErrorMessage(err, 'Could not update profile name.'));
    } finally {
      setSavingName(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPassErrors({});
    setPassMessage('');
    setPassServerError('');

    const nextErrors = {};
    if (!passwords.currentPassword) {
      nextErrors.currentPassword = 'Enter your current password.';
    }
    if (!isPasswordStrong(passwords.newPassword)) {
      nextErrors.newPassword = 'Password must meet all security requirements.';
    }
    if (passwords.confirmPassword !== passwords.newPassword) {
      nextErrors.confirmPassword = 'New passwords do not match.';
    }
    if (Object.keys(nextErrors).length > 0) {
      setPassErrors(nextErrors);
      return;
    }

    setSavingPass(true);
    try {
      const res = await api.patch('/api/users/me/password', passwords);
      const revoked = res.data?.data?.revokedSessions ?? 0;
      setPasswords({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setPassMessage(
        revoked > 0
          ? `Password updated. ${revoked} other active session${revoked === 1 ? ' was' : 's were'} signed out.`
          : 'Password updated. All other active sessions have been revoked.'
      );
      showToast('Password changed successfully.', 'success');
    } catch (err) {
      const fieldErrs = getFieldErrors(err);
      if (Object.keys(fieldErrs).length > 0) setPassErrors(fieldErrs);
      setPassServerError(getErrorMessage(err, 'Could not change password.'));
    } finally {
      setSavingPass(false);
    }
  };

  const handleLogoutAll = async () => {
    setLoggingOutAll(true);
    try {
      await logoutAllDevices();
      showToast('Signed out from all devices.', 'info');
      navigate('/login', { replace: true });
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not revoke all sessions.'), 'error');
      setConfirmLogoutAll(false);
    } finally {
      setLoggingOutAll(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">Profile &amp; Security</h1>
          <p className="page-subtitle">Manage your display name, password, and active sessions.</p>
        </div>
      </div>

      <div className="profile-grid">
        <section className="surface-card profile-card" aria-label="Account profile">
          <div className="profile-card-header">
            <h2 className="profile-card-title">Personal details</h2>
            <p className="profile-card-desc">Update how your name appears to teammates.</p>
          </div>

          <div>
            <div className="profile-info-row">
              <span style={{ color: 'var(--color-text-muted)' }}>Email</span>
              <span className="mono">{user?.email}</span>
            </div>
            <div className="profile-info-row">
              <span style={{ color: 'var(--color-text-muted)' }}>Role</span>
              <span style={{ fontWeight: 600 }}>
                {user?.role === 'admin' ? 'Administrator' : 'Team Member'}
              </span>
            </div>
            <div className="profile-info-row">
              <span style={{ color: 'var(--color-text-muted)' }}>Member since</span>
              <span className="mono">{formatShortDate(user?.createdAt)}</span>
            </div>
          </div>

          <form onSubmit={handleSaveName} className="form-stack" noValidate>
            {nameFeedback && <div className="alert alert-success">{nameFeedback}</div>}

            <div className="form-group">
              <label htmlFor="profile-name" className="form-label">
                Full name
              </label>
              <input
                id="profile-name"
                type="text"
                className={`form-input ${nameError ? 'is-error' : ''}`}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (nameError) setNameError('');
                }}
                disabled={savingName}
                maxLength={80}
              />
              {nameError && <span className="form-error">{nameError}</span>}
            </div>

            <div>
              <button type="submit" className="btn btn-primary" disabled={savingName}>
                {savingName && <Loader2 size={15} className="spin" />}
                Save name
              </button>
            </div>
          </form>
        </section>

        <section className="surface-card profile-card" aria-label="Change password">
          <div className="profile-card-header">
            <h2 className="profile-card-title">Change password</h2>
            <p className="profile-card-desc">
              Updating your password revokes all other signed-in sessions.
            </p>
          </div>

          <form onSubmit={handleChangePassword} className="form-stack" noValidate>
            {passMessage && <div className="alert alert-success">{passMessage}</div>}
            {passServerError && <div className="alert alert-error">{passServerError}</div>}

            <div className="form-group">
              <label htmlFor="cur-pass" className="form-label">
                Current password
              </label>
              <input
                id="cur-pass"
                type="password"
                autoComplete="current-password"
                className={`form-input ${passErrors.currentPassword ? 'is-error' : ''}`}
                value={passwords.currentPassword}
                onChange={(e) => {
                  setPasswords((prev) => ({ ...prev, currentPassword: e.target.value }));
                  if (passErrors.currentPassword) {
                    setPassErrors((prev) => ({ ...prev, currentPassword: '' }));
                  }
                }}
                disabled={savingPass}
              />
              {passErrors.currentPassword && (
                <span className="form-error">{passErrors.currentPassword}</span>
              )}
            </div>

            <div className="form-group">
              <label htmlFor="new-pass" className="form-label">
                New password
              </label>
              <input
                id="new-pass"
                type="password"
                autoComplete="new-password"
                className={`form-input ${passErrors.newPassword ? 'is-error' : ''}`}
                value={passwords.newPassword}
                onChange={(e) => {
                  setPasswords((prev) => ({ ...prev, newPassword: e.target.value }));
                  if (passErrors.newPassword) {
                    setPassErrors((prev) => ({ ...prev, newPassword: '' }));
                  }
                }}
                disabled={savingPass}
              />
              <PasswordChecklist password={passwords.newPassword} />
              {passErrors.newPassword && (
                <span className="form-error">{passErrors.newPassword}</span>
              )}
            </div>

            <div className="form-group">
              <label htmlFor="confirm-new-pass" className="form-label">
                Confirm new password
              </label>
              <input
                id="confirm-new-pass"
                type="password"
                autoComplete="new-password"
                className={`form-input ${passErrors.confirmPassword ? 'is-error' : ''}`}
                value={passwords.confirmPassword}
                onChange={(e) => {
                  setPasswords((prev) => ({ ...prev, confirmPassword: e.target.value }));
                  if (passErrors.confirmPassword) {
                    setPassErrors((prev) => ({ ...prev, confirmPassword: '' }));
                  }
                }}
                disabled={savingPass}
              />
              {passErrors.confirmPassword && (
                <span className="form-error">{passErrors.confirmPassword}</span>
              )}
            </div>

            <div>
              <button type="submit" className="btn btn-dark" disabled={savingPass}>
                {savingPass && <Loader2 size={15} className="spin" />}
                Update password
              </button>
            </div>
          </form>
        </section>
      </div>

      <section className="surface-card security-sessions-bar" aria-label="Active sessions">
        <div>
          <h2 className="section-title">Sign out everywhere</h2>
          <p className="page-subtitle">
            Revoke every active refresh token for your account across all browsers and devices.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => setConfirmLogoutAll(true)}
        >
          <LogOut size={15} aria-hidden="true" />
          <span>Log out from all devices</span>
        </button>
      </section>

      <ConfirmDialog
        open={confirmLogoutAll}
        title="Log out from all devices"
        message="This will revoke all active sessions, including this browser. You will need to sign in again with your password and a new email OTP."
        confirmLabel="Revoke all sessions"
        loading={loggingOutAll}
        onConfirm={handleLogoutAll}
        onCancel={() => setConfirmLogoutAll(false)}
      />
    </div>
  );
}
