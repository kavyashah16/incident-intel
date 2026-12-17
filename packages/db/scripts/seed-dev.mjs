import { createHash, randomBytes } from "node:crypto";
import pg from "pg";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required");

const tenantId = "00000000-0000-4000-8000-000000000001";
const projectId = "00000000-0000-4000-8000-000000000002";
const client = new pg.Client({ connectionString });
await client.connect();
const issued = [];

try {
  await client.query("BEGIN");
  await client.query(`INSERT INTO tenants (id, name) VALUES ($1, 'Demo Tenant') ON CONFLICT (id) DO NOTHING`, [tenantId]);
  await client.query(`INSERT INTO projects (id, tenant_id, name) VALUES ($1, $2, 'Demo Project') ON CONFLICT (id) DO NOTHING`, [projectId, tenantId]);
  await client.query("SELECT id FROM projects WHERE id = $1 FOR UPDATE", [projectId]);

  for (const scope of ["ingest", "read"]) {
    const name = scope === "ingest" ? "Local ingest key" : "Local read key";
    const key = (scope === "ingest" ? "ii_dev_" : "ii_read_") + randomBytes(32).toString("hex");
    await client.query(`
      UPDATE api_keys SET revoked_at = now()
      WHERE project_id = $1 AND name = $2 AND scope = $3 AND revoked_at IS NULL
    `, [projectId, name, scope]);
    await client.query(`
      INSERT INTO api_keys (project_id, scope, name, key_prefix, key_hash) VALUES ($1, $2, $3, $4, $5)
    `, [projectId, scope, name, key.slice(0, 16), createHash("sha256").update(key).digest("hex")]);
    issued.push({ scope, key });
  }
  await client.query("COMMIT");
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  await client.end();
}

console.log("Project ID:", projectId);
for (const { scope, key } of issued) console.log(scope + " key:", key);
