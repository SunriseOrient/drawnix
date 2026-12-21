import { ApiRequestError, CloudApi } from '../api/client';
import type { RemoteDocumentMeta } from '../api/types';
import { fromDrawnixDocument, toDrawnixDocument } from '../format';
import type { AppValue } from '../ports';
import { LocalDocument, LocalDocumentStore } from '../store';

export type SyncStatus = 'unauthenticated' | 'synced' | 'syncing' | 'dirty' | 'offline' | 'error';

export type SyncConflict = {
  documentId: string;
  documentName: string;
  conflictCopyId: string;
  conflictCopyName: string;
  remoteRevision: number;
};

export type SyncConflictChoice = 'cloud' | 'local' | 'both';

export type SyncEventHandlers = {
  onStatusChange?: (status: SyncStatus) => void;
  onDocumentsChanged?: () => void;
  onDocumentReload?: (documentId: string) => void;
  onConflict?: (conflict: SyncConflict) => void;
};

export type SyncApi = Pick<
  CloudApi,
  | 'listDocuments'
  | 'getDocument'
  | 'createDocument'
  | 'updateDocument'
  | 'deleteDocument'
  | 'restoreDocument'
>;

export type SyncEngineOptions = {
  store: LocalDocumentStore;
  api: SyncApi;
  debounceMs?: number;
  maxWaitMs?: number;
  pollIntervalMs?: number;
  makeConflictName?: (name: string) => string;
};

const defaultConflictName = (name: string): string => {
  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
  return `${name} (conflict ${stamp})`;
};

export class SyncEngine {
  private readonly store: LocalDocumentStore;
  private readonly api: SyncApi;
  private readonly debounceMs: number;
  private readonly maxWaitMs: number;
  private readonly pollIntervalMs: number;
  private readonly makeConflictName: (name: string) => string;

