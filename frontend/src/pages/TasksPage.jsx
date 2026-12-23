import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Eye,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth.js';
import { useDebounce } from '../hooks/useDebounce.js';
import { useTasks } from '../hooks/useTasks.js';
import { useToast } from '../context/ToastContext.jsx';
import api, { getErrorMessage } from '../services/api.js';
import { formatShortDate, getPriorityLabel, getStatusLabel } from '../services/validation.js';
import TaskModal from '../components/TaskModal.jsx';
import TaskDetailModal from '../components/TaskDetailModal.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';

const TaskRow = memo(function TaskRow({
  task,
  canEdit,
  canDelete,
  onView,
  onEdit,
  onDelete,
}) {
  return (
    <tr className={task.isOverdue ? 'row-overdue' : ''}>
      <td>
        <button type="button" className="task-title-btn" onClick={() => onView(task)}>
          {task.title}
        </button>
        {task.description && <div className="task-meta-sub">{task.description}</div>}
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
      <td>
        <div className="table-actions">
          <button
            type="button"
            className="icon-btn"
            aria-label={`View ${task.title}`}
            title="View details"
            onClick={() => onView(task)}
          >
            <Eye size={16} />
          </button>
          {canEdit && (
            <button
              type="button"
              className="icon-btn"
              aria-label={`Edit ${task.title}`}
              title="Edit task"
              onClick={() => onEdit(task)}
            >
              <Pencil size={16} />
            </button>
          )}
          {canDelete && (
            <button
              type="button"
              className="icon-btn"
              aria-label={`Delete ${task.title}`}
              title="Delete task"
              style={{ color: 'var(--color-danger)' }}
              onClick={() => onDelete(task)}
            >
              <Trash2 size={16} />
            </button>
          )}
        </div>
      </td>
    </tr>
  );
});

