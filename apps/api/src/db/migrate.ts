/**
 * Applies supabase/migrations/*.sql in name order, each once, each in a transaction.
 * Usage: npm run db:migrate (from source), or npm run db:migrate:built after a build
 * (production, where dev dependencies such as tsx may be removed).
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { z } from "zod";

import { createPool, POOL_SIZES } from "./pool.js";

const MIGRATIONS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../supabase/migrations");

const env = z
  .object({ DB_URL: z.string().min(1), DB_CA_CERT: z.string().optional() })
  .parse(process.env);

const pool = createPool(env.DB_URL, env.DB_CA_CERT, POOL_SIZES.migrate);

try {
  await pool.query(`create table if not exists public.schema_migrations (
    name text primary key,
    applied_at timestamptz not null default now()
  )`);
  await pool.query("alter table public.schema_migrations enable row level security");

  const applied = new Set(
    (await pool.query<{ name: string }>("select name from public.schema_migrations")).rows.map((r) => r.name),
  );
  const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith(".sql")).sort();

  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = await readFile(path.join(MIGRATIONS_DIR, file), "utf8");
    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query(sql);
      await client.query("insert into public.schema_migrations (name) values ($1)", [file]);
      await client.query("commit");
      console.log(`applied ${file}`);
    } catch (err) {
      await client.query("rollback");
      throw err;
    } finally {
      client.release();
    }
  }
  console.log("migrations up to date");
} finally {
  await pool.end();
}
