import { AppValue } from './ports';
import { KeyValueStorage, LocalDocumentStore } from './store';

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

const board = (id: string): AppValue =>
  ({
    children: [{ id }],
    viewport: { zoom: 1 },
  }) as unknown as AppValue;

describe('LocalDocumentStore', () => {
  it('creates and lists documents sorted by update time', async () => {
    const store = new LocalDocumentStore(new MemoryStorage());
    const first = await store.createDocument({
      id: 'doc-1',
      name: 'First',
      content: board('a'),
      createdAt: 1,
      updatedAt: 1,
    });
    const second = await store.createDocument({
      id: 'doc-2',
      name: 'Second',
      content: board('b'),
      createdAt: 2,
      updatedAt: 2,
    });

    expect(first.dirty).toBe(true);
    expect((await store.listDocuments()).map((doc) => doc.id)).toEqual([second.id, first.id]);
  });

  it('saves content only when it changes', async () => {
    const store = new LocalDocumentStore(new MemoryStorage());
    const created = await store.createDocument({ id: 'doc-1', name: 'Doc', content: board('a') });
    const same = await store.saveContent(created.id, board('a'));
    expect(same?.updatedAt).toBe(created.updatedAt);

    const changed = await store.saveContent(created.id, board('b'));
    expect(changed?.dirty).toBe(true);
    expect(changed?.contentHash).not.toBe(created.contentHash);
  });

  it('renames, duplicates, soft deletes and restores', async () => {
    const store = new LocalDocumentStore(new MemoryStorage());
    await store.createDocument({ id: 'doc-1', name: 'Doc', content: board('a') });

    const renamed = await store.renameDocument('doc-1', 'Renamed');
    expect(renamed?.name).toBe('Renamed');

    const duplicate = await store.duplicateDocument('doc-1', 'Copy');
    expect(duplicate?.id).not.toBe('doc-1');
    expect(duplicate?.name).toBe('Copy');

    await store.softDeleteDocument('doc-1');
    expect(await store.listDocuments()).toHaveLength(1);
    expect(await store.listDocuments({ includeDeleted: true })).toHaveLength(2);

    const restored = await store.restoreDocument('doc-1');
    expect(restored?.deletedAt).toBeNull();
    expect(await store.listDocuments()).toHaveLength(2);
  });

  it('keeps empty placeholder documents clean until content is added', async () => {
    const store = new LocalDocumentStore(new MemoryStorage());
    const created = await store.createDocument({
      id: 'placeholder',
      name: 'Untitled',
      content: { children: [], viewport: { zoom: 1 } } as unknown as AppValue,
      dirty: false,
      placeholder: true,
    });
    expect(created.dirty).toBe(false);

    const viewportOnly = await store.saveContent('placeholder', {
      children: [],
      viewport: { zoom: 2 },
    } as unknown as AppValue);
    expect(viewportOnly?.dirty).toBe(false);
    expect(viewportOnly?.placeholder).toBe(true);

    const withContent = await store.saveContent('placeholder', board('node'));
    expect(withContent?.dirty).toBe(true);
    expect(withContent?.placeholder).toBe(false);
  });

  it('persists active document and sync metadata', async () => {
    const storage = new MemoryStorage();
    const store = new LocalDocumentStore(storage);
    await store.createDocument({ id: 'doc-1', name: 'Doc', content: board('a') });

    await store.setActiveDocument('doc-1');
    await store.setSyncMeta({ syncCursor: 'cursor-1', lastSyncAt: 100 });

    const reloaded = new LocalDocumentStore(storage);
    expect(await reloaded.getAppMeta()).toEqual({
      activeDocumentId: 'doc-1',
      syncCursor: 'cursor-1',
      lastSyncAt: 100,
    });
  });
});
