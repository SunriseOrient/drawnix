import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ApiRequestError } from '../api/client';
import type { CloudTranslator } from '../i18n';

export type LoginPageProps = {
  t: CloudTranslator;
  onSubmit: (username: string, password: string) => Promise<void>;
};

export const LoginPage = ({ t, onSubmit }: LoginPageProps) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const usernameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    usernameRef.current?.focus();
  }, []);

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
    <div className="cloud-page cloud-login-page">
      <div className="cloud-login-card">
        <img className="cloud-login-card__logo" src="/logo/logo_drawnix_h.svg" alt="Drawnix" />
        <h1 className="cloud-login-card__title">{t('auth.loginTitle')}</h1>
        <p className="cloud-login-card__subtitle">{t('login.subtitle')}</p>
        <form className="cloud-login-card__form" onSubmit={handleSubmit}>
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
            <div className="cloud-login-card__error" role="alert">
              {error}
            </div>
          ) : null}
          <button
            type="submit"
            className="cloud-button-primary cloud-login-card__submit"
            disabled={submitting || !username.trim() || !password}
            data-testid="cloud-login-submit"
          >
            {submitting ? t('auth.submitting') : t('auth.submit')}
          </button>
        </form>
      </div>
    </div>
  );
};
