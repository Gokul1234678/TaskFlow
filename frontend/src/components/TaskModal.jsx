import { useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { useAuth } from '../hooks/useAuth.js';
import { getErrorMessage, getFieldErrors } from '../services/api.js';
import { toDateInputValue, validateTaskForm } from '../services/validation.js';

export default function TaskModal({
  open,
  task = null,
  users = [],
  onClose,
  onSubmit,
}) {
  const { user } = useAuth();
  const isEdit = Boolean(task);
  const isAdmin = user?.role === 'admin';
  const isCreator = isEdit ? String(task.createdBy?.id) === String(user?.id) : true;
  const statusOnlyMode = isEdit && !isAdmin && !isCreator;

  const [form, setForm] = useState({
    title: '',
    description: '',
    status: 'todo',
    priority: 'medium',
    dueDate: '',
    assignee: '',
  });
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (task) {
      setForm({
        title: task.title || '',
        description: task.description || '',
        status: task.status || 'todo',
        priority: task.priority || 'medium',
        dueDate: toDateInputValue(task.dueDate),
        assignee: task.assignee?.id || user?.id || '',
      });
    } else {
      setForm({
        title: '',
        description: '',
        status: 'todo',
        priority: 'medium',
        dueDate: '',
        assignee: user?.id || '',
      });
    }
    setErrors({});
    setServerError('');
  }, [open, task, user?.id]);

  if (!open) return null;

  const todayISO = new Date().toISOString().slice(0, 10);

  const handleChange = (field) => (e) => {
    const val = e.target.value;
    setForm((prev) => ({ ...prev, [field]: val }));
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: '' }));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setServerError('');

    if (statusOnlyMode) {
      setSubmitting(true);
      try {
        await onSubmit({ status: form.status });
      } catch (err) {
        setServerError(getErrorMessage(err, 'Could not update task status.'));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const validationErrors = validateTaskForm(form, !isEdit);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    const payload = {
      title: form.title.trim(),
      description: form.description.trim(),
      status: form.status,
      priority: form.priority,
      dueDate: form.dueDate || null,
    };

    if (isAdmin) {
      payload.assignee = form.assignee || user?.id;
    } else {
      payload.assignee = user?.id;
    }

    setSubmitting(true);
    try {
      await onSubmit(payload);
    } catch (err) {
      const apiFieldErrors = getFieldErrors(err);
      if (Object.keys(apiFieldErrors).length > 0) {
        setErrors(apiFieldErrors);
      }
      setServerError(getErrorMessage(err, 'Could not save task.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="task-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="modal-dialog">
        <div className="modal-header">
          <h2 id="task-modal-title" className="modal-title">
            {statusOnlyMode ? 'Update task status' : isEdit ? 'Edit task' : 'Create new task'}
          </h2>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close modal"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <div className="modal-body form-stack">
            {serverError && <div className="alert alert-error">{serverError}</div>}

            {statusOnlyMode && (
              <div className="alert alert-info">
                This task was created by another team member. As an assigned member, you can update its status.
              </div>
            )}

            <div className="form-group">
              <label htmlFor="task-title" className="form-label">
                Title
              </label>
              <input
                id="task-title"
                type="text"
                className={`form-input ${errors.title ? 'is-error' : ''}`}
                placeholder="e.g. Finalize Q4 release checklist"
                value={form.title}
                onChange={handleChange('title')}
                disabled={submitting || statusOnlyMode}
                maxLength={100}
              />
              {errors.title && <span className="form-error">{errors.title}</span>}
            </div>

            <div className="form-group">
              <label htmlFor="task-desc" className="form-label">
                Description
              </label>
              <textarea
                id="task-desc"
                className={`form-textarea ${errors.description ? 'is-error' : ''}`}
                placeholder="Add helpful context, acceptance criteria, or notes (optional)"
                value={form.description}
                onChange={handleChange('description')}
                disabled={submitting || statusOnlyMode}
                maxLength={1000}
              />
              <span className="form-hint tabular-nums">{form.description.length} / 1000 characters</span>
              {errors.description && <span className="form-error">{errors.description}</span>}
            </div>

            <div className="form-row">
              <div className="form-group">
                <label htmlFor="task-status" className="form-label">
                  Status
                </label>
                <select
                  id="task-status"
                  className="form-select"
                  value={form.status}
                  onChange={handleChange('status')}
                  disabled={submitting}
                >
                  <option value="todo">To Do</option>
                  <option value="in_progress">In Progress</option>
                  <option value="done">Completed</option>
                </select>
              </div>

              <div className="form-group">
                <label htmlFor="task-priority" className="form-label">
                  Priority
                </label>
                <select
                  id="task-priority"
                  className="form-select"
                  value={form.priority}
                  onChange={handleChange('priority')}
                  disabled={submitting || statusOnlyMode}
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                </select>
              </div>
            </div>

            <div className="form-row">
              <div className="form-group">
                <label htmlFor="task-due" className="form-label">
                  Due date
                </label>
                <input
                  id="task-due"
                  type="date"
                  className={`form-input ${errors.dueDate ? 'is-error' : ''}`}
                  value={form.dueDate}
                  min={!isEdit ? todayISO : undefined}
                  onChange={handleChange('dueDate')}
                  disabled={submitting || statusOnlyMode}
                />
                {errors.dueDate && <span className="form-error">{errors.dueDate}</span>}
              </div>

              <div className="form-group">
                <label htmlFor="task-assignee" className="form-label">
                  Assignee
                </label>
                {isAdmin ? (
                  <select
                    id="task-assignee"
                    className={`form-select ${errors.assignee ? 'is-error' : ''}`}
                    value={form.assignee}
                    onChange={handleChange('assignee')}
                    disabled={submitting}
                  >
                    {users.length === 0 ? (
                      <option value={user?.id}>{user?.name} (You)</option>
                    ) : (
                      users
                        .filter((u) => u.isVerified)
                        .map((member) => (
                          <option key={member.id} value={member.id}>
                            {member.name} ({member.role})
                          </option>
                        ))
                    )}
                  </select>
                ) : (
                  <input
                    id="task-assignee"
                    type="text"
                    className="form-input"
                    value={isEdit ? task.assignee?.name || user?.name : `${user?.name} (You)`}
                    disabled
                  />
                )}
                {errors.assignee && <span className="form-error">{errors.assignee}</span>}
              </div>
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting && <Loader2 size={15} className="spin" />}
              {statusOnlyMode ? 'Save status' : isEdit ? 'Save changes' : 'Create task'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
