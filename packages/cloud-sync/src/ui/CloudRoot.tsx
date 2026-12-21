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
import { ConflictDialog } from './ConflictDialog';
import { FilesPage } from './FilesPage';
import { LoginPage } from './LoginPage';
import { SyncStatus as SyncStatusIndicator } from './SyncStatus';
import { BackIcon } from './icons';
import './cloud-root.scss';

const LEGACY_CONTENT_KEY = 'main_board_content';
const LEGACY_TOOL_STATE_KEY = 'main_board_tool_state';
const LEGACY_PREFERENCE_KEY = 'main_board_preference';

export type CloudRootProps = {
  App: AppComponent;
};

type CloudRoute = { page: 'login' } | { page: 'files' } | { page: 'editor'; docId: string };

type InitResult = {
  activeId: string | null;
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

const parseRoute = (): CloudRoute => {
  if (typeof window === 'undefined') {
    return { page: 'login' };
  }
  const pathname = window.location.pathname;
  if (pathname.startsWith('/editor/')) {
    const raw = pathname.slice('/editor/'.length).split('/')[0];
    try {
      const docId = decodeURIComponent(raw);
      if (docId) {
        return { page: 'editor', docId };
      }
    } catch {
      // fall through to files
    }
    return { page: 'files' };
  }
  if (pathname === '/files') {
    return { page: 'files' };
  }
  return { page: 'login' };
};

const routeToPath = (route: CloudRoute): string => {
  if (route.page === 'login') {
    return '/login';
  }
  if (route.page === 'files') {
    return '/files';
  }
  return `/editor/${encodeURIComponent(route.docId)}`;
};

export const CloudRoot = ({ App }: CloudRootProps) => {
  const store = useMemo(() => new LocalDocumentStore(createCloudStorage()), []);
  const api = useMemo(() => new CloudApi(), []);
  const legacyStorageRef = useRef<KeyValueStorage | null>(null);
  const toolStateRef = useRef<Partial<DrawnixToolState> | null>(null);
  const preferenceRef = useRef<BoardPreference | null>(null);
  const initPromiseRef = useRef<Promise<InitResult> | null>(null);
  const activeDocumentIdRef = useRef<string | null>(null);
  const routeRef = useRef<CloudRoute>({ page: 'login' });
  const translatorRef = useRef<CloudTranslator | null>(null);

  const [ready, setReady] = useState(false);
  const [route, setRoute] = useState<CloudRoute>(() => parseRoute());
  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<RemoteUser | null>(null);
  const [documents, setDocuments] = useState<LocalDocumentMeta[]>([]);
  const [trashedDocuments, setTrashedDocuments] = useState<LocalDocumentMeta[]>([]);
  const [activeDocumentId, setActiveDocumentId] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [language, setLanguage] = useState<CloudLanguage>(() => detectCloudLanguage());
  const [error, setError] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('unauthenticated');
  const [conflicts, setConflicts] = useState<SyncConflict[]>([]);
  const t = useMemo(() => createCloudTranslator(language), [language]);
  translatorRef.current = t;
  activeDocumentIdRef.current = activeDocumentId;
  routeRef.current = route;

  const navigate = useCallback((next: CloudRoute, replace = false) => {
    const path = routeToPath(next);
    if (typeof window !== 'undefined' && window.location.pathname !== path) {
      if (replace) {
        window.history.replaceState(null, '', path);
      } else {
        window.history.pushState(null, '', path);
      }
    }
    setRoute(next);
  }, []);

  useEffect(() => {
    const onPopState = () => setRoute(parseRoute());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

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
        if (all.length === 0 && legacyContent && Array.isArray(legacyContent.children)) {
          await store.createDocument({
            name: translate('files.untitled'),
            content: legacyContent,
            dirty: true,
          });
          all = await store.listDocuments({ includeDeleted: true });
        }

        const activeDocuments = all.filter((doc) => doc.deletedAt === null);
        const appMeta = await store.getAppMeta();
        const activeId =
          activeDocuments.find((doc) => doc.id === appMeta.activeDocumentId)?.id ??
          activeDocuments[0]?.id ??
          null;
        if (activeId !== appMeta.activeDocumentId) {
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
          const currentRoute = routeRef.current;
          if (currentRoute.page === 'editor') {
            const stillExists = active.some((doc) => doc.id === currentRoute.docId);
            if (!stillExists) {
              await store.setActiveDocument(null);
              setActiveDocumentId(null);
              navigate({ page: 'files' }, true);
            }
          }
        })();
      },
      onDocumentReload: (documentId) => {
        if (routeRef.current.page === 'editor' && documentId === activeDocumentIdRef.current) {
          setReloadToken((value) => value + 1);
        }
      },
      onConflict: (conflict) => {
        setConflicts((current) => [...current, conflict]);
      },
    });
  }, [engine, navigate, refreshDocuments, store]);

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
    (async () => {
      try {
        const user = await api.initializeAuth();
        if (!mounted) {
          return;
        }
        setAuthUser(user);
        engine.setAuthenticated(Boolean(user));
      } catch {
        if (mounted) {
          setAuthUser(null);
          engine.setAuthenticated(false);
        }
      } finally {
        if (mounted) {
          setAuthReady(true);
        }
      }
    })();
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [api, engine, ready]);

  useEffect(() => {
    if (!ready || !authReady) {
      return;
    }
    if (!authUser) {
      if (route.page !== 'login' || window.location.pathname !== '/login') {
        navigate({ page: 'login' }, true);
      }
      return;
    }
    if (route.page === 'login') {
      navigate({ page: 'files' }, true);
      return;
    }
    if (route.page === 'files') {
      void refreshDocuments();
      return;
    }
    let cancelled = false;
    const ensureActiveDocument = async () => {
      const doc = await store.getDocument(route.docId);
      if (cancelled) {
        return;
      }
      if (!doc || doc.deletedAt) {
        navigate({ page: 'files' }, true);
        return;
      }
      if (activeDocumentIdRef.current !== route.docId) {
        await store.setActiveDocument(route.docId);
        if (cancelled) {
          return;
        }
        await refreshDocuments();
        if (cancelled) {
          return;
        }
        setActiveDocumentId(route.docId);
      }
    };
    void ensureActiveDocument();
    return () => {
      cancelled = true;
    };
  }, [authReady, authUser, navigate, ready, refreshDocuments, route, store]);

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

  const handleLogin = useCallback(
    async (username: string, password: string) => {
      await api.login(username, password);
      engine.setAuthenticated(true);
      void engine.syncNow();
      navigate({ page: 'files' });
    },
    [api, engine, navigate]
  );

  const handleLogout = useCallback(async () => {
    try {
      await api.logout();
    } finally {
      engine.setAuthenticated(false);
      setConflicts([]);
      navigate({ page: 'login' }, true);
    }
  }, [api, engine, navigate]);

  const handleOpenDocument = useCallback(
    async (id: string) => {
      await activateDocument(id);
      navigate({ page: 'editor', docId: id });
    },
    [activateDocument, navigate]
  );

  const handleCreateDocument = useCallback(async () => {
    const doc = await store.createDocument({
      name: makeUntitledName(documents),
      content: EMPTY_BOARD_VALUE,
      dirty: true,
    });
    await store.setActiveDocument(doc.id);
    await refreshDocuments();
    setActiveDocumentId(doc.id);
    engine.notifyLocalChange();
    navigate({ page: 'editor', docId: doc.id });
  }, [documents, engine, makeUntitledName, navigate, refreshDocuments, store]);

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
      if (activeDocumentIdRef.current === id) {
        await store.setActiveDocument(null);
        setActiveDocumentId(null);
      }
      await refreshDocuments();
      engine.notifyLocalChange();
    },
    [engine, refreshDocuments, store]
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

  const handleBackToFiles = useCallback(() => {
    navigate({ page: 'files' });
  }, [navigate]);

  const loadDocumentContent = useCallback(
    async (id: string): Promise<AppValue | null> => {
      const doc = await store.getDocument(id);
      return doc?.content ?? null;
    },
    [store]
  );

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
      <div className="cloud-page cloud-loading-page" role="alert">
        <span className="cloud-loading-page__error">{error}</span>
      </div>
    );
  }

  if (!ready || !authReady) {
    return (
      <div className="cloud-page cloud-loading-page">
        <img className="cloud-loading-page__logo" src="/logo/logo_drawnix_h.svg" alt="Drawnix" />
        <div className="cloud-spinner" aria-hidden="true" />
        <span className="cloud-loading-page__text">{t('editor.loading')}</span>
      </div>
    );
  }

  if (!authUser || route.page === 'login') {
    return <LoginPage t={t} onSubmit={handleLogin} />;
  }

  if (route.page === 'files') {
    return (
      <>
        <FilesPage
          user={authUser}
          language={language}
          t={t}
          documents={documents}
          trashedDocuments={trashedDocuments}
          syncStatus={syncStatus}
          onOpenDocument={(id) => {
            void handleOpenDocument(id);
          }}
          onCreateDocument={() => {
            void handleCreateDocument();
          }}
          onRenameDocument={(id, name) => {
            void handleRenameDocument(id, name);
          }}
          onDuplicateDocument={(id) => {
            void handleDuplicateDocument(id);
          }}
          onDeleteDocument={(id) => {
            void handleDeleteDocument(id);
          }}
          onRestoreDocument={(id) => {
            void handleRestoreDocument(id);
          }}
          onDeleteForever={(id) => {
            void handleDeleteForever(id);
          }}
          onLogout={handleLogout}
          onSyncNow={() => {
            void engine.syncNow();
          }}
          loadDocumentContent={loadDocumentContent}
        />
        <ConflictDialog conflict={conflicts[0] ?? null} t={t} onResolve={handleResolveConflict} />
      </>
    );
  }

  if (activeDocumentId !== route.docId) {
    return (
      <div className="cloud-page cloud-loading-page">
        <img className="cloud-loading-page__logo" src="/logo/logo_drawnix_h.svg" alt="Drawnix" />
        <div className="cloud-spinner" aria-hidden="true" />
        <span className="cloud-loading-page__text">{t('editor.loading')}</span>
      </div>
    );
  }

  return (
    <>
      <div className="cloud-page cloud-editor-page">
        <App key={`${activeDocumentId}:${reloadToken}`} persistence={persistence} />
        <button
          type="button"
          className="cloud-editor-back"
          onClick={handleBackToFiles}
          title={t('files.back')}
          aria-label={t('files.back')}
          data-testid="cloud-back-to-files"
        >
          <BackIcon />
          <span>{t('files.back')}</span>
        </button>
        <div className="cloud-editor-sync" data-testid="cloud-editor-sync">
          <SyncStatusIndicator
            status={syncStatus}
            t={t}
            onSyncNow={() => {
              void engine.syncNow();
            }}
          />
        </div>
      </div>
      <ConflictDialog conflict={conflicts[0] ?? null} t={t} onResolve={handleResolveConflict} />
    </>
  );
};
