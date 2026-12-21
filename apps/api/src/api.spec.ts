import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { newDb } from 'pg-mem';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.js';
import { loadConfig, validateConfig } from './config.js';
import { runMigrations, type Database } from './db.js';
import { hashPassword } from './password.js';
import { runCleanup } from './documents.js';

const validContent = (label = 'node') => ({
  type: 'drawnix',
  version: 1,
  source: 'web',
  elements: [{ id: label, type: 'mind' }],
  viewport: { zoom: 1 },
});

describe('api', () => {
  let app: FastifyInstance;
  let db: Database;
  let config = loadConfig({}, process.cwd());

  beforeEach(async () => {
    const mem = newDb();
    const { Pool } = mem.adapters.createPg();
    const pool = new Pool();
    db = {
      query: (text, params) => pool.query(text, params as any[]) as any,
    };
    config = loadConfig({}, process.cwd());
    await runMigrations(db, path.resolve(process.cwd(), 'migrations'));
    await db.query(
      `INSERT INTO users (id, username, password_hash, created_at, updated_at)
       VALUES ($1, $2, $3, now(), now())`,
      [randomUUID(), 'alice', await hashPassword('password-123')]
    );
    await db.query(
      `INSERT INTO users (id, username, password_hash, created_at, updated_at)
       VALUES ($1, $2, $3, now(), now())`,
      [randomUUID(), 'bob', await hashPassword('password-456')]
    );
    app = await buildApp({
      db,
      config,
      secret: 'test-secret',
      cookieSecure: false,
    });
  });

  afterEach(async () => {
    await app.close();
  });

  const login = async (username: string, password: string) => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username, password, deviceName: 'test-device' },
    });
    return response;
  };

  const authHeader = (token: string) => ({ authorization: `Bearer ${token}` });

  it('logs in with seeded credentials and exposes current user and sessions', async () => {
    const bad = await login('alice', 'wrong-password');
    expect(bad.statusCode).toBe(401);
    expect(bad.json().code).toBe('AUTH_INVALID_CREDENTIALS');

    const response = await login('ALICE', 'password-123');
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.user.username).toBe('alice');
    expect(body.accessToken).toBeTruthy();
    const cookies = response.cookies;
    expect(cookies.find((cookie) => cookie.name === 'drawnix_refresh')?.httpOnly).toBe(true);

    const me = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: authHeader(body.accessToken),
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().username).toBe('alice');

    const sessions = await app.inject({
      method: 'GET',
      url: '/api/auth/sessions',
      headers: authHeader(body.accessToken),
    });
    expect(sessions.statusCode).toBe(200);
    expect(sessions.json().items).toHaveLength(1);
    expect(sessions.json().items[0].current).toBe(true);
  });

  it('rotates refresh tokens and revokes session on logout', async () => {
    const loginResponse = await login('alice', 'password-123');
    const refreshCookie = loginResponse.cookies.find((cookie) => cookie.name === 'drawnix_refresh');
    expect(refreshCookie?.value).toBeTruthy();

    const refreshed = await app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      cookies: { drawnix_refresh: refreshCookie!.value },
    });
    expect(refreshed.statusCode).toBe(200);
    expect(refreshed.json().accessToken).toBeTruthy();
    const nextCookie = refreshed.cookies.find((cookie) => cookie.name === 'drawnix_refresh');

    const oldReuse = await app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      cookies: { drawnix_refresh: refreshCookie!.value },
    });
    expect(oldReuse.statusCode).toBe(401);

    const logout = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      cookies: { drawnix_refresh: nextCookie!.value },
    });
    expect(logout.statusCode).toBe(204);

    const afterLogout = await app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      cookies: { drawnix_refresh: nextCookie!.value },
    });
    expect(afterLogout.statusCode).toBe(401);
  });

  it('creates, lists, updates and conflicts documents with optimistic locking', async () => {
    const loginResponse = await login('alice', 'password-123');
    const token = loginResponse.json().accessToken as string;
    const headers = authHeader(token);
    const documentId = randomUUID();

    const created = await app.inject({
      method: 'POST',
      url: '/api/documents',
      headers,
      payload: { id: documentId, name: 'My board', content: validContent() },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().revision).toBe(1);

    const list = await app.inject({ method: 'GET', url: '/api/documents', headers });
    expect(list.statusCode).toBe(200);
    expect(list.json().items).toHaveLength(1);
    expect(list.json().items[0].id).toBe(documentId);
    expect(list.json().items[0].content).toBeUndefined();
    const cursor = list.json().nextCursor;

    const afterCursor = await app.inject({
      method: 'GET',
      url: `/api/documents?cursor=${encodeURIComponent(cursor)}`,
      headers,
    });
    expect(afterCursor.json().items).toHaveLength(0);

    const fetched = await app.inject({
      method: 'GET',
      url: `/api/documents/${documentId}`,
      headers,
    });
    expect(fetched.statusCode).toBe(200);
    expect(fetched.json().content.type).toBe('drawnix');

    const updated = await app.inject({
      method: 'PUT',
      url: `/api/documents/${documentId}`,
      headers,
      payload: {
        name: 'Renamed board',
        content: validContent('updated'),
        base_revision: 1,
      },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().revision).toBe(2);
    expect(updated.json().name).toBe('Renamed board');

    const stale = await app.inject({
      method: 'PUT',
      url: `/api/documents/${documentId}`,
      headers,
      payload: { content: validContent('stale'), base_revision: 1 },
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().code).toBe('DOC_CONFLICT');
    expect(stale.json().currentRevision).toBe(2);
  });

  it('isolates documents between users and supports soft delete/restore', async () => {
    const aliceToken = (await login('alice', 'password-123')).json().accessToken as string;
    const bobToken = (await login('bob', 'password-456')).json().accessToken as string;
    const documentId = randomUUID();

    await app.inject({
      method: 'POST',
      url: '/api/documents',
      headers: authHeader(aliceToken),
      payload: { id: documentId, name: 'Alice doc', content: validContent() },
    });

    const bobGet = await app.inject({
      method: 'GET',
      url: `/api/documents/${documentId}`,
      headers: authHeader(bobToken),
    });
    expect(bobGet.statusCode).toBe(404);

    const bobList = await app.inject({
      method: 'GET',
      url: '/api/documents',
      headers: authHeader(bobToken),
    });
    expect(bobList.json().items).toHaveLength(0);

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/documents/${documentId}`,
      headers: authHeader(aliceToken),
    });
    expect(deleted.statusCode).toBe(200);
    expect(deleted.json().deletedAt).toBeTruthy();
    expect(deleted.json().revision).toBe(2);

    const restored = await app.inject({
      method: 'POST',
      url: `/api/documents/${documentId}/restore`,
      headers: authHeader(aliceToken),
    });
    expect(restored.statusCode).toBe(200);
    expect(restored.json().deletedAt).toBeNull();
    expect(restored.json().revision).toBe(3);
  });

  it('enforces document count quota from config', async () => {
    const token = (await login('alice', 'password-123')).json().accessToken as string;
    const limitedApp = await buildApp({
      db,
      config: {
        ...config,
        limits: { ...config.limits, userMaxDocuments: 1 },
      },
      secret: 'test-secret',
      cookieSecure: false,
    });
    try {
      const first = await limitedApp.inject({
        method: 'POST',
        url: '/api/documents',
        headers: authHeader(token),
        payload: { id: randomUUID(), name: 'One', content: validContent() },
      });
      expect(first.statusCode).toBe(201);
      const second = await limitedApp.inject({
        method: 'POST',
        url: '/api/documents',
        headers: authHeader(token),
        payload: { id: randomUUID(), name: 'Two', content: validContent() },
      });
      expect(second.statusCode).toBe(403);
      expect(second.json().code).toBe('QUOTA_EXCEEDED');
    } finally {
      await limitedApp.close();
    }
  });

  it('cleans up expired trashed documents and revisions', async () => {
    const token = (await login('alice', 'password-123')).json().accessToken as string;
    const headers = authHeader(token);
    const documentId = randomUUID();
    await app.inject({
      method: 'POST',
      url: '/api/documents',
      headers,
      payload: { id: documentId, name: 'Old trash', content: validContent() },
    });
    await app.inject({
      method: 'DELETE',
      url: `/api/documents/${documentId}`,
      headers,
    });
    const oldDate = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString();
    await db.query('UPDATE documents SET deleted_at = $1 WHERE id = $2', [oldDate, documentId]);

    const result = await runCleanup(db, config);
    expect(result.deletedDocuments).toBeGreaterThanOrEqual(1);
    const fetched = await app.inject({
      method: 'GET',
      url: `/api/documents/${documentId}`,
      headers,
    });
    expect(fetched.statusCode).toBe(404);
  });

  it('rejects invalid content and enforces doc size limit', async () => {
    const token = (await login('alice', 'password-123')).json().accessToken as string;
    const headers = authHeader(token);

    const invalid = await app.inject({
      method: 'POST',
      url: '/api/documents',
      headers,
      payload: { id: randomUUID(), name: 'Bad', content: { type: 'other' } },
    });
    expect(invalid.statusCode).toBe(400);

    const limitedConfig = {
      ...config,
      limits: { ...config.limits, documentMaxBytes: 10 },
    };
    const limitedApp = await buildApp({
      db,
      config: limitedConfig,
      secret: 'test-secret',
      cookieSecure: false,
    });
    try {
      const tooLarge = await limitedApp.inject({
        method: 'POST',
        url: '/api/documents',
        headers,
        payload: { id: randomUUID(), name: 'Too big', content: validContent() },
      });
      expect(tooLarge.statusCode).toBe(413);
      expect(tooLarge.json().code).toBe('DOC_TOO_LARGE');
    } finally {
      await limitedApp.close();
    }
  });

  it('validates config values', () => {
    expect(() => validateConfig({})).toThrow();
    expect(validateConfig(JSON.parse(JSON.stringify(config))).limits.trashRetentionDays).toBe(30);
  });
});
