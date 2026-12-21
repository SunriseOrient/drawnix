import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AppConfig } from './config.js';
import type { Database } from './db.js';
import { ApiError, badRequest, conflict, notFound } from './errors.js';
import { requireAuth } from './auth.js';

export type DocumentRow = {
  id: string;
  owner_id: string;
  name: string;
  revision: number;
  content: unknown;
  content_hash: string;
  size: number;
  last_device: string | null;
  created_at: Date | string;
  updated_at: Date | string;
  deleted_at: Date | string | null;
};

export type DocumentMeta = {
  id: string;
  name: string;
  revision: number;
  contentHash: string;
  size: number;
  lastDevice: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
};

export type DocumentMetaWithContent = DocumentMeta & { content: unknown };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const toIso = (value: Date | string): string =>
  value instanceof Date ? value.toISOString() : new Date(value).toISOString();

const toMeta = (row: DocumentRow): DocumentMeta => ({
  id: row.id,
  name: row.name,
  revision: Number(row.revision),
  contentHash: row.content_hash,
  size: Number(row.size),
  lastDevice: row.last_device,
  createdAt: toIso(row.created_at),
  updatedAt: toIso(row.updated_at),
  deletedAt: row.deleted_at ? toIso(row.deleted_at) : null,
});

export const isValidDrawnixContent = (content: unknown): content is Record<string, unknown> => {
  if (!content || typeof content !== 'object' || Array.isArray(content)) {
    return false;
  }
  const candidate = content as Record<string, unknown>;
  return (
    candidate.type === 'drawnix' &&
    Array.isArray(candidate.elements) &&
    typeof candidate.viewport === 'object' &&
    candidate.viewport !== null
  );
};

const serializeContent = (content: unknown): { serialized: string; size: number; hash: string } => {
  const serialized = JSON.stringify(content);
  const size = Buffer.byteLength(serialized, 'utf8');
  const hash = createHash('sha256').update(serialized).digest('hex');
  return { serialized, size, hash };
};

const validateName = (name: unknown): string => {
  if (typeof name !== 'string') {
    throw badRequest('name must be a string');
  }
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 200) {
    throw badRequest('name must be between 1 and 200 characters');
  }
  return trimmed;
};

const assertDocumentSize = (size: number, config: AppConfig): void => {
  if (size > config.limits.documentMaxBytes) {
    throw new ApiError(413, 'DOC_TOO_LARGE', 'Document exceeds the maximum allowed size');
  }
};

const getQuota = async (
  db: Database,
  ownerId: string
): Promise<{ count: number; totalBytes: number }> => {
  const result = await db.query<{ count: string | number; total: string | number | null }>(
    `SELECT count(*) AS count, coalesce(sum(size), 0) AS total
     FROM documents
     WHERE owner_id = $1 AND deleted_at IS NULL`,
    [ownerId]
  );
  const row = result.rows[0];
  return {
    count: Number(row?.count ?? 0),
    totalBytes: Number(row?.total ?? 0),
  };
};

const assertQuota = (
  config: AppConfig,
  quota: { count: number; totalBytes: number },
  addCount: number,
  addBytes: number,
  removeBytes = 0
): void => {
  if (quota.count + addCount > config.limits.userMaxDocuments) {
    throw new ApiError(403, 'QUOTA_EXCEEDED', 'Document count quota exceeded');
  }
  if (quota.totalBytes - removeBytes + addBytes > config.limits.userMaxTotalBytes) {
    throw new ApiError(403, 'QUOTA_EXCEEDED', 'Storage quota exceeded');
  }
};

type CursorPayload = { updatedAt: string; id: string };

const encodeCursor = (meta: Pick<DocumentMeta, 'updatedAt' | 'id'>): string =>
  Buffer.from(JSON.stringify({ updatedAt: meta.updatedAt, id: meta.id })).toString('base64url');

const decodeCursor = (value: unknown): CursorPayload | null => {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  if (typeof value !== 'string') {
    throw badRequest('Invalid cursor');
  }
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as CursorPayload;
    if (typeof parsed.updatedAt !== 'string' || typeof parsed.id !== 'string') {
      throw new Error('bad cursor');
    }
    return parsed;
  } catch {
    throw badRequest('Invalid cursor');
  }
};