export default function TasksPage() {
  const { user, fetchNotifications } = useAuth();
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const urlSearch = searchParams.get('search') || '';
  const urlStatus = searchParams.get('status') || '';
  const urlPriority = searchParams.get('priority') || '';
  const urlSort = searchParams.get('sort') || 'createdAt_desc';
  const urlOverdueOnly = searchParams.get('overdueOnly') === 'true';
  const urlPage = Math.max(1, Number(searchParams.get('page')) || 1);

  const [searchInput, setSearchInput] = useState(urlSearch);
  const debouncedSearch = useDebounce(searchInput, 400);

  const [users, setUsers] = useState([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState(null);
  const [viewingTask, setViewingTask] = useState(null);
  const [deletingTask, setDeletingTask] = useState(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  // Sync external URL search changes (e.g. from Dashboard link) into input
  useEffect(() => {
    setSearchInput(urlSearch);
  }, [urlSearch]);

  const updateQueryParams = useCallback(
    (updates, resetPage = true) => {
      const next = new URLSearchParams(searchParams);
      for (const [key, value] of Object.entries(updates)) {
        if (value === '' || value === null || value === undefined || value === false) {
          next.delete(key);
        } else {
          next.set(key, String(value));
        }
      }
      if (resetPage) {
        next.delete('page');
      }
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams]
  );

  // Push debounced search value to URL query string (resets to page 1)
  useEffect(() => {
    if (debouncedSearch.trim() !== urlSearch) {
      updateQueryParams({ search: debouncedSearch.trim() }, true);
    }
  }, [debouncedSearch, urlSearch, updateQueryParams]);

  // Admins load team user list for task assignment
  useEffect(() => {
    if (user?.role !== 'admin') return;
    let active = true;
    api
      .get('/api/users')
      .then((res) => {
        if (active) setUsers(res.data?.data || []);
      })
      .catch(() => {
        // Assignment dropdown still gracefully falls back to self
      });
    return () => {
      active = false;
    };
  }, [user?.role]);

  const queryConfig = useMemo(
    () => ({
      page: urlPage,
      limit: 10,
      search: urlSearch,
      status: urlStatus,
      priority: urlPriority,
      sort: urlSort,
      overdueOnly: urlOverdueOnly,
    }),
    [urlPage, urlSearch, urlStatus, urlPriority, urlSort, urlOverdueOnly]
  );

  const { tasks, pagination, loading, error, refetch, createTask, updateTask, deleteTask } =
    useTasks(queryConfig);

  const canEditTask = useCallback(
    (task) => {
      if (!user || !task) return false;
      if (user.role === 'admin') return true;
      return (
        String(task.createdBy?.id) === String(user.id) ||
        String(task.assignee?.id) === String(user.id)
      );
    },
    [user]
  );

  const canDeleteTask = useCallback(
    (task) => {
      if (!user || !task) return false;
      if (user.role === 'admin') return true;
      return String(task.createdBy?.id) === String(user.id);
    },
    [user]
  );

  const handleOpenCreate = useCallback(() => {
    setEditingTask(null);
    setModalOpen(true);
  }, []);

  const handleOpenEdit = useCallback((task) => {
    setViewingTask(null);
    setEditingTask(task);
    setModalOpen(true);
  }, []);

  const handleOpenDelete = useCallback((task) => {
    setViewingTask(null);
    setDeletingTask(task);
  }, []);

  const handleSaveTask = async (payload) => {
    if (editingTask) {
      await updateTask(editingTask.id, payload);
      showToast('Task updated successfully.', 'success');
    } else {
      await createTask(payload);
      showToast('Task created successfully.', 'success');
    }
    setModalOpen(false);
    setEditingTask(null);
    refetch();
    fetchNotifications();
  };

  const handleConfirmDelete = async () => {
    if (!deletingTask) return;
    setDeleteLoading(true);
    try {
      await deleteTask(deletingTask.id);
      showToast('Task deleted.', 'success');
      setDeletingTask(null);
      refetch();
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not delete task.'), 'error');
    } finally {
      setDeleteLoading(false);
    }
  };

  const hasActiveFilters = Boolean(urlSearch || urlStatus || urlPriority || urlOverdueOnly);

  const clearFilters = () => {
    setSearchInput('');
    setSearchParams({}, { replace: true });
  };

  const rangeStart = pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.limit + 1;
  const rangeEnd = Math.min(pagination.total, pagination.page * pagination.limit);

  return (
    <div>
      <div className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">Tasks</h1>
          <p className="page-subtitle">
            Search, filter, assign, and track tasks across your team.
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={handleOpenCreate}>
          <Plus size={16} aria-hidden="true" />
          <span>New task</span>
        </button>
      </div>

      <section className="surface-card" aria-label="Task list">
        <div className="toolbar">
          <div className="search-box">
            <Search size={16} className="search-icon" aria-hidden="true" />
            <input
              type="search"
              className="form-input search-input"
              placeholder="Search tasks by title..."
              aria-label="Search tasks by title"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>

          <select
            className="form-select filter-select"
            aria-label="Filter by status"
            value={urlStatus}
            onChange={(e) => updateQueryParams({ status: e.target.value })}
          >
            <option value="">All statuses</option>
            <option value="todo">To Do</option>
            <option value="in_progress">In Progress</option>
            <option value="done">Completed</option>
          </select>

          <select
            className="form-select filter-select"
            aria-label="Filter by priority"
            value={urlPriority}
            onChange={(e) => updateQueryParams({ priority: e.target.value })}
          >
            <option value="">All priorities</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>

          <select
            className="form-select filter-select"
            aria-label="Sort tasks"
            value={urlSort}
            onChange={(e) => updateQueryParams({ sort: e.target.value }, false)}
          >
            <option value="createdAt_desc">Newest first</option>
            <option value="createdAt_asc">Oldest first</option>
            <option value="dueDate_asc">Due date (soonest)</option>
            <option value="dueDate_desc">Due date (latest)</option>
          </select>

          <button
            type="button"
            className={`overdue-toggle-btn ${urlOverdueOnly ? 'active' : ''}`}
            aria-pressed={urlOverdueOnly}
            onClick={() => updateQueryParams({ overdueOnly: !urlOverdueOnly })}
          >
            <AlertCircle size={15} aria-hidden="true" />
            <span>Overdue only</span>
          </button>

          {hasActiveFilters && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={clearFilters}>
              Clear filters
            </button>
          )}
        </div>

        {loading ? (
          <div aria-busy="true" aria-label="Loading tasks">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="skeleton-row">
                <div className="skeleton-bar" style={{ flex: 2 }} />
                <div className="skeleton-bar" style={{ flex: 1 }} />
                <div className="skeleton-bar" style={{ flex: 1 }} />
                <div className="skeleton-bar" style={{ flex: 1 }} />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="state-panel">
            <h2 className="state-title">Unable to load tasks</h2>
            <p className="state-desc">{error}</p>
            <button type="button" className="btn btn-secondary" onClick={refetch}>
              Try again
            </button>
          </div>
        ) : tasks.length === 0 ? (
          <div className="state-panel">
            <h2 className="state-title">No tasks found</h2>
            <p className="state-desc">
              {hasActiveFilters
                ? 'Try adjusting or clearing your search and filters.'
                : 'Create a new task to get started.'}
            </p>
            {hasActiveFilters ? (
              <button type="button" className="btn btn-secondary" onClick={clearFilters}>
                Clear filters
              </button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={handleOpenCreate}>
                <Plus size={16} aria-hidden="true" />
                <span>Create task</span>
              </button>
            )}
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
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {tasks.map((task) => (
                    <TaskRow
                      key={task.id}
                      task={task}
                      canEdit={canEditTask(task)}
                      canDelete={canDeleteTask(task)}
                      onView={setViewingTask}
                      onEdit={handleOpenEdit}
                      onDelete={handleOpenDelete}
                    />
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mobile-task-list">
              {tasks.map((task) => (
                <article
                  key={task.id}
                  className={`mobile-task-card ${task.isOverdue ? 'row-overdue' : ''}`}
                >
                  <button
                    type="button"
                    className="task-title-btn"
                    onClick={() => setViewingTask(task)}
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
                    <span>{task.assignee?.name || 'Unassigned'}</span>
                  </div>
                  <div className="mobile-task-meta">
                    <span className="mono">{formatShortDate(task.dueDate)}</span>
                    {task.isOverdue && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="overdue-label">Overdue</span>
                      </>
                    )}
                  </div>
                  <div className="mobile-task-actions">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setViewingTask(task)}
                    >
                      View
                    </button>
                    {canEditTask(task) && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => handleOpenEdit(task)}
                      >
                        Edit
                      </button>
                    )}
                    {canDeleteTask(task) && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ color: 'var(--color-danger)' }}
                        onClick={() => handleOpenDelete(task)}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>

            <div className="pagination-bar">
              <span className="pagination-info">
                Showing {rangeStart}–{rangeEnd} of {pagination.total} task
                {pagination.total === 1 ? '' : 's'}
              </span>
              <div className="pagination-controls">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={pagination.page <= 1}
                  onClick={() => updateQueryParams({ page: pagination.page - 1 }, false)}
                >
                  <ChevronLeft size={15} aria-hidden="true" />
                  <span>Previous</span>
                </button>
                <span className="pagination-page">
                  Page {pagination.page} of {pagination.totalPages}
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => updateQueryParams({ page: pagination.page + 1 }, false)}
                >
                  <span>Next</span>
                  <ChevronRight size={15} aria-hidden="true" />
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      <TaskModal
        open={modalOpen}
        task={editingTask}
        users={users}
        onClose={() => {
          setModalOpen(false);
          setEditingTask(null);
        }}
        onSubmit={handleSaveTask}
      />

      <TaskDetailModal
        open={Boolean(viewingTask)}
        task={viewingTask}
        canEdit={canEditTask(viewingTask)}
        canDelete={canDeleteTask(viewingTask)}
        onClose={() => setViewingTask(null)}
        onEdit={handleOpenEdit}
        onDelete={handleOpenDelete}
      />

      <ConfirmDialog
        open={Boolean(deletingTask)}
        title="Delete task"
        message={
          deletingTask
            ? `Are you sure you want to permanently delete "${deletingTask.title}"? This action cannot be undone.`
            : ''
        }
        confirmLabel="Delete task"
        loading={deleteLoading}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingTask(null)}
      />
    </div>
  );
}
