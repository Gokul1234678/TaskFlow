import { X } from 'lucide-react';
import { formatShortDate, getPriorityLabel, getStatusLabel } from '../services/validation.js';

export default function TaskDetailModal({
  open,
  task,
  canEdit,
  canDelete,
  onClose,
  onEdit,
  onDelete,
}) {
  if (!open || !task) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="task-detail-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-dialog">
        <div className="modal-header">
          <h2 id="task-detail-title" className="modal-title">
            Task details
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close modal">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <h3 style={{ fontSize: '20px', fontWeight: 700, marginBottom: '6px' }}>{task.title}</h3>
          {task.isOverdue && (
            <span className="overdue-label">Overdue — past due date</span>
          )}

          <div className="detail-grid">
            <div className="detail-item">
              <span className="detail-label">Status</span>
              <span className={`status-text status-${task.status}`}>
                {getStatusLabel(task.status)}
              </span>
            </div>
            <div className="detail-item">
              <span className="detail-label">Priority</span>
              <span className={`priority-text priority-${task.priority}`}>
                {getPriorityLabel(task.priority)}
              </span>
            </div>
            <div className="detail-item">
              <span className="detail-label">Assignee</span>
              <span className="detail-value">
                {task.assignee?.name || 'Unassigned'}
                {task.assignee?.email ? ` (${task.assignee.email})` : ''}
              </span>
            </div>
            <div className="detail-item">
              <span className="detail-label">Created by</span>
              <span className="detail-value">{task.createdBy?.name || 'Unknown'}</span>
            </div>
            <div className="detail-item">
              <span className="detail-label">Due date</span>
              <span className="detail-value mono">{formatShortDate(task.dueDate)}</span>
            </div>
            <div className="detail-item">
              <span className="detail-label">Last updated</span>
              <span className="detail-value mono">{formatShortDate(task.updatedAt)}</span>
            </div>
          </div>

          <div className="detail-item">
            <span className="detail-label">Description</span>
            <p className="detail-description">
              {task.description || 'No description provided for this task.'}
            </p>
          </div>
        </div>

        <div className="modal-footer">
          {canDelete && (
            <button type="button" className="btn btn-secondary" onClick={() => onDelete(task)}>
              Delete
            </button>
          )}
          {canEdit && (
            <button type="button" className="btn btn-primary" onClick={() => onEdit(task)}>
              Edit task
            </button>
          )}
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
