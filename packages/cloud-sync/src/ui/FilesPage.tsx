import { useMemo, useRef, useState, useEffect } from 'react';
import type { RemoteUser } from '../api/types';
import type { CloudLanguage, CloudTranslator } from '../i18n';
import type { AppValue } from '../ports';
import type { LocalDocumentMeta } from '../store';
import type { SyncStatus as SyncStatusValue } from '../sync/engine';
import { DocumentThumbnail } from './DocumentThumbnail';
import { SyncStatus } from './SyncStatus';
import {
  BackIcon,
  ChevronDownIcon,
  CloseIcon,
  DuplicateIcon,
  EditIcon,
  FilesIcon,
  LogoutIcon,
  PlusIcon,
  RestoreIcon,
  SearchIcon,
  TrashIcon,
  UserIcon,
} from './icons';

export type FilesPageProps = {
  user: RemoteUser;
  language: CloudLanguage;
  t: CloudTranslator;
  documents: LocalDocumentMeta[];
  trashedDocuments: LocalDocumentMeta[];
  syncStatus: SyncStatusValue;
  onOpenDocument: (id: string) => void;
  onCreateDocument: () => void;
  onRenameDocument: (id: string, name: string) => void;
  onDuplicateDocument: (id: string) => void;
  onDeleteDocument: (id: string) => void;
  onRestoreDocument: (id: string) => void;
  onDeleteForever: (id: string) => void;
  onLogout: () => Promise<void>;
  onSyncNow: () => void;
  loadDocumentContent: (id: string) => Promise<AppValue | null>;
};

