import path from 'node:path';
import { Pool } from 'pg';
import { runMigrations, type Database } from './db.js';

const main = async () => {
  const databaseUrl =
    process.env.DATABASE_URL || 'postgres://drawnix:drawnix@localhost:5432/drawnix';
  const pool = new Pool({ connectionString: databaseUrl });
  const db: Database = {
    query: (text, params) => pool.query(text, params as any[]) as any,
  };
  try {
    const applied = await runMigrations(db, path.resolve(process.cwd(), 'migrations'));
    console.log(
      applied.length > 0 ? `Applied migrations: ${applied.join(', ')}` : 'No new migrations'
    );
  } finally {
    await pool.end();
  }
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
