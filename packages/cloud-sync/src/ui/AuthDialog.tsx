import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ApiRequestError } from '../api/client';
import type { CloudTranslator } from '../i18n';
import { CloseIcon } from './icons';

export type AuthDialogProps = {
  open: boolean;
  t: CloudTranslator;
  onClose: () => void;
  onSubmit: (username: string, password: string) => Promise<void>;
};

export const AuthDialog = ({ open, t, onClose, onSubmit }: AuthDialogProps) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const usernameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setError(null);
      setPassword('');
      setSubmitting(false);
      const timer = setTimeout(() => usernameRef.current?.focus(), 0);
      return () => clearTimeout(timer);
    }
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, submitting]);

  if (!open) {
    return null;
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmedUsername = username.trim();
    if (!trimmedUsername || !password || submitting) {
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit(trimmedUsername, password);
      setPassword('');
    } catch (err) {
      if (err instanceof ApiRequestError) {
        if (err.code === 'AUTH_INVALID_CREDENTIALS') {
          setError(t('auth.invalid'));
        } else if (err.code === 'RATE_LIMITED') {
          setError(t('auth.rateLimited'));
        } else {
          setError(t('auth.networkError'));
        }
      } else {
        setError(t('auth.networkError'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="cloud-dialog-overlay" onMouseDown={onClose}>
      <div
        className="cloud-dialog cloud-auth"
        role="dialog"
        aria-modal="true"
        aria-label={t('auth.loginTitle')}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="cloud-dialog__header">
          <h2 className="cloud-dialog__title">{t('auth.loginTitle')}</h2>
          <button
            type="button"
            className="cloud-icon-button"
            onClick={onClose}
            aria-label={t('auth.close')}
            title={t('auth.close')}
          >
            <CloseIcon />
          </button>
        </div>
        <form className="cloud-auth__form" onSubmit={handleSubmit}>
          <label className="cloud-field">
            <span className="cloud-field__label">{t('auth.username')}</span>
            <input
              ref={usernameRef}
              className="cloud-input"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              disabled={submitting}
              data-testid="cloud-login-username"
            />
          </label>
          <label className="cloud-field">
            <span className="cloud-field__label">{t('auth.password')}</span>
            <input
              className="cloud-input"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={submitting}
              data-testid="cloud-login-password"
            />
          </label>
          {error ? (
            <div className="cloud-auth__error" role="alert">
              {error}
            </div>
          ) : null}
          <div className="cloud-auth__actions">
            <button
              type="button"
              className="cloud-text-button"
              onClick={onClose}
              disabled={submitting}
            >
              {t('files.cancel')}
            </button>
            <button
              type="submit"
              className="cloud-primary-button"
              disabled={submitting || !username.trim() || !password}
              data-testid="cloud-login-submit"
            >
              {submitting ? t('auth.submitting') : t('auth.submit')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
