import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { runMigrations, type Database } from './db.js';
import { runCleanup } from './documents.js';

const loadDotEnv = (filePath: string): void => {
  if (!fs.existsSync(filePath)) {
    return;
  }
  const contents = fs.readFileSync(filePath, 'utf8');
  for (const line of contents.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const index = trimmed.indexOf('=');
    if (index <= 0) {
      continue;
    }
    const key = trimmed.slice(0, index).trim();
    let value = trimmed.slice(index + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
};

const main = async () => {
  const cwd = process.cwd();
  loadDotEnv(path.resolve(cwd, '.env'));
  const config = loadConfig(process.env, cwd);
  const databaseUrl =
    process.env.DATABASE_URL || 'postgres://drawnix:drawnix@localhost:5432/drawnix';
  const nodeEnv = process.env.NODE_ENV || 'development';
  const secret = process.env.SESSION_SECRET || '';
  if (!secret) {
    if (nodeEnv === 'production') {
      throw new Error('SESSION_SECRET is required in production');
    }
    console.warn('SESSION_SECRET is not set, using an insecure development secret');
  }
  const sessionSecret = secret || 'drawnix-dev-session-secret';

  const useMemoryDb =
    process.env.USE_MEMORY_DB === 'true' || (!process.env.DATABASE_URL && nodeEnv !== 'production');
  let db: Database;
  let closeDatabase: () => Promise<void>;

  if (useMemoryDb) {
    const { createMemoryDatabase, DEV_DEFAULT_USERNAME, DEV_DEFAULT_PASSWORD } =
      await import('./memory-db.js');
    db = await createMemoryDatabase();
    closeDatabase = async () => undefined;
    console.log(
      `Using in-memory dev database. Login: ${process.env.DEV_SEED_USER || DEV_DEFAULT_USERNAME} / ${
        process.env.DEV_SEED_PASSWORD || DEV_DEFAULT_PASSWORD
      }`
    );
  } else {
    const pool = new Pool({ connectionString: databaseUrl });
    db = {
      query: (text, params) => pool.query(text, params as any[]) as any,
    };
    await runMigrations(db, path.resolve(cwd, 'migrations'));
    closeDatabase = () => pool.end();
  }

  const app = await buildApp(
    {
      db,
      config,
      secret: sessionSecret,
      cookieSecure: process.env.COOKIE_SECURE === 'true',
    },
    {
      webDistDir: process.env.WEB_DIST_DIR || null,
      logger: false,
    }
  );

  const cleanupTimer = setInterval(
    () => {
      runCleanup(db, config).catch((error) => {
        console.error('Cleanup failed', error);
      });
    },
    config.cleanup.intervalMinutes * 60 * 1000
  );
  cleanupTimer.unref();

  await app.listen({ port: config.server.port, host: config.server.host });
  console.log(`Drawnix API listening on http://${config.server.host}:${config.server.port}`);

  const shutdown = async () => {
    clearInterval(cleanupTimer);
    await app.close();
    await closeDatabase();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
