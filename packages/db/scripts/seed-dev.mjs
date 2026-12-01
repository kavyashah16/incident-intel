import { createHash, randomBytes } from "node:crypto";
import pg from "pg";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is required");
}

const tenantId = "00000000-0000-4000-8000-000000000001";
const projectId = "00000000-0000-4000-8000-000000000002";
const keyName = "Local ingest key";

const apiKey = `ii_dev_${randomBytes(32).toString("hex")}`;
const keyPrefix = apiKey.slice(0, 15);
const keyHash = createHash("sha256").update(apiKey).digest("hex");

const client = new pg.Client({ connectionString });
await client.connect();

try {
  await client.query("BEGIN");

  await client.query(
    `INSERT INTO tenants (id, name)
     VALUES ($1, $2)
     ON CONFLICT (id) DO NOTHING`,
    [tenantId, "Demo Tenant"],
  );

  await client.query(
    `INSERT INTO projects (id, tenant_id, name)
     VALUES ($1, $2, $3)
     ON CONFLICT (id) DO NOTHING`,
    [projectId, tenantId, "Demo Project"],
  );

  // Serialize key rotation if two seed runs overlap.
  await client.query("SELECT id FROM projects WHERE id = $1 FOR UPDATE", [
    projectId,
  ]);

  await client.query(
    `UPDATE api_keys
     SET revoked_at = now()
     WHERE project_id = $1 AND name = $2 AND revoked_at IS NULL`,
    [projectId, keyName],
  );

  await client.query(
    `INSERT INTO api_keys (project_id, name, key_prefix, key_hash)
     VALUES ($1, $2, $3, $4)`,
    [projectId, keyName, keyPrefix, keyHash],
  );

  await client.query("COMMIT");
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  await client.end();
}

console.log(`Project ID: ${projectId}`);
console.log(`Local API key: ${apiKey}`);
