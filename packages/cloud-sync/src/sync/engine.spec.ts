import { ApiRequestError } from '../api/client';
import type { RemoteDocument, RemoteDocumentMeta } from '../api/types';
import { hashBoardValue, toDrawnixDocument } from '../format';
import type { AppValue } from '../ports';
import { KeyValueStorage, LocalDocumentStore } from '../store';
import { SyncEngine, type SyncApi, type SyncConflict } from './engine';

class MemoryStorage implements KeyValueStorage {
  private data = new Map<string, unknown>();

  async getItem<T>(key: string): Promise<T | null> {
    return (this.data.has(key) ? this.data.get(key) : null) as T | null;
  }

  async setItem<T>(key: string, value: T): Promise<T | null> {
    this.data.set(key, value);
    return value;
  }

  async removeItem(key: string): Promise<void> {
    this.data.delete(key);
  }
}

const board = (label: string): AppValue =>
  ({
    children: [{ id: label }],
    viewport: { zoom: 1 },
  }) as unknown as AppValue;

const buildRemote = async (
  id: string,
  name: string,
  value: AppValue,
  revision = 1
): Promise<RemoteDocument> => ({
  id,
  name,
  revision,
  contentHash: await hashBoardValue(value),
  size: JSON.stringify(toDrawnixDocument(value)).length,
  lastDevice: 'remote-device',
  createdAt: '2026-12-21T00:00:00.000Z',
  updatedAt: '2026-12-21T00:00:00.000Z',
  deletedAt: null,
  content: toDrawnixDocument(value),
});

const metaOf = (doc: RemoteDocument): RemoteDocumentMeta => {
  const { content: _content, ...meta } = doc;
  return meta;
};

const createMockApi = () => {
  const remoteDocs = new Map<string, RemoteDocument>();
  const api = {
    remoteDocs,
    listDocuments: vi.fn(async (cursor?: string | null) => {
      const items = [...remoteDocs.values()].map(metaOf);
      return { items: cursor ? [] : items, nextCursor: null, hasMore: false };
    }),
    getDocument: vi.fn(async (id: string) => {
      const doc = remoteDocs.get(id);
      if (!doc) {
        throw new ApiRequestError(404, 'DOC_NOT_FOUND', 'not found');
      }
      return { ...doc };
    }),
    createDocument: vi.fn(async (input: { id: string; name: string; content: any }) => {
      if (remoteDocs.has(input.id)) {
        throw new ApiRequestError(409, 'DOC_CONFLICT', 'conflict', {
          currentRevision: remoteDocs.get(input.id)!.revision,
        });
      }
      const contentHash = await hashBoardValue({
        children: input.content.elements,
        viewport: input.content.viewport,
        theme: input.content.theme,
      });
      const doc: RemoteDocument = {
        id: input.id,
        name: input.name,
        revision: 1,
        contentHash,
        size: JSON.stringify(input.content).length,
        lastDevice: 'test-device',
        createdAt: '2026-12-21T00:00:00.000Z',
        updatedAt: '2026-12-21T00:00:00.000Z',
        deletedAt: null,
        content: input.content,
      };
      remoteDocs.set(input.id, doc);
      return metaOf(doc);
    }),
    updateDocument: vi.fn(
      async (
        id: string,
        input: { name?: string; content: any; base_revision: number }
      ): Promise<RemoteDocumentMeta> => {
        const doc = remoteDocs.get(id);
        if (!doc) {
          throw new ApiRequestError(404, 'DOC_NOT_FOUND', 'not found');
        }
        if (doc.revision !== input.base_revision) {
          throw new ApiRequestError(409, 'DOC_CONFLICT', 'conflict', {
            currentRevision: doc.revision,
            current: metaOf(doc),
          });
        }
        const contentHash = await hashBoardValue({
          children: input.content.elements,
          viewport: input.content.viewport,
          theme: input.content.theme,
        });
        const next: RemoteDocument = {
          ...doc,
          name: input.name ?? doc.name,
          revision: doc.revision + 1,
          contentHash,
          content: input.content,
        };
        remoteDocs.set(id, next);
        return metaOf(next);
      }
    ),
    deleteDocument: vi.fn(async (id: string): Promise<RemoteDocumentMeta> => {
      const doc = remoteDocs.get(id);
      if (!doc) {
        throw new ApiRequestError(404, 'DOC_NOT_FOUND', 'not found');
      }
      const next: RemoteDocument = {
        ...doc,
        revision: doc.revision + 1,
        deletedAt: '2026-12-21T01:00:00.000Z',
        updatedAt: '2026-12-21T01:00:00.000Z',
      };
      remoteDocs.set(id, next);
      return metaOf(next);
    }),
    restoreDocument: vi.fn(async (id: string): Promise<RemoteDocumentMeta> => {
      const doc = remoteDocs.get(id);
      if (!doc) {
        throw new ApiRequestError(404, 'DOC_NOT_FOUND', 'not found');
      }
      const next: RemoteDocument = {
        ...doc,
        revision: doc.revision + 1,
        deletedAt: null,
        updatedAt: '2026-12-21T01:00:00.000Z',
      };
      remoteDocs.set(id, next);
      return metaOf(next);
    }),
  };
  return api;
};

