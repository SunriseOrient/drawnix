import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DrawnixToolState } from '@drawnix/drawnix';
import { CloudApi } from '../api/client';
import type { RemoteUser } from '../api/types';
import type { AppComponent, AppPersistence, AppValue, BoardPreference } from '../ports';
import {
  EMPTY_BOARD_VALUE,
  KeyValueStorage,
  LocalDocumentMeta,
  LocalDocumentStore,
} from '../store';
import { createCloudStorage, createLegacyStorage } from '../local-db';
import {
  CloudLanguage,
  CloudTranslator,
  createCloudTranslator,
  detectCloudLanguage,
  normalizeCloudLanguage,
} from '../i18n';
import { SyncEngine, type SyncConflict, type SyncStatus } from '../sync/engine';
import { AccountMenu } from './AccountMenu';
import { AuthDialog } from './AuthDialog';
import { ConflictDialog } from './ConflictDialog';
import { FileListDialog } from './FileListDialog';
import { SyncStatus as SyncStatusIndicator } from './SyncStatus';
import { FilesIcon } from './icons';
import './cloud-root.scss';

const LEGACY_CONTENT_KEY = 'main_board_content';
const LEGACY_TOOL_STATE_KEY = 'main_board_tool_state';
const LEGACY_PREFERENCE_KEY = 'main_board_preference';

export type CloudRootProps = {
  App: AppComponent;
};

type InitResult = {
  activeId: string;
  documents: LocalDocumentMeta[];
  trashedDocuments: LocalDocumentMeta[];
  toolState: Partial<DrawnixToolState> | null;
  preference: BoardPreference | null;
  language: CloudLanguage;
};

const sortDocuments = (documents: LocalDocumentMeta[]) =>
  [...documents].sort((a, b) => b.updatedAt - a.updatedAt);

const pad = (value: number) => String(value).padStart(2, '0');

