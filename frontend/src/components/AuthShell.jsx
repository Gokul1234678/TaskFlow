import { CheckSquare } from 'lucide-react';
import SetupBanner from './SetupBanner.jsx';

export default function AuthShell({ title, subtitle, children, footer }) {
  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <SetupBanner />
      <div className="auth-page" style={{ flex: 1 }}>
        <aside className="auth-aside" aria-label="TaskFlow overview">
          <div className="auth-aside-brand">
            <span className="auth-aside-brand-icon" aria-hidden="true">
              <CheckSquare size={18} />
            </span>
            <span>TaskFlow</span>
          </div>

          <div className="auth-aside-body">
            <h1 className="auth-aside-title">Team task management built on verified sessions.</h1>
            <p className="auth-aside-copy">
              Assign work across your team, track completion progress, and keep every account protected with two-step email verification and rotating sessions.
            </p>
            <ul className="auth-feature-list">
              <li>
                <span className="auth-feature-num">01</span>
                <span>Server-validated CAPTCHA and 6-digit email OTP for registration and sign-in.</span>
              </li>
              <li>
                <span className="auth-feature-num">02</span>
                <span>Short-lived in-memory access tokens paired with rotating HTTP-only refresh cookies.</span>
              </li>
              <li>
                <span className="auth-feature-num">03</span>
                <span>Role-based permissions separating administrator oversight from member workflows.</span>
              </li>
            </ul>
          </div>

          <div className="auth-aside-footer">TaskFlow · Team Workspace</div>
        </aside>

        <main className="auth-main">
          <div className="auth-card">
            <div className="auth-card-mobile-brand">
              <span className="brand-mark-icon" aria-hidden="true">
                <CheckSquare size={16} />
              </span>
              <span>TaskFlow</span>
            </div>

            <div className="auth-header">
              <h2 className="auth-title">{title}</h2>
              <p className="auth-subtitle">{subtitle}</p>
            </div>

            {children}

            {footer && <div className="auth-footer">{footer}</div>}
          </div>
        </main>
      </div>
    </div>
  );
}
