import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Loader2, Plus } from 'lucide-react';
import { useAuth } from '../hooks/useAuth.js';
import { useToast } from '../context/ToastContext.jsx';
import api, { getErrorMessage } from '../services/api.js';
import { formatShortDate, getPriorityLabel, getStatusLabel } from '../services/validation.js';
import TaskModal from '../components/TaskModal.jsx';

export default function DashboardPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [stats, setStats] = useState({ total: 0, todo: 0, in_progress: 0, done: 0, overdue: 0 });
  const [recentTasks, setRecentTasks] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const requests = [
        api.get('/api/tasks/stats'),
        api.get('/api/tasks', { params: { page: 1, limit: 6, sort: 'createdAt_desc' } }),
      ];
      if (user?.role === 'admin') {
        requests.push(api.get('/api/users'));
      }
      const results = await Promise.all(requests);
      setStats(results[0].data?.data || { total: 0, todo: 0, in_progress: 0, done: 0, overdue: 0 });
      setRecentTasks(results[1].data?.data || []);
      if (results[2]) {
        setUsers(results[2].data?.data || []);
      }
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to load dashboard data.'));
    } finally {
      setLoading(false);
    }
  }, [user?.role]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleCreateTask = async (payload) => {
    await api.post('/api/tasks', payload);
    setCreateOpen(false);
    showToast('Task created successfully.', 'success');
    loadDashboard();
  };

  const donePct = stats.total > 0 ? Math.round((stats.done / stats.total) * 100) : 0;
  const progressPct = stats.total > 0 ? Math.round((stats.in_progress / stats.total) * 100) : 0;
  const todoPct = stats.total > 0 ? Math.max(0, 100 - donePct - progressPct) : 0;

  return (
    <div>
      <div className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">Dashboard</h1>
          <p className="page-subtitle">
            {user?.role === 'admin'
              ? 'Overview of all team tasks and deadlines.'
              : 'Overview of tasks assigned to or created by you.'}
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setCreateOpen(true)}>
          <Plus size={16} aria-hidden="true" />
          <span>New task</span>
        </button>
      </div>

      {error && (
        <div className="alert alert-error" style={{ marginBottom: '20px' }}>
          <span>{error}</span>
        </div>
      )}

      <section className="stats-grid" aria-label="Task statistics">
        <Link to="/tasks" className="stat-card">
          <span className="stat-label">Total tasks</span>
          <span className="stat-value">{loading ? '—' : stats.total}</span>
          <span className="stat-hint">All visible items</span>
        </Link>

        <Link to="/tasks?status=todo" className="stat-card">
          <span className="stat-label">To do</span>
          <span className="stat-value">{loading ? '—' : stats.todo}</span>
          <span className="stat-hint">Not started yet</span>
        </Link>

        <Link to="/tasks?status=in_progress" className="stat-card stat-card-accent">
          <span className="stat-label">In progress</span>
          <span className="stat-value">{loading ? '—' : stats.in_progress}</span>
          <span className="stat-hint">Actively underway</span>
        </Link>

        <Link to="/tasks?status=done" className="stat-card stat-card-success">
          <span className="stat-label">Completed</span>
          <span className="stat-value">{loading ? '—' : stats.done}</span>
          <span className="stat-hint">{loading ? '' : `${donePct}% of total`}</span>
        </Link>

        <Link to="/tasks?overdueOnly=true" className="stat-card stat-card-danger">
          <span className="stat-label">Overdue</span>
          <span className="stat-value">{loading ? '—' : stats.overdue}</span>
          <span className="stat-hint">Past due date</span>
        </Link>
      </section>

      {stats.total > 0 && !loading && (
        <section className="surface-card completion-strip" aria-label="Completion breakdown">
          <div className="completion-meta">
            <strong>Completion progress</strong>
            <span className="mono">{donePct}% completed</span>
          </div>
          <div className="progress-track" role="progressbar" aria-valuenow={donePct} aria-valuemin={0} aria-valuemax={100}>
            <div className="progress-segment-done" style={{ width: `${donePct}%` }} />
            <div className="progress-segment-progress" style={{ width: `${progressPct}%` }} />
            <div className="progress-segment-todo" style={{ width: `${todoPct}%` }} />
          </div>
          <div className="completion-legend">
            <span>Completed: {stats.done}</span>
            <span aria-hidden="true">·</span>
            <span>In Progress: {stats.in_progress}</span>
            <span aria-hidden="true">·</span>
            <span>To Do: {stats.todo}</span>
          </div>
        </section>
      )}

      <section className="surface-card" aria-label="Recent tasks">
        <div className="section-header">
          <h2 className="section-title">Recent tasks</h2>
          <Link to="/tasks" className="btn-link" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            View all tasks <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>

        {loading ? (
          <div className="loading-inline">
            <Loader2 size={18} className="spin" />
            <span>Loading recent tasks...</span>
          </div>
        ) : recentTasks.length === 0 ? (
          <div className="state-panel">
            <h3 className="state-title">No tasks found</h3>
            <p className="state-desc">
              Create your first task to start tracking progress and team assignments.
            </p>
            <button type="button" className="btn btn-primary" onClick={() => setCreateOpen(true)}>
              <Plus size={16} aria-hidden="true" />
              <span>Create first task</span>
            </button>
          </div>
        ) : (
          <>
            <div className="table-wrap desktop-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Title</th>
                    <th>Status</th>
                    <th>Priority</th>
                    <th>Assignee</th>
                    <th>Due date</th>
                  </tr>
                </thead>
                <tbody>
                  {recentTasks.map((task) => (
                    <tr key={task.id} className={task.isOverdue ? 'row-overdue' : ''}>
                      <td>
                        <button
                          type="button"
                          className="task-title-btn"
                          onClick={() => navigate(`/tasks?search=${encodeURIComponent(task.title)}`)}
                        >
                          {task.title}
                        </button>
                      </td>
                      <td>
                        <span className={`status-text status-${task.status}`}>
                          {getStatusLabel(task.status)}
                        </span>
                      </td>
                      <td>
                        <span className={`priority-text priority-${task.priority}`}>
                          {getPriorityLabel(task.priority)}
                        </span>
                      </td>
                      <td>{task.assignee?.name || 'Unassigned'}</td>
                      <td>
                        <div className="due-cell">
                          <span className="mono">{formatShortDate(task.dueDate)}</span>
                          {task.isOverdue && <span className="overdue-label">Overdue</span>}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mobile-task-list">
              {recentTasks.map((task) => (
                <div
                  key={task.id}
                  className={`mobile-task-card ${task.isOverdue ? 'row-overdue' : ''}`}
                >
                  <button
                    type="button"
                    className="task-title-btn"
                    onClick={() => navigate(`/tasks?search=${encodeURIComponent(task.title)}`)}
                  >
                    {task.title}
                  </button>
                  <div className="mobile-task-meta">
                    <span className={`status-text status-${task.status}`}>
                      {getStatusLabel(task.status)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className={`priority-text priority-${task.priority}`}>
                      {getPriorityLabel(task.priority)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="mono">{formatShortDate(task.dueDate)}</span>
                    {task.isOverdue && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="overdue-label">Overdue</span>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      <TaskModal
        open={createOpen}
        task={null}
        users={users}
        onClose={() => setCreateOpen(false)}
        onSubmit={handleCreateTask}
      />
    </div>
  );
}