const getDeviceName = (request: FastifyRequest, body?: Record<string, unknown>): string | null => {
  const header = request.headers['x-device-name'];
  const headerValue = Array.isArray(header) ? header[0] : header;
  const candidate =
    typeof headerValue === 'string' && headerValue.trim()
      ? headerValue.trim()
      : typeof body?.deviceName === 'string' && body.deviceName.trim()
        ? body.deviceName.trim()
        : null;
  return candidate ? candidate.slice(0, 80) : null;
};

const pruneDocumentRevisions = async (
  db: Database,
  documentId: string,
  config: AppConfig
): Promise<void> => {
  const cutoff = new Date(
    Date.now() - config.limits.revisionRetentionDays * 24 * 60 * 60 * 1000
  ).toISOString();
  await db.query('DELETE FROM document_revisions WHERE document_id = $1 AND created_at < $2', [
    documentId,
    cutoff,
  ]);
  await db.query(
    `DELETE FROM document_revisions
     WHERE document_id = $1
       AND id NOT IN (
         SELECT id FROM document_revisions
         WHERE document_id = $1
         ORDER BY revision DESC
         LIMIT $2
       )`,
    [documentId, config.limits.revisionMaxCount]
  );
};

export const runCleanup = async (
  db: Database,
  config: AppConfig
): Promise<{ deletedDocuments: number; deletedRevisions: number }> => {
  const trashCutoff = new Date(
    Date.now() - config.limits.trashRetentionDays * 24 * 60 * 60 * 1000
  ).toISOString();
  const deletedDocuments = await db.query(
    'DELETE FROM documents WHERE deleted_at IS NOT NULL AND deleted_at < $1 RETURNING id',
    [trashCutoff]
  );

  const revisionCutoff = new Date(
    Date.now() - config.limits.revisionRetentionDays * 24 * 60 * 60 * 1000
  ).toISOString();
  const deletedByAge = await db.query(
    'DELETE FROM document_revisions WHERE created_at < $1 RETURNING id',
    [revisionCutoff]
  );
  const deletedByCount = await db.query(
    `DELETE FROM document_revisions
     WHERE id IN (
       SELECT id FROM (
         SELECT id, ROW_NUMBER() OVER (PARTITION BY document_id ORDER BY revision DESC) AS rn
         FROM document_revisions
       ) ranked
       WHERE rn > $1
     )
     RETURNING id`,
    [config.limits.revisionMaxCount]
  );

  return {
    deletedDocuments: deletedDocuments.rowCount ?? deletedDocuments.rows.length,
    deletedRevisions:
      (deletedByAge.rowCount ?? deletedByAge.rows.length) +
      (deletedByCount.rowCount ?? deletedByCount.rows.length),
  };
};

export type DocumentsContext = {
  db: Database;
  config: AppConfig;
  secret: string;
};

