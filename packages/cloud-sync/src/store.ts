import { AppValue } from './ports';
import { hashBoardValue } from './format';

export interface KeyValueStorage {
  getItem<T>(key: string): Promise<T | null>;
  setItem<T>(key: string, value: T): Promise<T | null>;
  removeItem(key: string): Promise<void>;
}

export type LocalDocumentMeta = {
  id: string;
  name: string;
  contentHash: string;
  serverRevision: number;
  dirty: boolean;
  createdAt: number;
  updatedAt: number;
  lastSyncedAt: number | null;
  lastDevice: string | null;
  deletedAt: number | null;
  placeholder?: boolean;
};

export type LocalDocument = LocalDocumentMeta & {
  content: AppValue;
};

export type LocalAppMeta = {
  activeDocumentId: string | null;
  syncCursor: string | null;
  lastSyncAt: number | null;
};

export type CreateDocumentInput = {
  id?: string;
  name: string;
  content?: AppValue;
  dirty?: boolean;
  serverRevision?: number;
  createdAt?: number;
  updatedAt?: number;
  deletedAt?: number | null;
  lastSyncedAt?: number | null;
  lastDevice?: string | null;
  contentHash?: string;
  placeholder?: boolean;
};

export type UpdateSyncFields = Partial<
  Pick<
    LocalDocumentMeta,
    'serverRevision' | 'dirty' | 'lastSyncedAt' | 'lastDevice' | 'contentHash'
  >
>;

export type RemoteDocumentSnapshot = {
  id: string;
  name: string;
  contentHash: string;
  revision: number;
  updatedAt: string | number;
  createdAt?: string | number;
  deletedAt?: string | number | null;
  lastDevice?: string | null;
  content?: AppValue;
};

const KEYS = {
  index: 'documents:index',
  metaPrefix: 'documents:meta:',
  contentPrefix: 'documents:content:',
  appMeta: 'app:meta',
};

export const EMPTY_BOARD_VALUE: AppValue = {
  children: [],
  viewport: { zoom: 1 },
};

