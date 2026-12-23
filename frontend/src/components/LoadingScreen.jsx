import { Loader2 } from 'lucide-react';

export default function LoadingScreen({ message = 'Loading...' }) {
  return (
    <div className="loading-screen" role="status" aria-live="polite">
      <Loader2 size={24} className="spin" />
      <span>{message}</span>
    </div>
  );
}
