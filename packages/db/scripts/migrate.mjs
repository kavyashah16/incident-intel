import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required");

const migrations = new URL("../migrations/", import.meta.url);
const files = (await readdir(migrations)).filter((file) => /^\d+_.*\.sql$/.test(file)).sort();
const client = new pg.Client({ connectionString });
await client.connect();
try {
  await client.query("SELECT pg_advisory_lock(46190316)");
  await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()
  )`);

  for (const name of files) {
    if ((await client.query("SELECT 1 FROM schema_migrations WHERE name = $1", [name])).rowCount) continue;

    await client.query("BEGIN");
    try {
      // Earlier local installs ran 001 directly through psql in a transaction.
      const existing = name === "001_initial_schema.sql" && (await client.query(`
        SELECT count(*)::int AS count FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name IN ('tenants', 'projects', 'api_keys', 'events')
      `)).rows[0].count === 4;
      if (!existing) await client.query(await readFile(new URL(name, migrations), "utf8"));
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [name]);
      await client.query("COMMIT");
      console.log(`${existing ? "Recorded existing" : "Applied"} ${name}`);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  }
} finally {
  await client.end();
}