  private handlers: SyncEventHandlers = {};
  private statusListeners = new Set<(status: SyncStatus) => void>();
  private status: SyncStatus = 'unauthenticated';
  private authenticated = false;
  private started = false;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private maxWaitTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private syncingPromise: Promise<void> | null = null;
  private pendingConflictCopyIds = new Set<string>();
  private lastError: unknown = null;
  private readonly onlineHandler = () => {
    if (this.authenticated) {
      void this.syncNow();
    }
  };
  private readonly offlineHandler = () => {
    if (this.authenticated) {
      this.setStatus('offline');
    }
  };
  private readonly visibilityHandler = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      if (this.authenticated) {
        void this.syncNow();
      }
    }
  };
  private readonly focusHandler = () => {
    if (this.authenticated) {
      void this.syncNow();
    }
  };

  constructor(options: SyncEngineOptions) {
    this.store = options.store;
    this.api = options.api;
    this.debounceMs = options.debounceMs ?? 3000;
    this.maxWaitMs = options.maxWaitMs ?? 30000;
    this.pollIntervalMs = options.pollIntervalMs ?? 60000;
    this.makeConflictName = options.makeConflictName ?? defaultConflictName;
  }

  setHandlers(handlers: SyncEventHandlers): void {
    this.handlers = handlers;
  }

  getStatus(): SyncStatus {
    return this.status;
  }

  getLastError(): unknown {
    return this.lastError;
  }

  subscribeStatus(listener: (status: SyncStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  private setStatus(next: SyncStatus): void {
    if (this.status === next) {
      return;
    }
    this.status = next;
    this.statusListeners.forEach((listener) => listener(next));
    this.handlers.onStatusChange?.(next);
  }

  private clearTimers(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.maxWaitTimer) {
      clearTimeout(this.maxWaitTimer);
      this.maxWaitTimer = null;
    }
  }

  start(): void {
    if (this.started) {
      return;
    }
    this.started = true;
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.onlineHandler);
      window.addEventListener('offline', this.offlineHandler);
      window.addEventListener('focus', this.focusHandler);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.visibilityHandler);
    }
    this.pollTimer = setInterval(() => {
      if (
        this.authenticated &&
        (typeof document === 'undefined' || document.visibilityState === 'visible')
      ) {
        void this.syncNow();
      }
    }, this.pollIntervalMs);
    if (this.authenticated) {
      void this.syncNow();
    }
  }

  stop(): void {
    if (!this.started) {
      return;
    }
    this.started = false;
    this.clearTimers();
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.onlineHandler);
      window.removeEventListener('offline', this.offlineHandler);
      window.removeEventListener('focus', this.focusHandler);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
    }
  }

  setAuthenticated(authenticated: boolean): void {
    this.authenticated = authenticated;
    if (!authenticated) {
      this.clearTimers();
      this.setStatus('unauthenticated');
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.setStatus('offline');
    } else {
      this.setStatus('synced');
    }
    if (this.started) {
      void this.syncNow();
    }
  }

  notifyLocalChange(): void {
    if (!this.authenticated) {
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.setStatus('offline');
    } else if (this.status !== 'syncing') {
      this.setStatus('dirty');
    }
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      this.clearTimers();
      void this.syncNow();
    }, this.debounceMs);
    if (!this.maxWaitTimer) {
      this.maxWaitTimer = setTimeout(() => {
        this.debounceTimer = null;
        this.clearTimers();
        void this.syncNow();
      }, this.maxWaitMs);
    }
  }

  schedulePush(): void {
    this.notifyLocalChange();
  }

  async syncNow(): Promise<void> {
    if (!this.authenticated) {
      return;
    }
    if (this.syncingPromise) {
      return this.syncingPromise;
    }
    this.syncingPromise = this.performSync()
      .catch((error) => {
        this.lastError = error;
        if (error instanceof ApiRequestError && error.status === 401) {
          this.authenticated = false;
          this.setStatus('unauthenticated');
          return;
        }
        this.setStatus('error');
      })
      .finally(() => {
        this.syncingPromise = null;
      });
    return this.syncingPromise;
  }

  private async performSync(): Promise<void> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.setStatus('offline');
      return;
    }
    this.clearTimers();
    this.lastError = null;
    this.setStatus('syncing');
    await this.pull();
    await this.pushDirty();
    await this.store.setSyncMeta({ lastSyncAt: Date.now() });
    const hasDirty = await this.hasDirtyDocuments();
    this.setStatus(hasDirty ? 'dirty' : 'synced');
  }

  private async hasDirtyDocuments(): Promise<boolean> {
    const docs = await this.store.listDocuments({ includeDeleted: true });
    return docs.some((doc) => doc.dirty);
  }

  private emitDocumentsChanged(): void {
    this.handlers.onDocumentsChanged?.();
  }

  private async pull(): Promise<void> {
    const appMeta = await this.store.getAppMeta();
    let cursor = appMeta.syncCursor;
    let hasMore = true;
    let changed = false;

    while (hasMore) {
      const page = await this.api.listDocuments(cursor);
      for (const remote of page.items) {
        const changedDoc = await this.applyRemoteMeta(remote);
        changed = changed || changedDoc;
      }
      cursor = page.nextCursor ?? cursor;
      hasMore = page.hasMore && Boolean(page.nextCursor);
      await this.store.setSyncMeta({ syncCursor: cursor });
    }

    if (changed) {
      this.emitDocumentsChanged();
    }
  }

  private async applyRemoteMeta(remote: RemoteDocumentMeta): Promise<boolean> {
    const local = await this.store.getDocument(remote.id);
    if (!local) {
      if (remote.deletedAt) {
        return false;
      }
      const remoteDoc = await this.api.getDocument(remote.id);
      await this.store.applyRemoteDocument({
        ...remoteDoc,
        content: fromDrawnixDocument(remoteDoc.content),
      });
      return true;
    }
    if (local.deletedAt !== null && local.dirty) {
      return false;
    }
    if (remote.revision <= local.serverRevision) {
      return false;
    }
    if (!local.dirty) {
      if (remote.deletedAt) {
        await this.store.applyRemoteDocument(remote);
        return true;
      }
      const remoteDoc = await this.api.getDocument(remote.id);
      const remoteContent = fromDrawnixDocument(remoteDoc.content);
      await this.store.applyRemoteDocument({
        ...remoteDoc,
        content: remoteContent,
      });
      this.handlers.onDocumentReload?.(remote.id);
      return true;
    }

    if (remote.deletedAt) {
      await this.createConflictCopy(local, remote);
      return true;
    }
    if (remote.contentHash === local.contentHash && remote.name === local.name) {
      await this.store.applyRemoteDocument(remote);
      return true;
    }
    await this.createConflictCopy(local, remote);
    return true;
  }

  private async createConflictCopy(
    local: LocalDocument,
    remote: RemoteDocumentMeta
  ): Promise<void> {
    let copy: LocalDocument | null = null;
    if (local.deletedAt === null) {
      copy = await this.store.duplicateDocument(local.id, this.makeConflictName(local.name));
      if (copy) {
        this.pendingConflictCopyIds.add(copy.id);
      }
    }
    if (remote.deletedAt) {
      await this.store.applyRemoteDocument(remote);
    } else {
      const remoteDoc = await this.api.getDocument(remote.id);
      await this.store.applyRemoteDocument({
        ...remoteDoc,
        content: fromDrawnixDocument(remoteDoc.content),
      });
      this.handlers.onDocumentReload?.(remote.id);
    }
    if (copy) {
      this.emitDocumentsChanged();
      this.handlers.onConflict?.({
        documentId: local.id,
        documentName: local.name,
        conflictCopyId: copy.id,
        conflictCopyName: copy.name,
        remoteRevision: remote.revision,
      });
    } else {
      this.emitDocumentsChanged();
    }
  }

  private async pushDirty(): Promise<void> {
    const docs = await this.store.listDocuments({ includeDeleted: true });
    let changed = false;
    for (const docMeta of docs) {
      if (!docMeta.dirty || this.pendingConflictCopyIds.has(docMeta.id)) {
        continue;
      }
      const doc = await this.store.getDocument(docMeta.id);
      if (!doc || !doc.dirty) {
        continue;
      }
      if (doc.deletedAt !== null) {
        changed = (await this.pushDeletion(doc)) || changed;
        continue;
      }
      changed = (await this.pushDocument(doc)) || changed;
    }
    if (changed) {
      this.emitDocumentsChanged();
    }
  }

  private async pushDeletion(doc: LocalDocument): Promise<boolean> {
    if (doc.serverRevision === 0) {
      await this.store.updateSyncFields(doc.id, { dirty: false });
      return false;
    }
    const meta = await this.api.deleteDocument(doc.id);
    await this.store.applyRemoteDocument({
      ...meta,
      deletedAt: meta.deletedAt ?? new Date(doc.deletedAt ?? Date.now()).toISOString(),
    });
    return true;
  }

  private async pushDocument(doc: LocalDocument): Promise<boolean> {
    const content = toDrawnixDocument(doc.content);
    try {
      if (doc.serverRevision === 0) {
        const meta = await this.api.createDocument({
          id: doc.id,
          name: doc.name,
          content,
        });
        await this.store.acknowledgeSync(doc.id, {
          sentContentHash: doc.contentHash,
          serverRevision: meta.revision,
          serverContentHash: meta.contentHash,
          lastDevice: meta.lastDevice,
        });
        return true;
      }
      const meta = await this.pushUpdate(doc, content);
      await this.store.acknowledgeSync(doc.id, {
        sentContentHash: doc.contentHash,
        serverRevision: meta.revision,
        serverContentHash: meta.contentHash,
        lastDevice: meta.lastDevice,
      });
      return true;
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 409) {
        await this.handlePushConflict(doc);
        return true;
      }
      if (error instanceof ApiRequestError && error.status === 404) {
        const meta = await this.pushCreateRecovered(doc, content);
        await this.store.acknowledgeSync(doc.id, {
          sentContentHash: doc.contentHash,
          serverRevision: meta.revision,
          serverContentHash: meta.contentHash,
          lastDevice: meta.lastDevice,
        });
        return true;
      }
      throw error;
    }
  }

  private async pushUpdate(doc: LocalDocument, content: ReturnType<typeof toDrawnixDocument>) {
    try {
      return await this.api.updateDocument(doc.id, {
        name: doc.name,
        content,
        base_revision: doc.serverRevision,
      });
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 404) {
        const restored = await this.api.restoreDocument(doc.id).catch(() => null);
        if (!restored) {
          throw error;
        }
        return await this.api.updateDocument(doc.id, {
          name: doc.name,
          content,
          base_revision: restored.revision,
        });
      }
      throw error;
    }
  }

  private async pushCreateRecovered(
    doc: LocalDocument,
    content: ReturnType<typeof toDrawnixDocument>
  ) {
    return this.api.createDocument({
      id: doc.id,
      name: doc.name,
      content,
    });
  }

  private async handlePushConflict(doc: LocalDocument): Promise<void> {
    const remoteDoc = await this.api.getDocument(doc.id);
    const copy = await this.store.duplicateDocument(doc.id, this.makeConflictName(doc.name));
    if (copy) {
      this.pendingConflictCopyIds.add(copy.id);
    }
    await this.store.applyRemoteDocument({
      ...remoteDoc,
      content: fromDrawnixDocument(remoteDoc.content),
    });
    this.handlers.onDocumentReload?.(doc.id);
    this.emitDocumentsChanged();
    if (copy) {
      this.handlers.onConflict?.({
        documentId: doc.id,
        documentName: doc.name,
        conflictCopyId: copy.id,
        conflictCopyName: copy.name,
        remoteRevision: remoteDoc.revision,
      });
    }
  }

  async resolveConflict(choice: SyncConflictChoice, conflict: SyncConflict): Promise<void> {
    this.pendingConflictCopyIds.delete(conflict.conflictCopyId);
    if (choice === 'cloud') {
      await this.store.removeDocument(conflict.conflictCopyId);
      this.emitDocumentsChanged();
      await this.syncNow();
      return;
    }
    if (choice === 'both') {
      this.emitDocumentsChanged();
      this.notifyLocalChange();
      return;
    }

    const [copy, original] = await Promise.all([
      this.store.getDocument(conflict.conflictCopyId),
      this.store.getDocument(conflict.documentId),
    ]);
    if (copy && original && !original.deletedAt) {
      await this.store.saveContent(original.id, copy.content as AppValue);
      await this.store.renameDocument(original.id, original.name);
      await this.store.removeDocument(copy.id);
      this.handlers.onDocumentReload?.(original.id);
      this.emitDocumentsChanged();
      await this.syncNow();
      return;
    }
    if (copy) {
      await this.store.renameDocument(copy.id, conflict.documentName);
      this.emitDocumentsChanged();
      await this.syncNow();
    }
  }
}
