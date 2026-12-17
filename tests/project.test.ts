import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { eventEnvelopeSchema, ingestEventSchema, type EventEnvelope } from "@incident-intel/contracts";
import { persistEvents } from "../apps/ingestion-worker/src/persistence.js";
delete process.env.AI_API_KEY;
const { cosine, localEmbedding, redact } = await import("../apps/ingestion-worker/src/intelligence/provider.js");
const { analyzeIncidents } = await import("../apps/ingestion-worker/src/intelligence/analysis.js");

const tenant = "00000000-0000-4000-8000-000000000001";
const project = "00000000-0000-4000-8000-000000000002";
const otherProject = "00000000-0000-4000-8000-000000000003";
const id = "573b6e1e-6f84-470b-863b-1a25cef00e36";
const nextId = "573b6e1e-6f84-470b-863b-1a25cef00e37";
const older = "2026-01-31T23:59:59.000Z";
const newer = "2026-02-01T00:00:00.000Z";

test("migrates existing data, partitions incoming batches and atomically deduplicates per project", async () => {
  const db = new PGlite();
  const migrate = async (name: string) => {
    await db.exec(await readFile(new URL("../packages/db/migrations/" + name, import.meta.url), "utf8"));
  };
  try {
    await migrate("001_initial_schema.sql");
    await db.query("INSERT INTO tenants (id, name) VALUES ($1, 'Unit Tenant')", [tenant]);
    await db.query("INSERT INTO projects (id, tenant_id, name) VALUES ($1, $3, 'first'), ($2, $3, 'second')", [project, otherProject, tenant]);
    await db.query(`INSERT INTO events (project_id, event_id, occurred_at, received_at, message, environment)
      VALUES ($1, $2, $3, $3, 'Checkout timed out after 120 ms', 'test')`, [project, id, older]);
    await migrate("002_partitioned_events.sql");
    await migrate("003_access_and_incidents.sql");

    const first = eventEnvelopeSchema.parse({
      schemaVersion: 1, projectId: project, eventId: id, occurredAt: older, receivedAt: newer,
      message: "Checkout timed out after 300 ms", environment: "test",
    });
    const input: EventEnvelope[] = [
      first,
      { ...first, eventId: nextId },
      { ...first, eventId: nextId },
      { ...first, projectId: otherProject },
    ];
    const pool = db as unknown as Parameters<typeof persistEvents>[0];
    const heartbeat = async () => {};
    assert.equal(await persistEvents(pool, input, heartbeat), 2);
    assert.equal(await persistEvents(pool, input, heartbeat), 0);
    assert.deepEqual((await db.query(`
      SELECT e.tableoid::regclass::text AS partition, e.event_id FROM event_identities i
      JOIN events e USING (project_id, event_id, received_at)
      WHERE i.project_id = $1 ORDER BY e.received_at
    `, [project])).rows, [{ partition: "events_2026_01", event_id: id }, { partition: "events_2026_02", event_id: nextId }]);
    assert.deepEqual((await db.query("SELECT event_count::int AS count FROM incidents WHERE project_id = $1", [project])).rows, [{ count: 2 }]);
    assert.deepEqual((await db.query("SELECT event_count::int AS count FROM incidents WHERE project_id = $1", [otherProject])).rows, [{ count: 1 }]);
    await assert.rejects(persistEvents(pool, [
      { ...first, eventId: "573b6e1e-6f84-470b-863b-1a25cef00e39" },
      { ...first, projectId: "573b6e1e-6f84-470b-863b-1a25cef00e38" },
    ], heartbeat));
    assert.deepEqual((await db.query("SELECT count(*)::int AS count FROM events")).rows, [{ count: 3 }]);

    assert.deepEqual(await analyzeIncidents(pool), { incidents: 2, freshSummaries: 2 });
    const analyzed = await db.query<{ same_project_cluster: boolean; summary: { source: string; evidenceIds: string[] } }>(`
      SELECT cluster_id = id AS same_project_cluster, summary FROM incidents ORDER BY project_id
    `);
    assert.equal(analyzed.rows[0].same_project_cluster, true);
    assert.equal(analyzed.rows[1].same_project_cluster, true);
    assert.deepEqual(analyzed.rows[0].summary.evidenceIds, [id, nextId]);
    assert.equal(analyzed.rows[0].summary.source, "template");
    assert.deepEqual(await analyzeIncidents(pool), { incidents: 0, freshSummaries: 0 });

    assert.equal(await persistEvents(pool, [{
      ...first, eventId: "573b6e1e-6f84-470b-863b-1a25cef00e39", message: first.message + " gateway",
    }], heartbeat), 1);
    assert.deepEqual(await analyzeIncidents(pool), { incidents: 1, freshSummaries: 1 });
    assert.deepEqual((await db.query(
      "SELECT count(DISTINCT cluster_id)::int AS clusters FROM incidents WHERE project_id = $1", [project],
    )).rows, [{ clusters: 1 }]);
  } finally {
    await db.close();
  }
});

test("validates envelopes and rejects text PostgreSQL cannot store", () => {
  const event = { eventId: id, occurredAt: older, message: " Failed 👍 ", environment: "dev" };
  assert.equal(ingestEventSchema.parse(event).message, "Failed 👍");
  assert.equal(ingestEventSchema.safeParse({ ...event, message: "bad\0value" }).success, false);
  assert.equal(ingestEventSchema.safeParse({ ...event, message: "\ud800" }).success, false);
  assert.equal(ingestEventSchema.safeParse({ ...event, projectId: project }).success, false);
});

test("local similarity and redaction", () => {
  const original = localEmbedding("checkout timeout while contacting gateway");
  assert.ok(cosine(original, localEmbedding("checkout timeout contacting gateway")) >
    cosine(original, localEmbedding("unrelated image file corrupt")));
  assert.equal(cosine(original, []), 0);
  const cleaned = redact("Bearer example-secret password: 'private phrase' user@example.com https://example.com/private");
  for (const sensitive of ["example-secret", "private phrase", "user@example.com", "example.com"]) {
    assert.equal(cleaned.includes(sensitive), false);
  }
});
