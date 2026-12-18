// Local Docker Compose setup: use the admin password only for migrations.
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { runner } from 'node-pg-migrate';

dotenv.config({ path: new URL('../../.env', import.meta.url), quiet: true });
const url = new URL(process.env.DATABASE_URL || 'postgresql://postgres@localhost:5432/chatio');
if (url.pathname !== '/chatio' || !['localhost', '127.0.0.1'].includes(url.hostname)) {
  throw new Error('This migration helper is limited to the local chatio database');
}
if (!process.env.PG_ADMIN_PASSWORD) throw new Error('Missing PG_ADMIN_PASSWORD in .env');
url.username = 'postgres';
url.password = process.env.PG_ADMIN_PASSWORD;
await runner({
  databaseUrl: url.toString(),
  dir: fileURLToPath(new URL('../database/migrations', import.meta.url)),
  direction: 'up',
  migrationsTable: 'pgmigrations',
});
