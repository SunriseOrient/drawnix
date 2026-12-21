import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { Pool } from 'pg';
import { runMigrations, type Database } from '../src/db.js';
import { normalizeUsername } from '../src/auth.js';
import { hashPassword } from '../src/password.js';

const main = async () => {
  const [rawUsername, password] = process.argv.slice(2);
  if (!rawUsername || !password) {
    console.error('Usage: npm run seed:user -- <username> <password>');
    process.exit(1);
  }
  const username = normalizeUsername(rawUsername);
  if (!username) {
    console.error('username is required');
    process.exit(1);
  }
  if (password.length < 8) {
    console.error('password must be at least 8 characters');
    process.exit(1);
  }

  const databaseUrl =
    process.env.DATABASE_URL || 'postgres://drawnix:drawnix@localhost:5432/drawnix';
  const pool = new Pool({ connectionString: databaseUrl });
  const db: Database = {
    query: (text, params) => pool.query(text, params as any[]) as any,
  };
  try {
    await runMigrations(db, path.resolve(process.cwd(), 'migrations'));
    const passwordHash = await hashPassword(password);
    await db.query(
      `INSERT INTO users (id, username, password_hash, created_at, updated_at)
       VALUES ($1, $2, $3, now(), now())
       ON CONFLICT (username) DO UPDATE
       SET password_hash = EXCLUDED.password_hash, updated_at = now()`,
      [randomUUID(), username, passwordHash]
    );
    console.log(`Seeded user "${username}"`);
  } finally {
    await pool.end();
  }
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