export const DocumentsService = {
  async list(
    ctx: DocumentsContext,
    ownerId: string,
    query: { cursor?: unknown; limit?: unknown }
  ): Promise<{ items: DocumentMeta[]; nextCursor: string | null; hasMore: boolean }> {
    const cursor = decodeCursor(query.cursor);
    const parsedLimit = Number(query.limit);
    const limit =
      Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 500) : 200;
    const fetchLimit = limit + 1;

    let rows: DocumentRow[];
    if (cursor) {
      const result = await ctx.db.query<DocumentRow>(
        `SELECT * FROM documents
         WHERE owner_id = $1
           AND (updated_at > $2::timestamptz OR (updated_at = $2::timestamptz AND id > $3::uuid))
         ORDER BY updated_at ASC, id ASC
         LIMIT $4`,
        [ownerId, cursor.updatedAt, cursor.id, fetchLimit]
      );
      rows = result.rows;
    } else {
      const result = await ctx.db.query<DocumentRow>(
        `SELECT * FROM documents
         WHERE owner_id = $1
         ORDER BY updated_at ASC, id ASC
         LIMIT $2`,
        [ownerId, fetchLimit]
      );
      rows = result.rows;
    }

    const hasMore = rows.length > limit;
    const items = rows.slice(0, limit).map(toMeta);
    return {
      items,
      nextCursor: items.length > 0 ? encodeCursor(items[items.length - 1]) : null,
      hasMore,
    };
  },

  async create(
    ctx: DocumentsContext,
    ownerId: string,
    body: Record<string, unknown>,
    deviceName: string | null
  ): Promise<DocumentMeta> {
    if (typeof body.id !== 'string' || !UUID_RE.test(body.id)) {
      throw badRequest('id must be a valid UUID');
    }
    const name = validateName(body.name);
    if (!isValidDrawnixContent(body.content)) {
      throw badRequest('content must be a valid drawnix document');
    }
    const { serialized, size, hash } = serializeContent(body.content);
    assertDocumentSize(size, ctx.config);

    const existing = await ctx.db.query<DocumentRow>('SELECT * FROM documents WHERE id = $1', [
      body.id,
    ]);
    if (existing.rows[0]) {
      const row = existing.rows[0];
      if (row.owner_id === ownerId) {
        throw conflict(Number(row.revision), toMeta(row));
      }
      throw new ApiError(409, 'DOC_CONFLICT', 'Document id already exists');
    }

    const quota = await getQuota(ctx.db, ownerId);
    assertQuota(ctx.config, quota, 1, size);

    const result = await ctx.db.query<DocumentRow>(
      `INSERT INTO documents
        (id, owner_id, name, revision, content, content_hash, size, last_device, created_at, updated_at)
       VALUES ($1, $2, $3, 1, $4, $5, $6, $7, now(), now())
       RETURNING *`,
      [body.id, ownerId, name, serialized, hash, size, deviceName]
    );
    const row = result.rows[0];
    await ctx.db.query(
      `INSERT INTO document_revisions
        (document_id, revision, content, content_hash, device_name, created_at)
       VALUES ($1, $2, $3, $4, $5, now())`,
      [row.id, row.revision, serialized, hash, deviceName]
    );
    return toMeta(row);
  },

  async get(ctx: DocumentsContext, ownerId: string, id: string): Promise<DocumentMetaWithContent> {
    const result = await ctx.db.query<DocumentRow>(
      'SELECT * FROM documents WHERE id = $1 AND owner_id = $2',
      [id, ownerId]
    );
    const row = result.rows[0];
    if (!row) {
      throw notFound();
    }
    return { ...toMeta(row), content: row.content };
  },

  async update(
    ctx: DocumentsContext,
    ownerId: string,
    id: string,
    body: Record<string, unknown>,
    deviceName: string | null
  ): Promise<DocumentMeta> {
    if (typeof body.base_revision !== 'number' || !Number.isInteger(body.base_revision)) {
      throw badRequest('base_revision must be an integer');
    }
    if (!isValidDrawnixContent(body.content)) {
      throw badRequest('content must be a valid drawnix document');
    }

    const currentResult = await ctx.db.query<DocumentRow>(
      'SELECT * FROM documents WHERE id = $1 AND owner_id = $2',
      [id, ownerId]
    );
    const current = currentResult.rows[0];
    if (!current || current.deleted_at) {
      throw notFound();
    }
    if (Number(current.revision) !== body.base_revision) {
      throw conflict(Number(current.revision), toMeta(current));
    }

    const name = body.name === undefined ? current.name : validateName(body.name);
    const { serialized, size, hash } = serializeContent(body.content);
    assertDocumentSize(size, ctx.config);

    const quota = await getQuota(ctx.db, ownerId);
    assertQuota(ctx.config, quota, 0, size, Number(current.size));

    if (hash === current.content_hash && name === current.name) {
      return toMeta(current);
    }

    const result = await ctx.db.query<DocumentRow>(
      `UPDATE documents
       SET name = $1, content = $2, content_hash = $3, size = $4,
           revision = revision + 1, updated_at = now(), last_device = $5
       WHERE id = $6 AND owner_id = $7 AND revision = $8 AND deleted_at IS NULL
       RETURNING *`,
      [name, serialized, hash, size, deviceName, id, ownerId, body.base_revision]
    );
    const updated = result.rows[0];
    if (!updated) {
      const latest = await ctx.db.query<DocumentRow>(
        'SELECT * FROM documents WHERE id = $1 AND owner_id = $2',
        [id, ownerId]
      );
      if (!latest.rows[0]) {
        throw notFound();
      }
      throw conflict(Number(latest.rows[0].revision), toMeta(latest.rows[0]));
    }

    if (hash !== current.content_hash) {
      const latestRevision = await ctx.db.query<{ created_at: Date | string }>(
        `SELECT created_at FROM document_revisions
         WHERE document_id = $1 ORDER BY revision DESC LIMIT 1`,
        [id]
      );
      const lastCreatedAt = latestRevision.rows[0]?.created_at;
      const minIntervalMs = ctx.config.limits.revisionMinIntervalMinutes * 60 * 1000;
      const shouldRecord =
        !lastCreatedAt || Date.now() - new Date(lastCreatedAt).getTime() >= minIntervalMs;
      if (shouldRecord) {
        await ctx.db.query(
          `INSERT INTO document_revisions
            (document_id, revision, content, content_hash, device_name, created_at)
           VALUES ($1, $2, $3, $4, $5, now())`,
          [id, updated.revision, serialized, hash, deviceName]
        );
      }
      await pruneDocumentRevisions(ctx.db, id, ctx.config);
    }

    return toMeta(updated);
  },

  async softDelete(ctx: DocumentsContext, ownerId: string, id: string): Promise<DocumentMeta> {
    const result = await ctx.db.query<DocumentRow>(
      `UPDATE documents
       SET deleted_at = now(), updated_at = now(), revision = revision + 1
       WHERE id = $1 AND owner_id = $2 AND deleted_at IS NULL
       RETURNING *`,
      [id, ownerId]
    );
    const row = result.rows[0];
    if (!row) {
      const existing = await ctx.db.query<DocumentRow>(
        'SELECT * FROM documents WHERE id = $1 AND owner_id = $2',
        [id, ownerId]
      );
      if (!existing.rows[0]) {
        throw notFound();
      }
      return toMeta(existing.rows[0]);
    }
    return toMeta(row);
  },

  async restore(ctx: DocumentsContext, ownerId: string, id: string): Promise<DocumentMeta> {
    const existingResult = await ctx.db.query<DocumentRow>(
      'SELECT * FROM documents WHERE id = $1 AND owner_id = $2',
      [id, ownerId]
    );
    const existing = existingResult.rows[0];
    if (!existing) {
      throw notFound();
    }
    if (!existing.deleted_at) {
      return toMeta(existing);
    }
    const quota = await getQuota(ctx.db, ownerId);
    assertQuota(ctx.config, quota, 1, Number(existing.size));
    const result = await ctx.db.query<DocumentRow>(
      `UPDATE documents
       SET deleted_at = NULL, updated_at = now(), revision = revision + 1
       WHERE id = $1 AND owner_id = $2
       RETURNING *`,
      [id, ownerId]
    );
    return toMeta(result.rows[0]);
  },
};