const FileThumbnail = ({
  docId,
  updatedAt,
  loadDocumentContent,
}: {
  docId: string;
  updatedAt: number;
  loadDocumentContent: (id: string) => Promise<AppValue | null>;
}) => {
  const [value, setValue] = useState<AppValue | null | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    setValue(undefined);
    loadDocumentContent(docId)
      .then((content) => {
        if (!cancelled) {
          setValue(content);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setValue(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [docId, updatedAt, loadDocumentContent]);

  if (value === undefined) {
    return <div className="cloud-thumb cloud-thumb--loading" aria-hidden="true" />;
  }
  if (!value) {
    return <div className="cloud-thumb cloud-thumb--empty" aria-hidden="true" />;
  }
  return <DocumentThumbnail value={value} />;
};

const formatUpdatedAt = (timestamp: number, language: CloudLanguage) => {
  const date = new Date(timestamp);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  try {
    return new Intl.DateTimeFormat(language === 'zh' ? 'zh-CN' : 'en-US', {
      ...(sameYear ? {} : { year: 'numeric' }),
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
};

export const FilesPage = ({
  user,
  language,
  t,
  documents,
  trashedDocuments,
  syncStatus,
  onOpenDocument,
  onCreateDocument,
  onRenameDocument,
  onDuplicateDocument,
  onDeleteDocument,
  onRestoreDocument,
  onDeleteForever,
  onLogout,
  onSyncNow,
  loadDocumentContent,
}: FilesPageProps) => {
  const [tab, setTab] = useState<'files' | 'trash'>('files');
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [pendingPurgeId, setPendingPurgeId] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (editingId) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editingId]);

  const filteredDocuments = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    if (!keyword) {
      return documents;
    }
    return documents.filter((doc) => doc.name.toLowerCase().includes(keyword));
  }, [documents, search]);

  const startRename = (doc: LocalDocumentMeta) => {
    setPendingDeleteId(null);
    setEditingId(doc.id);
    setDraftName(doc.name);
  };

  const commitRename = () => {
    if (!editingId) {
      return;
    }
    const name = draftName.trim();
    if (name) {
      onRenameDocument(editingId, name);
    }
    setEditingId(null);
    setDraftName('');
  };

  const handleLogout = async () => {
    setMenuOpen(false);
    setLoggingOut(true);
    try {
      await onLogout();
    } finally {
      setLoggingOut(false);
    }
  };

  const switchTab = (nextTab: 'files' | 'trash') => {
    setTab(nextTab);
    setSearch('');
    setEditingId(null);
    setPendingDeleteId(null);
    setPendingPurgeId(null);
  };

  return (
    <div className="cloud-page cloud-files-page">
      <header className="cloud-files-page__header">
        <img className="cloud-files-page__logo" src="/logo/logo_drawnix_h.svg" alt="Drawnix" />
        <div className="cloud-files-page__header-actions">
          <SyncStatus status={syncStatus} t={t} onSyncNow={onSyncNow} />
          <div className="cloud-user-menu" ref={menuRef}>
            <button
              type="button"
              className="cloud-user-menu__trigger"
              onClick={() => setMenuOpen((value) => !value)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              title={user.username}
              data-testid="cloud-account-button"
            >
              <UserIcon />
              <span>{user.username}</span>
              <ChevronDownIcon />
            </button>
            {menuOpen ? (
              <div className="cloud-user-menu__dropdown" role="menu">
                <div className="cloud-user-menu__username">
                  <span className="cloud-user-menu__label">{t('auth.account')}</span>
                  <span className="cloud-user-menu__value">{user.username}</span>
                </div>
                <button
                  type="button"
                  className="cloud-user-menu__item cloud-user-menu__item--danger"
                  role="menuitem"
                  onClick={() => void handleLogout()}
                  disabled={loggingOut}
                  data-testid="cloud-logout-button"
                >
                  <LogoutIcon />
                  <span>{t('auth.logout')}</span>
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      <main className="cloud-files-page__main">
        <div className="cloud-files-page__top">
          <div className="cloud-files-page__tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'files'}
              className={`cloud-files-page__tab${tab === 'files' ? ' is-active' : ''}`}
              onClick={() => switchTab('files')}
            >
              {t('files.title')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'trash'}
              className={`cloud-files-page__tab${tab === 'trash' ? ' is-active' : ''}`}
              onClick={() => switchTab('trash')}
            >
              {t('files.trash')}
              {trashedDocuments.length > 0 ? (
                <span className="cloud-badge">{trashedDocuments.length}</span>
              ) : null}
            </button>
          </div>
          <div className="cloud-files-page__actions">
            {tab === 'files' ? (
              <>
                <div className="cloud-search">
                  <SearchIcon />
                  <input
                    className="cloud-search__input"
                    type="search"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder={t('files.searchPlaceholder')}
                    aria-label={t('files.searchPlaceholder')}
                  />
                </div>
                <button
                  type="button"
                  className="cloud-button-primary cloud-button-icon-only"
                  onClick={onCreateDocument}
                  title={t('files.new')}
                  aria-label={t('files.new')}
                  data-testid="cloud-new-document"
                >
                  <PlusIcon />
                </button>
              </>
            ) : (
              <button
                type="button"
                className="cloud-button-ghost"
                onClick={() => switchTab('files')}
              >
                <BackIcon />
                <span>{t('files.back')}</span>
              </button>
            )}
          </div>
        </div>

        {tab === 'files' ? (
          filteredDocuments.length === 0 ? (
            <div className="cloud-empty-state">
              <div className="cloud-empty-state__icon">
                <FilesIcon />
              </div>
              <p className="cloud-empty-state__text">
                {search.trim() ? t('files.noResults') : t('files.empty')}
              </p>
              {!search.trim() ? (
                <button
                  type="button"
                  className="cloud-button-primary cloud-button-icon-only"
                  onClick={onCreateDocument}
                  title={t('files.new')}
                  aria-label={t('files.new')}
                >
                  <PlusIcon />
                </button>
              ) : null}
            </div>
          ) : (
            <div className="cloud-file-grid">
              {filteredDocuments.map((doc) => {
                const isEditing = editingId === doc.id;
                return (
                  <article key={doc.id} className="cloud-file-card" data-testid="cloud-file-card">
                    <button
                      type="button"
                      className="cloud-file-card__preview"
                      onClick={() => onOpenDocument(doc.id)}
                      title={t('files.open')}
                      aria-label={`${t('files.open')} ${doc.name}`}
                    >
                      <FileThumbnail
                        docId={doc.id}
                        updatedAt={doc.updatedAt}
                        loadDocumentContent={loadDocumentContent}
                      />
                    </button>
                    <div className="cloud-file-card__body">
                      {isEditing ? (
                        <input
                          ref={inputRef}
                          className="cloud-file-card__input"
                          value={draftName}
                          onChange={(event) => setDraftName(event.target.value)}
                          onBlur={commitRename}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') {
                              event.preventDefault();
                              commitRename();
                            }
                            if (event.key === 'Escape') {
                              event.preventDefault();
                              setEditingId(null);
                            }
                          }}
                          aria-label={t('files.rename')}
                        />
                      ) : (
                        <button
                          type="button"
                          className="cloud-file-card__name"
                          onClick={() => onOpenDocument(doc.id)}
                          title={doc.name}
                        >
                          {doc.name}
                        </button>
                      )}
                      <div className="cloud-file-card__meta">
                        <span>
                          {t('files.updatedAt')} {formatUpdatedAt(doc.updatedAt, language)}
                        </span>
                        {doc.dirty ? (
                          <span className="cloud-file-card__state is-dirty">
                            {t('files.dirty')}
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <div className="cloud-file-card__actions">
                      {pendingDeleteId === doc.id ? (
                        <div className="cloud-inline-confirm">
                          <span>{t('files.confirmDelete')}</span>
                          <button
                            type="button"
                            className="cloud-button-danger-text"
                            onClick={() => {
                              setPendingDeleteId(null);
                              onDeleteDocument(doc.id);
                            }}
                          >
                            {t('files.delete')}
                          </button>
                          <button
                            type="button"
                            className="cloud-button-text"
                            onClick={() => setPendingDeleteId(null)}
                          >
                            {t('files.cancel')}
                          </button>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="cloud-icon-button"
                            onClick={() => startRename(doc)}
                            aria-label={t('files.rename')}
                            title={t('files.rename')}
                          >
                            <EditIcon />
                          </button>
                          <button
                            type="button"
                            className="cloud-icon-button"
                            onClick={() => onDuplicateDocument(doc.id)}
                            aria-label={t('files.duplicate')}
                            title={t('files.duplicate')}
                          >
                            <DuplicateIcon />
                          </button>
                          <button
                            type="button"
                            className="cloud-icon-button cloud-icon-button--danger"
                            onClick={() => setPendingDeleteId(doc.id)}
                            aria-label={t('files.delete')}
                            title={t('files.delete')}
                          >
                            <TrashIcon />
                          </button>
                        </>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )
        ) : trashedDocuments.length === 0 ? (
          <div className="cloud-empty-state">
            <div className="cloud-empty-state__icon">
              <TrashIcon />
            </div>
            <p className="cloud-empty-state__text">{t('files.trashEmpty')}</p>
          </div>
        ) : (
          <div className="cloud-trash-list">
            {trashedDocuments.map((doc) => (
              <div key={doc.id} className="cloud-trash-row" data-testid="cloud-trash-row">
                <div className="cloud-trash-row__info">
                  <span className="cloud-trash-row__name">{doc.name}</span>
                  <span className="cloud-trash-row__meta">
                    {t('files.updatedAt')} {formatUpdatedAt(doc.updatedAt, language)}
                  </span>
                </div>
                <div className="cloud-trash-row__actions">
                  {pendingPurgeId === doc.id ? (
                    <div className="cloud-inline-confirm">
                      <span>{t('files.confirmDelete')}</span>
                      <button
                        type="button"
                        className="cloud-button-danger-text"
                        onClick={() => {
                          setPendingPurgeId(null);
                          onDeleteForever(doc.id);
                        }}
                      >
                        {t('files.deleteForever')}
                      </button>
                      <button
                        type="button"
                        className="cloud-button-text"
                        onClick={() => setPendingPurgeId(null)}
                      >
                        {t('files.cancel')}
                      </button>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="cloud-button-ghost"
                        onClick={() => onRestoreDocument(doc.id)}
                      >
                        <RestoreIcon />
                        <span>{t('files.restore')}</span>
                      </button>
                      <button
                        type="button"
                        className="cloud-icon-button cloud-icon-button--danger"
                        onClick={() => setPendingPurgeId(doc.id)}
                        aria-label={t('files.deleteForever')}
                        title={t('files.deleteForever')}
                      >
                        <CloseIcon />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
};
