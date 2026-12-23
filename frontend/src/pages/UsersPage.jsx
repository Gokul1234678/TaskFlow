import { useEffect, useMemo, useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import api, { getErrorMessage } from '../services/api.js';
import { formatShortDate } from '../services/validation.js';

export default function UsersPage() {
  const [users, setUsers] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const res = await api.get('/api/users');
        if (active) setUsers(res.data?.data || []);
      } catch (err) {
        if (active) setError(getErrorMessage(err, 'Unable to load team members.'));
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        (u.name || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.role || '').toLowerCase().includes(q)
    );
  }, [users, search]);

  return (
    <div>
      <div className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">Team Members</h1>
          <p className="page-subtitle">
            Administrator directory of registered TaskFlow accounts.
          </p>
        </div>
      </div>

      <section className="surface-card" aria-label="Team members list">
        <div className="toolbar">
          <div className="search-box">
            <Search size={16} className="search-icon" aria-hidden="true" />
            <input
              type="search"
              className="form-input search-input"
              placeholder="Filter members by name or email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <span className="pagination-info">{filteredUsers.length} account(s)</span>
        </div>

        {loading ? (
          <div className="loading-inline">
            <Loader2 size={18} className="spin" />
            <span>Loading team members...</span>
          </div>
        ) : error ? (
          <div className="state-panel">
            <h2 className="state-title">Unable to load users</h2>
            <p className="state-desc">{error}</p>
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="state-panel">
            <h2 className="state-title">No team members found</h2>
            <p className="state-desc">No accounts match your search.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Verification</th>
                  <th>Joined</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((member) => (
                  <tr key={member.id}>
                    <td style={{ fontWeight: 600, color: 'var(--color-text-primary)' }}>
                      {member.name}
                    </td>
                    <td className="mono" style={{ fontSize: '13px' }}>
                      {member.email}
                    </td>
                    <td>{member.role === 'admin' ? 'Administrator' : 'Member'}</td>
                    <td>
                      <span
                        className={`status-text ${
                          member.isVerified ? 'status-done' : 'status-todo'
                        }`}
                      >
                        {member.isVerified ? 'Verified' : 'Pending OTP'}
                      </span>
                    </td>
                    <td className="mono">{formatShortDate(member.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
