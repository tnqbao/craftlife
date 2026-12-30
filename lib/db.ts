import { Pool } from "pg";

const globalForPg = globalThis as unknown as { pgPool?: Pool };

export function getPool(): Pool | null {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return null;

  if (!globalForPg.pgPool) {
    globalForPg.pgPool = new Pool({ connectionString });
  }
  return globalForPg.pgPool;
}

let schemaReady = false;

export async function ensureSchema(pool: Pool): Promise<void> {
  if (schemaReady) return;
  await pool.query(`
    create table if not exists public.models (
      slug text primary key check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
      data jsonb not null check (data->>'slug' = slug),
      created_at timestamptz not null default now(),
      published boolean not null default false
    );
  `);
  schemaReady = true;
}