export const registerDocumentRoutes = (app: FastifyInstance, ctx: DocumentsContext): void => {
  app.get('/api/documents', async (request) => {
    const auth = requireAuth(request, ctx.secret);
    const query = (request.query ?? {}) as Record<string, unknown>;
    return DocumentsService.list(ctx, auth.sub, query);
  });

  app.post('/api/documents', async (request, reply) => {
    const auth = requireAuth(request, ctx.secret);
    const body = (request.body ?? {}) as Record<string, unknown>;
    const meta = await DocumentsService.create(ctx, auth.sub, body, getDeviceName(request, body));
    return reply.code(201).send(meta);
  });

  app.get('/api/documents/:id', async (request) => {
    const auth = requireAuth(request, ctx.secret);
    const { id } = request.params as { id: string };
    return DocumentsService.get(ctx, auth.sub, id);
  });

  app.put('/api/documents/:id', async (request) => {
    const auth = requireAuth(request, ctx.secret);
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as Record<string, unknown>;
    return DocumentsService.update(ctx, auth.sub, id, body, getDeviceName(request, body));
  });

  app.delete('/api/documents/:id', async (request) => {
    const auth = requireAuth(request, ctx.secret);
    const { id } = request.params as { id: string };
    return DocumentsService.softDelete(ctx, auth.sub, id);
  });

  app.post('/api/documents/:id/restore', async (request) => {
    const auth = requireAuth(request, ctx.secret);
    const { id } = request.params as { id: string };
    return DocumentsService.restore(ctx, auth.sub, id);
  });
};
