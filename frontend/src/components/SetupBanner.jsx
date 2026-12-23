import { AlertTriangle } from 'lucide-react';
import { useAuth } from '../hooks/useAuth.js';

export default function SetupBanner() {
  const { systemHealth } = useAuth();

  if (!systemHealth || systemHealth.databaseConnected) {
    return null;
  }

  const missingList =
    Array.isArray(systemHealth.missingEnv) && systemHealth.missingEnv.length > 0
      ? systemHealth.missingEnv.join(', ')
      : 'MONGO_URI';

  return (
    <div className="setup-banner" role="alert">
      <AlertTriangle size={16} aria-hidden="true" />
      <span>
        <strong>Setup required:</strong> MongoDB is not connected yet. Configure{' '}
        <span className="mono">{missingList}</span> in <span className="mono">backend/.env</span> or
        AI Studio Secrets, then restart the server.
      </span>
    </div>
  );
}
