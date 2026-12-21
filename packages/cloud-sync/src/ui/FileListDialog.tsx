import { useEffect, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import type { LocalDocumentMeta } from '../store';
import { CloudLanguage, CloudTranslator } from '../i18n';
import {
  BackIcon,
  CloseIcon,
  DuplicateIcon,
  EditIcon,
  PlusIcon,
  RestoreIcon,
  TrashIcon,
} from './icons';

export type FileListDialogProps = {
  open: boolean;
  language: CloudLanguage;
  t: CloudTranslator;
  documents: LocalDocumentMeta[];
  trashedDocuments: LocalDocumentMeta[];
  activeDocumentId: string | null;
  onClose: () => void;
  onOpenDocument: (id: string) => void;
  onCreateDocument: () => void;
  onRenameDocument: (id: string, name: string) => void;
  onDuplicateDocument: (id: string) => void;
  onDeleteDocument: (id: string) => void;
  onRestoreDocument: (id: string) => void;
  onDeleteForever: (id: string) => void;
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

export const FileListDialog = ({
  open,
  language,
  t,
  documents,
  trashedDocuments,
  activeDocumentId,
  onClose,
  onOpenDocument,
  onCreateDocument,
  onRenameDocument,
  onDuplicateDocument,
  onDeleteDocument,
  onRestoreDocument,
  onDeleteForever,
}: FileListDialogProps) => {
  const [tab, setTab] = useState<'files' | 'trash'>('files');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setTab('files');
      setEditingId(null);
      setDraftName('');
      setPendingDeleteId(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (editingId) {
          setEditingId(null);
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, editingId, onClose]);

  useEffect(() => {
    if (editingId) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editingId]);

  const list = tab === 'files' ? documents : trashedDocuments;
  const emptyText = tab === 'files' ? t('files.empty') : t('files.trashEmpty');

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

  const stopPropagation = (event: MouseEvent) => event.stopPropagation();

  if (!open) {
    return null;
  }

  return (
    <div className="cloud-dialog-overlay" onMouseDown={onClose}>
      <div
        className="cloud-dialog cloud-files"
        role="dialog"
        aria-modal="true"
        aria-label={t('files.title')}
        onMouseDown={stopPropagation}
      >
        <div className="cloud-files__header">
          <div className="cloud-files__heading">
            {tab === 'trash' ? (
              <button
                type="button"
                className="cloud-icon-button"
                onClick={() => setTab('files')}
                aria-label={t('files.back')}
                title={t('files.back')}
              >
                <BackIcon />
              </button>
            ) : null}
            <h2 className="cloud-files__title">
              {tab === 'trash' ? t('files.trash') : t('files.title')}
            </h2>
          </div>
          <button
            type="button"
            className="cloud-icon-button"
            onClick={onClose}
            aria-label={t('files.close')}
            title={t('files.close')}
          >
            <CloseIcon />
          </button>
        </div>

        <div className="cloud-files__tabs">
          {tab === 'files' ? (
            <>
              <button
                type="button"
                className="cloud-primary-button"
                onClick={onCreateDocument}
                data-testid="cloud-new-document"
              >
                <PlusIcon />
                <span>{t('files.new')}</span>
              </button>
              <button type="button" className="cloud-text-button" onClick={() => setTab('trash')}>
                <TrashIcon />
                <span>{t('files.trash')}</span>
                {trashedDocuments.length > 0 ? (
                  <span className="cloud-badge">{trashedDocuments.length}</span>
                ) : null}
              </button>
            </>
          ) : null}
        </div>

        <div className="cloud-files__list">
          {list.length === 0 ? (
            <div className="cloud-files__empty">{emptyText}</div>
          ) : (
            list.map((doc) => {
              const isEditing = editingId === doc.id;
              const isActive = doc.id === activeDocumentId && tab === 'files';
              return (
                <div
                  key={doc.id}
                  className={`cloud-file-row${isActive ? ' cloud-file-row--active' : ''}`}
                  data-testid="cloud-file-row"
                >
                  {isEditing ? (
                    <div className="cloud-file-row__main">
                      <input
                        ref={inputRef}
                        className="cloud-file-row__input"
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
                            event.stopPropagation();
                            setEditingId(null);
                          }
                        }}
                        aria-label={t('files.rename')}
                      />
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="cloud-file-row__main"
                      onClick={() => {
                        setPendingDeleteId(null);
                        if (tab === 'files') {
                          onOpenDocument(doc.id);
                        }
                      }}
                      disabled={tab === 'trash'}
                      title={tab === 'files' ? t('files.open') : undefined}
                    >
                      <span className="cloud-file-row__name">{doc.name}</span>
                      <span className="cloud-file-row__meta">
                        {t('files.updatedAt')} {formatUpdatedAt(doc.updatedAt, language)}
                      </span>
                    </button>
                  )}

                  <div className="cloud-file-row__actions">
                    {tab === 'files' ? (
                      pendingDeleteId === doc.id ? (
                        <>
                          <span className="cloud-file-row__confirm">
                            {t('files.confirmDelete')}
                          </span>
                          <button
                            type="button"
                            className="cloud-text-button cloud-text-button--danger"
                            onClick={() => {
                              setPendingDeleteId(null);
                              onDeleteDocument(doc.id);
                            }}
                          >
                            {t('files.delete')}
                          </button>
                          <button
                            type="button"
                            className="cloud-text-button"
                            onClick={() => setPendingDeleteId(null)}
                          >
                            {t('files.cancel')}
                          </button>
                        </>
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
                            onClick={() => {
                              setPendingDeleteId(null);
                              onDuplicateDocument(doc.id);
                            }}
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
                      )
                    ) : (
                      <>
                        <button
                          type="button"
                          className="cloud-icon-button"
                          onClick={() => onRestoreDocument(doc.id)}
                          aria-label={t('files.restore')}
                          title={t('files.restore')}
                        >
                          <RestoreIcon />
                        </button>
                        <button
                          type="button"
                          className="cloud-icon-button cloud-icon-button--danger"
                          onClick={() => onDeleteForever(doc.id)}
                          aria-label={t('files.deleteForever')}
                          title={t('files.deleteForever')}
                        >
                          <TrashIcon />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
