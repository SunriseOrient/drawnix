import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { newDb } from 'pg-mem';
import { runMigrations, type Database } from './db.js';
import { hashPassword } from './password.js';

export const DEV_DEFAULT_USERNAME = 'admin';
export const DEV_DEFAULT_PASSWORD = 'drawnix123';

export const createMemoryDatabase = async (): Promise<Database> => {
  const mem = newDb();
  const { Pool } = mem.adapters.createPg();
  const pool = new Pool();
  const db: Database = {
    query: (text, params) => pool.query(text, params as any[]) as any,
  };
  await runMigrations(db, path.resolve(process.cwd(), 'migrations'));

  const username = (process.env.DEV_SEED_USER || DEV_DEFAULT_USERNAME).trim().toLowerCase();
  const password = process.env.DEV_SEED_PASSWORD || DEV_DEFAULT_PASSWORD;
  await db.query(
    `INSERT INTO users (id, username, password_hash, created_at, updated_at)
     VALUES ($1, $2, $3, now(), now())`,
    [randomUUID(), username, await hashPassword(password)]
  );
  return db;
};
