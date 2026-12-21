import { useEffect, useRef, useState } from 'react';
import type { RemoteSession, RemoteUser } from '../api/types';
import type { CloudLanguage, CloudTranslator } from '../i18n';
import { UserIcon } from './icons';

export type AccountMenuProps = {
  user: RemoteUser | null;
  language: CloudLanguage;
  t: CloudTranslator;
  onLoginClick: () => void;
  onLogout: () => Promise<void>;
  loadSessions: () => Promise<RemoteSession[]>;
  revokeSession: (id: string) => Promise<void>;
};

const formatTime = (value: string, language: CloudLanguage) => {
  try {
    return new Intl.DateTimeFormat(language === 'zh' ? 'zh-CN' : 'en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(value));
  } catch {
    return value;
  }
};

export const AccountMenu = ({
  user,
  language,
  t,
  onLoginClick,
  onLogout,
  loadSessions,
  revokeSession,
}: AccountMenuProps) => {
  const [open, setOpen] = useState(false);
  const [sessions, setSessions] = useState<RemoteSession[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [busy, setBusy] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (!open || !user) {
      return;
    }
    let cancelled = false;
    setLoadingSessions(true);
    loadSessions()
      .then((items) => {
        if (!cancelled) {
          setSessions(items);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSessions([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingSessions(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, user, loadSessions]);

  if (!user) {
    return (
      <button
        type="button"
        className="cloud-toolbar__button"
        onClick={onLoginClick}
        title={t('auth.login')}
        aria-label={t('auth.login')}
        data-testid="cloud-login-button"
      >
        <UserIcon />
        <span>{t('auth.login')}</span>
      </button>
    );
  }

  const refreshSessions = async () => {
    try {
      setSessions(await loadSessions());
    } catch {
      setSessions([]);
    }
  };

  const handleRevoke = async (id: string) => {
    setBusy(true);
    try {
      await revokeSession(id);
      await refreshSessions();
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    setBusy(true);
    try {
      await onLogout();
      setOpen(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="cloud-account" ref={containerRef}>
      <button
        type="button"
        className="cloud-toolbar__button"
        onClick={() => setOpen((value) => !value)}
        title={user.username}
        aria-label={user.username}
        aria-expanded={open}
        data-testid="cloud-account-button"
      >
        <UserIcon />
        <span>{user.username}</span>
      </button>
      {open ? (
        <div className="cloud-account__menu" role="menu">
          <div className="cloud-account__header">
            <span className="cloud-account__name">{user.username}</span>
            <button
              type="button"
              className="cloud-text-button cloud-text-button--danger"
              onClick={handleLogout}
              disabled={busy}
              data-testid="cloud-logout-button"
            >
              {t('auth.logout')}
            </button>
          </div>
          <div className="cloud-account__section-title">{t('auth.sessions')}</div>
          <div className="cloud-account__sessions">
            {loadingSessions ? (
              <div className="cloud-account__empty">…</div>
            ) : sessions.length === 0 ? (
              <div className="cloud-account__empty">{t('auth.noSessions')}</div>
            ) : (
              sessions.map((session) => (
                <div key={session.id} className="cloud-session-row">
                  <div className="cloud-session-row__info">
                    <div className="cloud-session-row__name">
                      {session.deviceName || session.userAgent || t('auth.account')}
                      {session.current ? (
                        <span className="cloud-session-row__badge">{t('auth.currentDevice')}</span>
                      ) : null}
                    </div>
                    <div className="cloud-session-row__meta">
                      {formatTime(session.lastSeenAt, language)}
                    </div>
                  </div>
                  {!session.current ? (
                    <button
                      type="button"
                      className="cloud-text-button"
                      onClick={() => handleRevoke(session.id)}
                      disabled={busy}
                    >
                      {t('auth.revoke')}
                    </button>
                  ) : null}
                </div>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
};