export const createDocumentId = (): string => {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `doc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
};

const metaKey = (id: string) => `${KEYS.metaPrefix}${id}`;
const contentKey = (id: string) => `${KEYS.contentPrefix}${id}`;

export class LocalDocumentStore {
  private chain: Promise<unknown> = Promise.resolve();

  constructor(private readonly storage: KeyValueStorage) {}

  private run<T>(task: () => Promise<T>): Promise<T> {
    const next = this.chain.then(task, task);
    this.chain = next.catch(() => undefined);
    return next;
  }

  private async readIndex(): Promise<string[]> {
    return (await this.storage.getItem<string[]>(KEYS.index)) ?? [];
  }

  private async readAppMeta(): Promise<LocalAppMeta> {
    const meta = await this.storage.getItem<LocalAppMeta>(KEYS.appMeta);
    return {
      activeDocumentId: meta?.activeDocumentId ?? null,
      syncCursor: meta?.syncCursor ?? null,
      lastSyncAt: meta?.lastSyncAt ?? null,
    };
  }

  listDocuments(options: { includeDeleted?: boolean } = {}): Promise<LocalDocumentMeta[]> {
    return this.run(async () => {
      const ids = await this.readIndex();
      const metas = await Promise.all(
        ids.map((id) => this.storage.getItem<LocalDocumentMeta>(metaKey(id)))
      );
      return metas
        .filter((meta): meta is LocalDocumentMeta => meta !== null)
        .filter((meta) => options.includeDeleted || meta.deletedAt === null)
        .sort((a, b) => b.updatedAt - a.updatedAt);
    });
  }

  getDocument(id: string): Promise<LocalDocument | null> {
    return this.run(async () => {
      const [meta, content] = await Promise.all([
        this.storage.getItem<LocalDocumentMeta>(metaKey(id)),
        this.storage.getItem<AppValue>(contentKey(id)),
      ]);
      if (!meta || !content) {
        return null;
      }
      return { ...meta, content };
    });
  }

  createDocument(input: CreateDocumentInput): Promise<LocalDocument> {
    return this.run(async () => {
      const now = Date.now();
      const id = input.id ?? createDocumentId();
      const content = input.content ?? EMPTY_BOARD_VALUE;
      const contentHash = input.contentHash ?? (await hashBoardValue(content));
      const meta: LocalDocumentMeta = {
        id,
        name: input.name,
        contentHash,
        serverRevision: input.serverRevision ?? 0,
        dirty: input.dirty ?? true,
        createdAt: input.createdAt ?? now,
        updatedAt: input.updatedAt ?? now,
        lastSyncedAt: input.lastSyncedAt ?? null,
        lastDevice: input.lastDevice ?? null,
        deletedAt: input.deletedAt ?? null,
        placeholder: input.placeholder ?? false,
      };
      await this.storage.setItem(contentKey(id), content);
      await this.storage.setItem(metaKey(id), meta);
      const index = await this.readIndex();
      if (!index.includes(id)) {
        await this.storage.setItem(KEYS.index, [...index, id]);
      }
      return { ...meta, content };
    });
  }

  saveContent(id: string, content: AppValue): Promise<LocalDocument | null> {
    return this.run(async () => {
      const meta = await this.storage.getItem<LocalDocumentMeta>(metaKey(id));
      if (!meta) {
        return null;
      }
      const hasElements = (content.children?.length ?? 0) > 0;
      if (meta.placeholder && !hasElements) {
        return { ...meta, content };
      }
      const contentHash = await hashBoardValue(content);
      if (contentHash === meta.contentHash) {
        return { ...meta, content };
      }
      const nextMeta: LocalDocumentMeta = {
        ...meta,
        contentHash,
        updatedAt: Date.now(),
        dirty: true,
        ...(meta.placeholder && hasElements ? { placeholder: false } : {}),
      };
      await this.storage.setItem(contentKey(id), content);
      await this.storage.setItem(metaKey(id), nextMeta);
      return { ...nextMeta, content };
    });
  }

  renameDocument(id: string, name: string): Promise<LocalDocumentMeta | null> {
    return this.run(async () => {
      const meta = await this.storage.getItem<LocalDocumentMeta>(metaKey(id));
      if (!meta) {
        return null;
      }
      const nextMeta: LocalDocumentMeta = {
        ...meta,
        name,
        placeholder: false,
        updatedAt: Date.now(),
        dirty: true,
      };
      await this.storage.setItem(metaKey(id), nextMeta);
      return nextMeta;
    });
  }

  duplicateDocument(id: string, name: string): Promise<LocalDocument | null> {
    return this.run(async () => {
      const [meta, content] = await Promise.all([
        this.storage.getItem<LocalDocumentMeta>(metaKey(id)),
        this.storage.getItem<AppValue>(contentKey(id)),
      ]);
      if (!meta || !content) {
        return null;
      }
      const now = Date.now();
      const newId = createDocumentId();
      const newMeta: LocalDocumentMeta = {
        ...meta,
        id: newId,
        name,
        serverRevision: 0,
        dirty: true,
        createdAt: now,
        updatedAt: now,
        lastSyncedAt: null,
        lastDevice: null,
        deletedAt: null,
        placeholder: false,
      };
      await this.storage.setItem(contentKey(newId), content);
      await this.storage.setItem(metaKey(newId), newMeta);
      const index = await this.readIndex();
      await this.storage.setItem(KEYS.index, [...index, newId]);
      return { ...newMeta, content };
    });
  }

  softDeleteDocument(id: string): Promise<LocalDocumentMeta | null> {
    return this.run(async () => {
      const meta = await this.storage.getItem<LocalDocumentMeta>(metaKey(id));
      if (!meta) {
        return null;
      }
      const now = Date.now();
      const nextMeta: LocalDocumentMeta = {
        ...meta,
        deletedAt: now,
        updatedAt: now,
        dirty: true,
      };
      await this.storage.setItem(metaKey(id), nextMeta);
      return nextMeta;
    });
  }

  restoreDocument(id: string): Promise<LocalDocumentMeta | null> {
    return this.run(async () => {
      const meta = await this.storage.getItem<LocalDocumentMeta>(metaKey(id));
      if (!meta) {
        return null;
      }
      const now = Date.now();
      const nextMeta: LocalDocumentMeta = {
        ...meta,
        deletedAt: null,
        updatedAt: now,
        dirty: true,
      };
      await this.storage.setItem(metaKey(id), nextMeta);
      return nextMeta;
    });
  }

  removeDocument(id: string): Promise<void> {
    return this.run(async () => {
      const index = await this.readIndex();
      await this.storage.removeItem(metaKey(id));
      await this.storage.removeItem(contentKey(id));
      await this.storage.setItem(
        KEYS.index,
        index.filter((item) => item !== id)
      );
      const appMeta = await this.readAppMeta();
      if (appMeta.activeDocumentId === id) {
        await this.storage.setItem(KEYS.appMeta, { ...appMeta, activeDocumentId: null });
      }
    });
  }

  updateSyncFields(id: string, fields: UpdateSyncFields): Promise<LocalDocumentMeta | null> {
    return this.run(async () => {
      const meta = await this.storage.getItem<LocalDocumentMeta>(metaKey(id));
      if (!meta) {
        return null;
      }
      const nextMeta: LocalDocumentMeta = { ...meta, ...fields };
      await this.storage.setItem(metaKey(id), nextMeta);
      return nextMeta;
    });
  }

  acknowledgeSync(
    id: string,
    input: {
      sentContentHash: string;
      serverRevision: number;
      serverContentHash: string;
      lastDevice?: string | null;
    }
  ): Promise<LocalDocumentMeta | null> {
    return this.run(async () => {
      const meta = await this.storage.getItem<LocalDocumentMeta>(metaKey(id));
      if (!meta) {
        return null;
      }
      const unchangedSincePush = meta.contentHash === input.sentContentHash;
      const nextMeta: LocalDocumentMeta = {
        ...meta,
        serverRevision: input.serverRevision,
        lastSyncedAt: Date.now(),
        lastDevice: input.lastDevice ?? meta.lastDevice,
        ...(unchangedSincePush
          ? { contentHash: input.serverContentHash, dirty: false }
          : { dirty: true }),
      };
      await this.storage.setItem(metaKey(id), nextMeta);
      return nextMeta;
    });
  }

  applyRemoteDocument(remote: RemoteDocumentSnapshot): Promise<LocalDocument | null> {
    return this.run(async () => {
      const now = Date.now();
      const updatedAt = new Date(remote.updatedAt).getTime();
      const createdAt =
        remote.createdAt !== undefined ? new Date(remote.createdAt).getTime() : updatedAt;
      const deletedAt =
        remote.deletedAt === null || remote.deletedAt === undefined
          ? null
          : new Date(remote.deletedAt).getTime();
      const meta = await this.storage.getItem<LocalDocumentMeta>(metaKey(remote.id));

      if (meta) {
        const existingContent = await this.storage.getItem<AppValue>(contentKey(remote.id));
        const content = remote.content ?? existingContent;
        if (!content) {
          return null;
        }
        if (remote.content !== undefined) {
          await this.storage.setItem(contentKey(remote.id), remote.content);
        }
        const nextMeta: LocalDocumentMeta = {
          ...meta,
          name: remote.name,
          contentHash: remote.contentHash,
          serverRevision: remote.revision,
          dirty: false,
          createdAt: Number.isFinite(createdAt) ? createdAt : meta.createdAt,
          updatedAt: Number.isFinite(updatedAt) ? updatedAt : meta.updatedAt,
          deletedAt,
          lastSyncedAt: now,
          lastDevice: remote.lastDevice ?? meta.lastDevice,
          placeholder: false,
        };
        await this.storage.setItem(metaKey(remote.id), nextMeta);
        return { ...nextMeta, content };
      }

      if (!remote.content) {
        return null;
      }
      const newMeta: LocalDocumentMeta = {
        id: remote.id,
        name: remote.name,
        contentHash: remote.contentHash,
        serverRevision: remote.revision,
        dirty: false,
        createdAt: Number.isFinite(createdAt) ? createdAt : now,
        updatedAt: Number.isFinite(updatedAt) ? updatedAt : now,
        lastSyncedAt: now,
        lastDevice: remote.lastDevice ?? null,
        deletedAt,
        placeholder: false,
      };
      await this.storage.setItem(contentKey(remote.id), remote.content);
      await this.storage.setItem(metaKey(remote.id), newMeta);
      const index = await this.readIndex();
      if (!index.includes(remote.id)) {
        await this.storage.setItem(KEYS.index, [...index, remote.id]);
      }
      return { ...newMeta, content: remote.content };
    });
  }

  getAppMeta(): Promise<LocalAppMeta> {
    return this.run(() => this.readAppMeta());
  }

  setActiveDocument(id: string | null): Promise<void> {
    return this.run(async () => {
      const appMeta = await this.readAppMeta();
      await this.storage.setItem(KEYS.appMeta, { ...appMeta, activeDocumentId: id });
    });
  }

  setSyncMeta(fields: Partial<Pick<LocalAppMeta, 'syncCursor' | 'lastSyncAt'>>): Promise<void> {
    return this.run(async () => {
      const appMeta = await this.readAppMeta();
      await this.storage.setItem(KEYS.appMeta, { ...appMeta, ...fields });
    });
  }
}
