import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DrawnixToolState } from '@drawnix/drawnix';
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
  createCloudTranslator,
  detectCloudLanguage,
  normalizeCloudLanguage,
} from '../i18n';
import { FileListDialog } from './FileListDialog';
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

export const CloudRoot = ({ App }: CloudRootProps) => {
  const store = useMemo(() => new LocalDocumentStore(createCloudStorage()), []);
  const legacyStorageRef = useRef<KeyValueStorage | null>(null);
  const toolStateRef = useRef<Partial<DrawnixToolState> | null>(null);
  const preferenceRef = useRef<BoardPreference | null>(null);
  const initPromiseRef = useRef<Promise<InitResult> | null>(null);

  const [ready, setReady] = useState(false);
  const [documents, setDocuments] = useState<LocalDocumentMeta[]>([]);
  const [trashedDocuments, setTrashedDocuments] = useState<LocalDocumentMeta[]>([]);
  const [activeDocumentId, setActiveDocumentId] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [language, setLanguage] = useState<CloudLanguage>(() => detectCloudLanguage());
  const [error, setError] = useState<string | null>(null);
  const t = useMemo(() => createCloudTranslator(language), [language]);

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
            dirty: true,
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
              dirty: true,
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
        void store.saveContent(activeDocumentId, value).catch((err) => {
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
  }, [activeDocumentId, getLegacyStorage, store]);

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

  const activateDocument = useCallback(
    async (id: string) => {
      await store.setActiveDocument(id);
      await refreshDocuments();
      setActiveDocumentId(id);
    },
    [refreshDocuments, store]
  );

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
    const doc = await store.createDocument({
      name: makeUntitledName(documents),
      content: EMPTY_BOARD_VALUE,
    });
    setDialogOpen(false);
    await activateDocument(doc.id);
  }, [activateDocument, documents, makeUntitledName, store]);

  const handleRenameDocument = useCallback(
    async (id: string, name: string) => {
      await store.renameDocument(id, name);
      await refreshDocuments();
    },
    [refreshDocuments, store]
  );

  const handleDuplicateDocument = useCallback(
    async (id: string) => {
      const source = documents.find((doc) => doc.id === id);
      if (!source) {
        return;
      }
      await store.duplicateDocument(id, `${source.name} ${t('files.copySuffix')}`);
      await refreshDocuments();
    },
    [documents, refreshDocuments, store, t]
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
    },
    [
      activateDocument,
      activeDocumentId,
      createDefaultDocument,
      makeUntitledName,
      refreshDocuments,
      store,
    ]
  );

  const handleRestoreDocument = useCallback(
    async (id: string) => {
      await store.restoreDocument(id);
      await refreshDocuments();
    },
    [refreshDocuments, store]
  );

  const handleDeleteForever = useCallback(
    async (id: string) => {
      await store.removeDocument(id);
      await refreshDocuments();
    },
    [refreshDocuments, store]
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
      <App key={activeDocumentId} persistence={persistence} />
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
    </div>
  );
};
