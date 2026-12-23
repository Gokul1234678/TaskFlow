export const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,128}$/;
export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function evaluatePasswordRules(password = '') {
  return {
    minLength: password.length >= 8,
    uppercase: /[A-Z]/.test(password),
    lowercase: /[a-z]/.test(password),
    number: /\d/.test(password),
    special: /[^A-Za-z0-9]/.test(password),
  };
}

export function isPasswordStrong(password = '') {
  return PASSWORD_REGEX.test(password);
}

export function validateRegistration({ name, email, password, confirmPassword, captchaAnswer }) {
  const errors = {};
  const trimmedName = (name || '').trim();
  const trimmedEmail = (email || '').trim();

  if (trimmedName.length < 2 || trimmedName.length > 80) {
    errors.name = 'Name must be between 2 and 80 characters.';
  }
  if (!EMAIL_REGEX.test(trimmedEmail)) {
    errors.email = 'Enter a valid email address.';
  }
  if (!isPasswordStrong(password || '')) {
    errors.password = 'Password must be 8+ chars with uppercase, lowercase, number, and symbol.';
  }
  if (confirmPassword !== password) {
    errors.confirmPassword = 'Passwords do not match.';
  }
  if (!(captchaAnswer || '').trim()) {
    errors.captchaAnswer = 'Enter the CAPTCHA characters shown above.';
  }
  return errors;
}

export function validateLogin({ email, password, captchaAnswer }) {
  const errors = {};
  if (!EMAIL_REGEX.test((email || '').trim())) {
    errors.email = 'Enter a valid email address.';
  }
  if (!password) {
    errors.password = 'Password is required.';
  }
  if (!(captchaAnswer || '').trim()) {
    errors.captchaAnswer = 'Enter the CAPTCHA characters shown above.';
  }
  return errors;
}

export function validateTaskForm({ title, description, dueDate }, isCreate = false) {
  const errors = {};
  const trimmedTitle = (title || '').trim();

  if (trimmedTitle.length < 3 || trimmedTitle.length > 100) {
    errors.title = 'Title must be between 3 and 100 characters.';
  }
  if ((description || '').length > 1000) {
    errors.description = 'Description cannot exceed 1000 characters.';
  }
  if (isCreate && dueDate) {
    const selected = new Date(`${dueDate}T00:00:00Z`);
    const now = new Date();
    const todayUTC = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    if (Number.isNaN(selected.getTime()) || selected < todayUTC) {
      errors.dueDate = 'Due date cannot be in the past.';
    }
  }
  return errors;
}

export function formatShortDate(dateValue) {
  if (!dateValue) return 'No due date';
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return 'No due date';
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function toDateInputValue(dateValue) {
  if (!dateValue) return '';
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
}

export function formatRelativeTime(dateValue) {
  if (!dateValue) return '';
  const diffSec = Math.floor((Date.now() - new Date(dateValue).getTime()) / 1000);
  if (diffSec < 45) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
  return new Date(dateValue).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

export function getStatusLabel(status) {
  if (status === 'todo') return 'To Do';
  if (status === 'in_progress') return 'In Progress';
  if (status === 'done') return 'Completed';
  return status || 'To Do';
}

export function getPriorityLabel(priority) {
  if (priority === 'high') return 'High';
  if (priority === 'medium') return 'Medium';
  if (priority === 'low') return 'Low';
  return priority || 'Medium';
}
