import { useCallback, useEffect, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import api, { getErrorMessage } from '../services/api.js';

export default function CaptchaField({
  value,
  onChange,
  onCaptchaIdChange,
  refreshSignal,
  error,
  disabled = false,
}) {
  const [svg, setSvg] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const loadCaptcha = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await api.get('/api/auth/captcha');
      const data = res.data?.data;
      if (data?.captchaId && data?.svg) {
        setSvg(data.svg);
        onCaptchaIdChange(data.captchaId);
        onChange('');
      } else {
        setLoadError('Unable to load CAPTCHA image.');
      }
    } catch (err) {
      setSvg('');
      onCaptchaIdChange('');
      setLoadError(getErrorMessage(err, 'CAPTCHA unavailable. Check database connection.'));
    } finally {
      setLoading(false);
    }
  }, [onCaptchaIdChange, onChange]);

  useEffect(() => {
    loadCaptcha();
  }, [refreshSignal]); // eslint-disable-line react-hooks/exhaustive-deps

  const imageDataUri = svg ? `data:image/svg+xml;utf8,${encodeURIComponent(svg)}` : '';

  return (
    <div className="form-group">
      <label htmlFor="captcha-input" className="form-label">
        Security verification (CAPTCHA)
      </label>
      <div className="captcha-row">
        <div className="captcha-frame" aria-live="polite">
          {loading ? (
            <span className="captcha-placeholder">
              <Loader2 size={16} className="spin" /> Loading...
            </span>
          ) : imageDataUri ? (
            <img src={imageDataUri} alt="Enter the characters displayed in this verification image" />
          ) : (
            <span className="captcha-placeholder">{loadError || 'Unavailable'}</span>
          )}
        </div>
        <button
          type="button"
          className="captcha-refresh-btn"
          onClick={loadCaptcha}
          disabled={loading || disabled}
          title="Refresh CAPTCHA"
          aria-label="Refresh CAPTCHA image"
        >
          <RefreshCw size={18} className={loading ? 'spin' : ''} />
        </button>
      </div>
      <input
        id="captcha-input"
        type="text"
        className={`form-input mono ${error ? 'is-error' : ''}`}
        placeholder="Type the 6 characters above"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        disabled={disabled}
      />
      {error ? (
        <span className="form-error">{error}</span>
      ) : (
        <span className="form-hint">Expires in 2 minutes · Case-insensitive · Single use</span>
      )}
    </div>
  );
}