const buildConflictName = (name: string, t: CloudTranslator): string => {
  const now = new Date();
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(
    now.getHours()
  )}:${pad(now.getMinutes())}`;
  const suffix = t('files.conflictSuffix');
  return name ? `${name} (${suffix} ${stamp})` : `${suffix} ${stamp}`;
};

export const CloudRoot = ({ App }: CloudRootProps) => {
  const store = useMemo(() => new LocalDocumentStore(createCloudStorage()), []);
  const api = useMemo(() => new CloudApi(), []);
  const legacyStorageRef = useRef<KeyValueStorage | null>(null);
  const toolStateRef = useRef<Partial<DrawnixToolState> | null>(null);
  const preferenceRef = useRef<BoardPreference | null>(null);
  const initPromiseRef = useRef<Promise<InitResult> | null>(null);
  const activeDocumentIdRef = useRef<string | null>(null);
  const translatorRef = useRef<CloudTranslator | null>(null);

  const [ready, setReady] = useState(false);
  const [documents, setDocuments] = useState<LocalDocumentMeta[]>([]);
  const [trashedDocuments, setTrashedDocuments] = useState<LocalDocumentMeta[]>([]);
  const [activeDocumentId, setActiveDocumentId] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [loginDialogOpen, setLoginDialogOpen] = useState(false);
  const [language, setLanguage] = useState<CloudLanguage>(() => detectCloudLanguage());
  const [error, setError] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<RemoteUser | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('unauthenticated');
  const [conflicts, setConflicts] = useState<SyncConflict[]>([]);
  const t = useMemo(() => createCloudTranslator(language), [language]);
  translatorRef.current = t;
  activeDocumentIdRef.current = activeDocumentId;

  const engine = useMemo(() => {
    return new SyncEngine({
      store,
      api,
      makeConflictName: (name) => buildConflictName(name, translatorRef.current!),
    });
  }, [api, store]);

  const getLegacyStorage = useCallback((): KeyValueStorage => {
    if (!legacyStorageRef.current) {
      legacyStorageRef.current = createLegacyStorage();
    }
    return legacyStorageRef.current;
  }, []);

  const refreshDocuments = useCallback(async () => {
    const [active, all] = await Promise.all([
      store.listDocuments(),
      store.listDocuments({ includeDeleted: true }),
    ]);
    setDocuments(sortDocuments(active));
    setTrashedDocuments(sortDocuments(all.filter((doc) => doc.deletedAt !== null)));
    return active;
  }, [store]);

  const createDefaultDocument = useCallback(
    async (name: string, content?: AppValue) => {
      const doc = await store.createDocument({
        name,
        content: content ?? EMPTY_BOARD_VALUE,
      });
      await store.setActiveDocument(doc.id);
      return doc;
    },
    [store]
  );

  const makeUntitledName = useCallback(
    (existing: LocalDocumentMeta[]) => {
      const base = t('files.untitled');
      const names = new Set(existing.map((doc) => doc.name));
      if (!names.has(base)) {
        return base;
      }
      let index = 2;
      while (names.has(`${base} ${index}`)) {
        index += 1;
      }
      return `${base} ${index}`;
    },
    [t]
  );

  useEffect(() => {
    if (!initPromiseRef.current) {
      initPromiseRef.current = (async (): Promise<InitResult> => {
        const legacyStorage = getLegacyStorage();
        const [legacyContent, legacyToolState, legacyPreference] = await Promise.all([
          legacyStorage.getItem<AppValue>(LEGACY_CONTENT_KEY),
          legacyStorage.getItem<Partial<DrawnixToolState>>(LEGACY_TOOL_STATE_KEY),
          legacyStorage.getItem<BoardPreference>(LEGACY_PREFERENCE_KEY),
        ]);

        const initialLanguage = legacyPreference
          ? normalizeCloudLanguage(legacyPreference.language)
          : detectCloudLanguage();
        const translate = createCloudTranslator(initialLanguage);

        let all = await store.listDocuments({ includeDeleted: true });
        if (all.length === 0) {
          const migratedContent =
            legacyContent && Array.isArray(legacyContent.children)
              ? legacyContent
              : EMPTY_BOARD_VALUE;
          await store.createDocument({
            name: translate('files.untitled'),
            content: migratedContent,
            dirty: (migratedContent.children?.length ?? 0) > 0,
            placeholder: (migratedContent.children?.length ?? 0) === 0,
          });
          all = await store.listDocuments({ includeDeleted: true });
        }

        let activeDocuments = all.filter((doc) => doc.deletedAt === null);
        const appMeta = await store.getAppMeta();
        let activeId = activeDocuments.find((doc) => doc.id === appMeta.activeDocumentId)?.id;

        if (!activeId) {
          if (activeDocuments.length === 0) {
            const created = await store.createDocument({
              name: translate('files.untitled'),
              content: EMPTY_BOARD_VALUE,
              dirty: false,
              placeholder: true,
            });
            activeId = created.id;
            all = await store.listDocuments({ includeDeleted: true });
            activeDocuments = all.filter((doc) => doc.deletedAt === null);
          } else {
            activeId = activeDocuments[0].id;
          }
          await store.setActiveDocument(activeId);
        }

        return {
          activeId,
          documents: sortDocuments(activeDocuments),
          trashedDocuments: sortDocuments(all.filter((doc) => doc.deletedAt !== null)),
          toolState: legacyToolState,
          preference: legacyPreference,
          language: initialLanguage,
        };
      })();
    }

    let mounted = true;
    initPromiseRef.current
      .then((result) => {
        if (!mounted) {
          return;
        }
        toolStateRef.current = result.toolState;
        preferenceRef.current = result.preference;
        setDocuments(result.documents);
        setTrashedDocuments(result.trashedDocuments);
        setActiveDocumentId(result.activeId);
        setLanguage(result.language);
        setReady(true);
      })
      .catch((err) => {
        console.error('Failed to initialize cloud sync storage', err);
        if (mounted) {
          setError(err instanceof Error ? err.message : String(err));
        }
      });
    return () => {
      mounted = false;
    };
  }, [getLegacyStorage, store]);

  const activateDocument = useCallback(
    async (id: string) => {
      await store.setActiveDocument(id);
      await refreshDocuments();
      setActiveDocumentId(id);
    },
    [refreshDocuments, store]
  );

  useEffect(() => {
    engine.setHandlers({
      onStatusChange: (status) => {
        setSyncStatus(status);
      },
      onDocumentsChanged: () => {
        void (async () => {
          const active = await refreshDocuments();
          const current = activeDocumentIdRef.current;
          if (!current || !active.some((doc) => doc.id === current)) {
            if (active.length > 0) {
              await activateDocument(active[0].id);
            } else {
              const created = await createDefaultDocument(makeUntitledName([]));
              await refreshDocuments();
              setActiveDocumentId(created.id);
            }
          }
        })();
      },
      onDocumentReload: (documentId) => {
        if (documentId === activeDocumentIdRef.current) {
          setReloadToken((value) => value + 1);
        }
      },
      onConflict: (conflict) => {
        setConflicts((current) => [...current, conflict]);
      },
    });
  }, [activateDocument, createDefaultDocument, engine, makeUntitledName, refreshDocuments]);

  useEffect(() => {
    engine.start();
    return () => engine.stop();
  }, [engine]);

  useEffect(() => {
    if (!ready) {
      return;
    }
    let mounted = true;
    const unsubscribe = api.subscribe((snapshot) => {
      setAuthUser(snapshot.user);
      if (!snapshot.user) {
        engine.setAuthenticated(false);
      }
    });
    api
      .initializeAuth()
      .then((user) => {
        if (!mounted) {
          return;
        }
        setAuthUser(user);
        engine.setAuthenticated(Boolean(user));
      })
      .catch(() => {
        if (mounted) {
          setAuthUser(null);
          engine.setAuthenticated(false);
        }
      });
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [api, engine, ready]);

  const persistence = useMemo<AppPersistence>(() => {
    return {
      load: async () => {
        const doc = activeDocumentId ? await store.getDocument(activeDocumentId) : null;
        return {
          content: doc?.content ?? null,
          toolState: toolStateRef.current,
          preference: preferenceRef.current,
        };
      },
      saveContent: (value) => {
        if (!activeDocumentId) {
          return;
        }
        void store
          .saveContent(activeDocumentId, value)
          .then((saved) => {
            if (saved) {
              engine.notifyLocalChange();
            }
          })
          .catch((err) => {
            console.error('Failed to save document', err);
          });
      },
      saveToolState: (toolState) => {
        toolStateRef.current = toolState;
        void getLegacyStorage().setItem(LEGACY_TOOL_STATE_KEY, toolState);
      },
      savePreference: (preference) => {
        preferenceRef.current = preference;
        setLanguage(normalizeCloudLanguage(preference.language));
        void getLegacyStorage().setItem(LEGACY_PREFERENCE_KEY, preference);
      },
    };
  }, [activeDocumentId, engine, getLegacyStorage, store]);

  const openFilesDialog = useCallback(() => {
    setDialogOpen(true);
    void refreshDocuments();
  }, [refreshDocuments]);

  const handleOpenDocument = useCallback(
    async (id: string) => {
      setDialogOpen(false);
      await activateDocument(id);
    },
    [activateDocument]
  );

  const handleCreateDocument = useCallback(async () => {
    const previousId = activeDocumentIdRef.current;
    const previous = previousId ? await store.getDocument(previousId) : null;
    const doc = await store.createDocument({
      name: makeUntitledName(documents),
      content: EMPTY_BOARD_VALUE,
    });
    setDialogOpen(false);
    await activateDocument(doc.id);
    if (
      previous &&
      previous.placeholder &&
      previous.serverRevision === 0 &&
      (previous.content.children?.length ?? 0) === 0
    ) {
      await store.removeDocument(previous.id);
      await refreshDocuments();
    }
    engine.notifyLocalChange();
  }, [activateDocument, documents, engine, makeUntitledName, refreshDocuments, store]);

  const handleRenameDocument = useCallback(
    async (id: string, name: string) => {
      await store.renameDocument(id, name);
      await refreshDocuments();
      engine.notifyLocalChange();
    },
    [engine, refreshDocuments, store]
  );

  const handleDuplicateDocument = useCallback(
    async (id: string) => {
      const source = documents.find((doc) => doc.id === id);
      if (!source) {
        return;
      }
      await store.duplicateDocument(id, `${source.name} ${t('files.copySuffix')}`);
      await refreshDocuments();
      engine.notifyLocalChange();
    },
    [documents, engine, refreshDocuments, store, t]
  );

  const handleDeleteDocument = useCallback(
    async (id: string) => {
      await store.softDeleteDocument(id);
      const active = await refreshDocuments();
      if (id === activeDocumentId) {
        if (active.length > 0) {
          await activateDocument(active[0].id);
        } else {
          const created = await createDefaultDocument(makeUntitledName([]));
          await refreshDocuments();
          setActiveDocumentId(created.id);
        }
      }
      engine.notifyLocalChange();
    },
    [
      activateDocument,
      activeDocumentId,
      createDefaultDocument,
      engine,
      makeUntitledName,
      refreshDocuments,
      store,
    ]
  );

  const handleRestoreDocument = useCallback(
    async (id: string) => {
      await store.restoreDocument(id);
      await refreshDocuments();
      engine.notifyLocalChange();
    },
    [engine, refreshDocuments, store]
  );

  const handleDeleteForever = useCallback(
    async (id: string) => {
      const doc = await store.getDocument(id);
      if (doc && doc.serverRevision > 0 && authUser) {
        await api.deleteDocument(id).catch((err) => {
          console.error('Failed to delete document on server', err);
        });
      }
      await store.removeDocument(id);
      await refreshDocuments();
    },
    [api, authUser, refreshDocuments, store]
  );

  const handleLogin = useCallback(
    async (username: string, password: string) => {
      await api.login(username, password);
      setLoginDialogOpen(false);
      engine.setAuthenticated(true);
      await engine.syncNow();

      // Remove pristine empty placeholders from this device once cloud documents exist.
      const localDocs = await store.listDocuments();
      const pristine: string[] = [];
      for (const meta of localDocs) {
        if (meta.serverRevision === 0 && !meta.dirty) {
          const doc = await store.getDocument(meta.id);
          if (doc && (doc.content.children?.length ?? 0) === 0) {
            pristine.push(meta.id);
          }
        }
      }
      // Also drop placeholder boards that were touched only by viewport changes.
      for (const meta of localDocs) {
        if (meta.placeholder && meta.serverRevision === 0 && !pristine.includes(meta.id)) {
          const doc = await store.getDocument(meta.id);
          if (doc && (doc.content.children?.length ?? 0) === 0) {
            pristine.push(meta.id);
          }
        }
      }
      const hasOtherDocuments = localDocs.some((doc) => !pristine.includes(doc.id));
      if (pristine.length > 0 && hasOtherDocuments) {
        for (const id of pristine) {
          await store.removeDocument(id);
        }
        const active = await refreshDocuments();
        if (!active.some((doc) => doc.id === activeDocumentIdRef.current)) {
          if (active.length > 0) {
            await activateDocument(active[0].id);
          }
        }
      }
    },
    [activateDocument, api, engine, refreshDocuments, store]
  );

  const handleLogout = useCallback(async () => {
    await api.logout();
    engine.setAuthenticated(false);
  }, [api, engine]);

  const handleResolveConflict = useCallback(
    async (choice: 'cloud' | 'local' | 'both') => {
      const current = conflicts[0];
      if (!current) {
        return;
      }
      setConflicts((items) => items.slice(1));
      await engine.resolveConflict(choice, current);
    },
    [conflicts, engine]
  );

  if (error) {
    return (
      <div className="cloud-root cloud-root--error" role="alert">
        {error}
      </div>
    );
  }

  if (!ready || !activeDocumentId) {
    return null;
  }

  return (
    <div className="cloud-root">
      <App key={`${activeDocumentId}:${reloadToken}`} persistence={persistence} />
      <div className="cloud-toolbar">
        <button
          type="button"
          className="cloud-toolbar__button"
          onClick={openFilesDialog}
          title={t('files.title')}
          aria-label={t('files.title')}
          data-testid="cloud-files-button"
        >
          <FilesIcon />
          <span>{t('files.title')}</span>
        </button>
        <SyncStatusIndicator
          status={syncStatus}
          t={t}
          onSyncNow={() => {
            void engine.syncNow();
          }}
        />
        <AccountMenu
          user={authUser}
          language={language}
          t={t}
          onLoginClick={() => setLoginDialogOpen(true)}
          onLogout={handleLogout}
          loadSessions={() => api.listSessions()}
          revokeSession={(id) => api.revokeSession(id)}
        />
      </div>
      <FileListDialog
        open={dialogOpen}
        language={language}
        t={t}
        documents={documents}
        trashedDocuments={trashedDocuments}
        activeDocumentId={activeDocumentId}
        onClose={() => setDialogOpen(false)}
        onOpenDocument={handleOpenDocument}
        onCreateDocument={handleCreateDocument}
        onRenameDocument={handleRenameDocument}
        onDuplicateDocument={handleDuplicateDocument}
        onDeleteDocument={handleDeleteDocument}
        onRestoreDocument={handleRestoreDocument}
        onDeleteForever={handleDeleteForever}
      />
      <AuthDialog
        open={loginDialogOpen}
        t={t}
        onClose={() => setLoginDialogOpen(false)}
        onSubmit={handleLogin}
      />
      <ConflictDialog conflict={conflicts[0] ?? null} t={t} onResolve={handleResolveConflict} />
    </div>
  );
};
