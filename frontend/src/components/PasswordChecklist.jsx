import { Check, Circle } from 'lucide-react';
import { evaluatePasswordRules } from '../services/validation.js';

export default function PasswordChecklist({ password }) {
  const rules = evaluatePasswordRules(password);
  const items = [
    { key: 'minLength', label: '8+ characters', met: rules.minLength },
    { key: 'uppercase', label: 'Uppercase letter', met: rules.uppercase },
    { key: 'lowercase', label: 'Lowercase letter', met: rules.lowercase },
    { key: 'number', label: 'One number', met: rules.number },
    { key: 'special', label: 'Special character', met: rules.special },
  ];

  return (
    <div className="password-rules" aria-label="Password requirements">
      {items.map((item) => (
        <span key={item.key} className={`password-rule ${item.met ? 'met' : ''}`}>
          {item.met ? <Check size={13} aria-hidden="true" /> : <Circle size={10} aria-hidden="true" />}
          {item.label}
        </span>
      ))}
    </div>
  );
}