const createEngine = () => {
  const store = new LocalDocumentStore(new MemoryStorage());
  const api = createMockApi();
  const engine = new SyncEngine({
    store,
    api: api as unknown as SyncApi,
    debounceMs: 10,
    maxWaitMs: 50,
    pollIntervalMs: 60000,
    makeConflictName: (name) => `${name} (conflict-copy)`,
  });
  engine.setAuthenticated(true);
  return { store, api, engine };
};

describe('SyncEngine', () => {
  it('pulls new remote documents into the local store', async () => {
    const { store, api, engine } = createEngine();
    const remoteValue = board('remote');
    const remote = await buildRemote('doc-remote', 'Remote board', remoteValue);
    api.remoteDocs.set(remote.id, remote);

    await engine.syncNow();

    const docs = await store.listDocuments();
    expect(docs).toHaveLength(1);
    expect(docs[0]).toMatchObject({
      id: 'doc-remote',
      name: 'Remote board',
      serverRevision: 1,
      dirty: false,
    });
    const loaded = await store.getDocument('doc-remote');
    expect(loaded?.content.children[0]).toMatchObject({ id: 'remote' });
  });

  it('creates dirty local documents on the server and clears dirty', async () => {
    const { store, api, engine } = createEngine();
    const local = await store.createDocument({
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Local board',
      content: board('local'),
    });

    await engine.syncNow();

    expect(api.createDocument).toHaveBeenCalledTimes(1);
    const synced = await store.getDocument(local.id);
    expect(synced?.serverRevision).toBe(1);
    expect(synced?.dirty).toBe(false);
    expect(api.remoteDocs.has(local.id)).toBe(true);
  });

  it('pushes updates and syncs deletes', async () => {
    const { store, api, engine } = createEngine();
    await store.createDocument({
      id: 'doc-1',
      name: 'Board',
      content: board('v1'),
    });
    await engine.syncNow();

    await store.saveContent('doc-1', board('v2'));
    await engine.syncNow();
    expect(api.updateDocument).toHaveBeenCalledTimes(1);
    expect(api.remoteDocs.get('doc-1')?.revision).toBe(2);

    await store.softDeleteDocument('doc-1');
    await engine.syncNow();
    expect(api.deleteDocument).toHaveBeenCalledTimes(1);
    expect(api.remoteDocs.get('doc-1')?.deletedAt).toBeTruthy();
    const local = await store.getDocument('doc-1');
    expect(local?.dirty).toBe(false);
    expect(local?.deletedAt).not.toBeNull();
  });

  it('creates a conflict copy on push conflict and keeps both versions', async () => {
    const { store, api, engine } = createEngine();
    await store.createDocument({ id: 'doc-1', name: 'Board', content: board('v1') });
    await engine.syncNow();

    // Simulate another device updating the document on the server.
    const remoteValue = board('remote-v2');
    const remoteDoc = await buildRemote('doc-1', 'Board', remoteValue, 2);
    api.remoteDocs.set('doc-1', remoteDoc);
    // Keep the cursor page empty to force conflict during push instead of pull.
    api.listDocuments.mockResolvedValue({ items: [], nextCursor: null, hasMore: false });

    const conflicts: SyncConflict[] = [];
    engine.setHandlers({ onConflict: (conflict) => conflicts.push(conflict) });

    await store.saveContent('doc-1', board('local-v2'));
    await engine.syncNow();

    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].documentName).toBe('Board');
    const docs = await store.listDocuments();
    expect(docs).toHaveLength(2);
    const original = await store.getDocument('doc-1');
    expect(original?.dirty).toBe(false);
    expect(original?.content.children[0]).toMatchObject({ id: 'remote-v2' });
    const copy = await store.getDocument(conflicts[0].conflictCopyId);
    expect(copy?.dirty).toBe(true);
    expect(copy?.content.children[0]).toMatchObject({ id: 'local-v2' });

    // Keeping the cloud version removes the conflict copy.
    await engine.resolveConflict('cloud', conflicts[0]);
    expect(await store.getDocument(conflicts[0].conflictCopyId)).toBeNull();
  });

  it('resolving with keep-local pushes the local version back to the server', async () => {
    const { store, api, engine } = createEngine();
    await store.createDocument({ id: 'doc-1', name: 'Board', content: board('v1') });
    await engine.syncNow();
    api.remoteDocs.set('doc-1', await buildRemote('doc-1', 'Board', board('remote'), 2));
    api.listDocuments.mockResolvedValue({ items: [], nextCursor: null, hasMore: false });
    let conflict: SyncConflict | null = null;
    engine.setHandlers({ onConflict: (value) => (conflict = value) });

    await store.saveContent('doc-1', board('local'));
    await engine.syncNow();
    expect(conflict).not.toBeNull();

    await engine.resolveConflict('local', conflict!);
    const remote = api.remoteDocs.get('doc-1');
    expect(remote?.revision).toBe(3);
    expect(remote?.content.elements[0]).toMatchObject({ id: 'local' });
    const original = await store.getDocument('doc-1');
    expect(original?.dirty).toBe(false);
    expect(await store.getDocument(conflict!.conflictCopyId)).toBeNull();
  });

  it('treats a remote rename as a conflict when a local rename is pending', async () => {
    const { store, api, engine } = createEngine();
    await store.createDocument({ id: 'doc-1', name: 'Board', content: board('v1') });
    await engine.syncNow();

    const conflicts: SyncConflict[] = [];
    engine.setHandlers({ onConflict: (value) => conflicts.push(value) });
    api.remoteDocs.set('doc-1', await buildRemote('doc-1', 'Server renamed', board('v1'), 2));
    await store.renameDocument('doc-1', 'Local renamed');

    await engine.syncNow();

    expect(conflicts).toHaveLength(1);
    const original = await store.getDocument('doc-1');
    expect(original?.name).toBe('Server renamed');
    const copy = await store.getDocument(conflicts[0].conflictCopyId);
    expect(copy?.name).toContain('conflict-copy');
  });

  it('creates a conflict copy when remote changed and local is dirty during pull', async () => {
    const { store, api, engine } = createEngine();
    await store.createDocument({ id: 'doc-1', name: 'Board', content: board('v1') });
    await engine.syncNow();

    const conflicts: SyncConflict[] = [];
    engine.setHandlers({ onConflict: (value) => conflicts.push(value) });
    api.remoteDocs.set('doc-1', await buildRemote('doc-1', 'Board', board('remote'), 2));
    await store.saveContent('doc-1', board('local'));

    await engine.syncNow();

    expect(conflicts).toHaveLength(1);
    const original = await store.getDocument('doc-1');
    expect(original?.content.children[0]).toMatchObject({ id: 'remote' });
    const copy = await store.getDocument(conflicts[0].conflictCopyId);
    expect(copy?.content.children[0]).toMatchObject({ id: 'local' });
  });
});
