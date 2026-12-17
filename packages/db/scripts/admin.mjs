import { createHash, randomBytes } from "node:crypto";
import pg from "pg";

const usage = [
  "tenant-create <name>",
  "tenant-limits <tenant-id> <per-minute> <per-month>",
  "project-create <tenant-id> <name>",
  "key-issue <project-id> <ingest|read> <name>",
  "key-list <project-id>",
  "key-revoke <project-id> <key-id>",
].join("\n");
const [command, first, second, third] = process.argv.slice(2);
if (!command || !first || !process.env.DATABASE_URL) throw new Error("DATABASE_URL and a command are required\n" + usage);
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();

async function show(sql, args) {
  const { rows } = await client.query(sql, args);
  if (rows.length) console.table(rows);
  else console.log("No matching records.");
  return rows;
}

try {
  switch (command) {
    case "tenant-create":
      await show("INSERT INTO tenants (name) VALUES ($1) RETURNING id, name", [first]);
      break;
    case "tenant-limits":
      if (!second || !third) throw new Error(usage);
      await show("UPDATE tenants SET ingest_per_minute = $2, ingest_per_month = $3 WHERE id = $1 RETURNING id, ingest_per_minute, ingest_per_month", [first, second, third]);
      break;
    case "project-create":
      if (!second) throw new Error(usage);
      await show("INSERT INTO projects (tenant_id, name) VALUES ($1, $2) RETURNING id, name", [first, second]);
      break;
    case "key-issue": {
      if (!["ingest", "read"].includes(second) || !third) throw new Error(usage);
      const key = "ii_" + second + "_" + randomBytes(32).toString("hex");
      const digest = createHash("sha256").update(key).digest("hex");
      await show(`INSERT INTO api_keys (project_id, scope, name, key_prefix, key_hash)
        VALUES ($1, $2, $3, $4, $5) RETURNING id, scope, key_prefix`, [first, second, third, key.slice(0, 16), digest]);
      console.log("API key:", key);
      break;
    }
    case "key-list":
      await show("SELECT id, name, scope, key_prefix, created_at, revoked_at FROM api_keys WHERE project_id = $1 ORDER BY created_at DESC", [first]);
      break;
    case "key-revoke":
      if (!second) throw new Error(usage);
      if (!(await show(`UPDATE api_keys SET revoked_at = coalesce(revoked_at, now())
        WHERE project_id = $1 AND id = $2 RETURNING id, revoked_at`, [first, second])).length) process.exitCode = 1;
      break;
    default:
      throw new Error(usage);
  }
} finally {
  await client.end();
}
