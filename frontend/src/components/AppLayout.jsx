import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  CheckSquare,
  ChevronDown,
  LayoutDashboard,
  LogOut,
  Menu,
  User,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth.js';
import NotificationBell from './NotificationBell.jsx';
import SetupBanner from './SetupBanner.jsx';

const ROUTE_TITLES = {
  '/dashboard': 'Dashboard',
  '/tasks': 'Tasks',
  '/users': 'Team Members',
  '/profile': 'Profile',
};

function getInitials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function AppLayout() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const profileRef = useRef(null);

  const pageTitle = ROUTE_TITLES[location.pathname] || 'Workspace';

  useEffect(() => {
    setSidebarOpen(false);
    setMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const handleOutside = (e) => {
      if (profileRef.current && !profileRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setSidebarOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  const handleLogout = async () => {
    setMenuOpen(false);
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="app-shell">
      <div
        className={`sidebar-overlay ${sidebarOpen ? 'open' : ''}`}
        onClick={() => setSidebarOpen(false)}
        aria-hidden="true"
      />

      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`} aria-label="Main navigation">
        <div className="sidebar-brand">
          <NavLink to="/dashboard" className="brand-mark">
            <span className="brand-mark-icon" aria-hidden="true">
              <CheckSquare size={16} />
            </span>
            <span>TaskFlow</span>
          </NavLink>
          <button
            type="button"
            className="sidebar-close-btn"
            aria-label="Close navigation menu"
            onClick={() => setSidebarOpen(false)}
          >
            <X size={18} />
          </button>
        </div>

        <nav className="sidebar-nav">
          <span className="sidebar-section-label">Workspace</span>
          <NavLink
            to="/dashboard"
            className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
          >
            <LayoutDashboard size={18} aria-hidden="true" />
            <span>Dashboard</span>
          </NavLink>
          <NavLink
            to="/tasks"
            className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
          >
            <CheckSquare size={18} aria-hidden="true" />
            <span>Tasks</span>
          </NavLink>

          {user?.role === 'admin' && (
            <>
              <span className="sidebar-section-label">Administration</span>
              <NavLink
                to="/users"
                className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
              >
                <Users size={18} aria-hidden="true" />
                <span>Team Members</span>
              </NavLink>
            </>
          )}

          <span className="sidebar-section-label">Account</span>
          <NavLink
            to="/profile"
            className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
          >
            <User size={18} aria-hidden="true" />
            <span>Profile</span>
          </NavLink>
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-user-meta">
            <span className="sidebar-user-name">{user?.name}</span>
            <span className="sidebar-user-role">
              {user?.role === 'admin' ? 'Administrator' : 'Team Member'}
            </span>
          </div>
          <button type="button" className="btn btn-secondary btn-sm btn-block" onClick={handleLogout}>
            <LogOut size={15} aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      <div className="app-main">
        <SetupBanner />

        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="mobile-menu-btn"
              aria-label="Open navigation menu"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu size={19} />
            </button>
            <div className="breadcrumb" aria-label="Breadcrumb">
              <span className="breadcrumb-root">TaskFlow</span>
              <span className="breadcrumb-sep" aria-hidden="true">
                /
              </span>
              <span className="breadcrumb-current">{pageTitle}</span>
            </div>
          </div>

          <div className="topbar-actions">
            <NotificationBell />

            <div className="popover-anchor" ref={profileRef}>
              <button
                type="button"
                className="profile-trigger"
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                onClick={() => setMenuOpen((prev) => !prev)}
              >
                <span className="avatar-circle" aria-hidden="true">
                  {getInitials(user?.name)}
                </span>
                <span className="profile-trigger-name">{user?.name}</span>
                <ChevronDown size={15} aria-hidden="true" />
              </button>

              {menuOpen && (
                <div className="dropdown-panel profile-menu" role="menu">
                  <div className="profile-menu-header">
                    <div className="profile-menu-name">{user?.name}</div>
                    <div className="profile-menu-email">{user?.email}</div>
                  </div>
                  <button
                    type="button"
                    className="profile-menu-item"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      navigate('/profile');
                    }}
                  >
                    <User size={15} aria-hidden="true" />
                    <span>Profile &amp; security</span>
                  </button>
                  <button
                    type="button"
                    className="profile-menu-item danger"
                    role="menuitem"
                    onClick={handleLogout}
                  >
                    <LogOut size={15} aria-hidden="true" />
                    <span>Sign out</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="main-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
