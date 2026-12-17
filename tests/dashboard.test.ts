import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { once } from "node:events";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import express from "express";
import type { Pool } from "pg";
import { dashboardRouter } from "../apps/api/src/dashboard.js";
import { persistEvents } from "../apps/ingestion-worker/src/persistence.js";

test("dashboard accounts can manage their own project keys and view only their own incidents", async () => {
  const db = new PGlite();
  const app = express();
  app.use(express.json());
  const pool = db as unknown as Pool;
  app.use("/dashboard/api", dashboardRouter(pool, async () => true));
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const origin = "http://127.0.0.1:" + address.port;
    const call = (path: string, { method = "GET", body, cookie, requestOrigin = origin }: {
      method?: string; body?: unknown; cookie?: string; requestOrigin?: string;
    } = {}) => fetch(origin + "/dashboard/api" + path, {
      method,
      headers: { Origin: requestOrigin, "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const migration of ["001_initial_schema", "002_partitioned_events", "003_access_and_incidents", "004_dashboard_accounts"]) {
      await db.exec(await readFile(new URL("../packages/db/migrations/" + migration + ".sql", import.meta.url), "utf8"));
    }
    const alice = { email: "alice@example.test", password: "test password alice" };
    const bob = { email: "bob@example.test", password: "test password bob" };
    async function register(body: typeof alice) {
      const response = await call("/auth/register", { method: "POST", body });
      assert.equal(response.status, 201);
      const header = response.headers.get("set-cookie");
      assert.match(header ?? "", /HttpOnly/);
      assert.match(header ?? "", /SameSite=Strict/);
      return header!.split(";")[0];
    }
    const aliceCookie = await register(alice);
    const bobCookie = await register(bob);
    assert.equal((await call("/projects")).status, 401);
    assert.equal((await call("/projects", {
      method: "POST", cookie: aliceCookie, requestOrigin: "https://example.test", body: { name: "Cross origin" },
    })).status, 403);
    const created = await call("/projects", { method: "POST", cookie: aliceCookie, body: { name: "Checkout" } });
    assert.equal(created.status, 201);
    const project = await created.json();
    const path = "/projects/" + project.id;
    assert.deepEqual(await (await call("/projects", { cookie: bobCookie })).json(), { projects: [] });
    for (const suffix of ["/incidents", "/keys"]) {
      assert.equal((await call(path + suffix, { cookie: bobCookie })).status, 404);
    }
    assert.equal((await call(path + "/keys", { method: "POST", body: { name: "Denied" }, cookie: bobCookie })).status, 404);

    const issued = await call(path + "/keys", { method: "POST", body: { name: "Production" }, cookie: aliceCookie });
    assert.equal(issued.status, 201);
    assert.equal(issued.headers.get("cache-control"), "no-store");
    const key = await issued.json();
    assert.match(key.key, /^ii_ingest_[a-f0-9]{64}$/);
    const snapshot = await (await call(path + "/keys", { cookie: aliceCookie })).json();
    assert.equal(snapshot.keys[0].prefix, key.key.slice(0, 16));
    assert.equal(snapshot.keys[0].key, undefined);
    const stored = await db.query("SELECT key_hash, scope FROM api_keys WHERE id = $1", [key.id]);
    assert.deepEqual(stored.rows, [{ key_hash: createHash("sha256").update(key.key).digest("hex"), scope: "ingest" }]);

    const eventId = randomUUID();
    const now = new Date().toISOString();
    assert.equal(await persistEvents(pool, [{
      projectId: project.id, eventId, occurredAt: now, receivedAt: now, schemaVersion: 1,
      message: "Payment gateway timeout", environment: "production",
    }], async () => {}), 1);
    const listing = await (await call(path + "/incidents?environment=production", { cookie: aliceCookie })).json();
    assert.equal(listing.incidents.length, 1);
    assert.equal(listing.incidents[0].title, "payment gateway timeout");
    const analytics = await call(path + "/analytics?period=7d", { cookie: aliceCookie });
    assert.equal(analytics.status, 200);
    const stats = await analytics.json();
    assert.equal(stats.totalEvents, 1);
    assert.equal(stats.incidentGroups, 1);
    assert.deepEqual(stats.environments, [{ environment: "production", count: 1 }]);
    assert.equal(stats.series.length, 7);
    assert.equal(stats.series.reduce((sum: number, row: { count: number }) => sum + row.count, 0), 1);
    assert.equal((await call(path + "/analytics?period=24h", { cookie: bobCookie })).status, 404);
    assert.equal((await call(path + "/analytics?period=invalid", { cookie: aliceCookie })).status, 400);
    const retryTime = new Date(Date.now() - 60_000).toISOString();
    const anotherGroup = {
      projectId: project.id, occurredAt: retryTime, receivedAt: retryTime, schemaVersion: 1 as const,
      message: "Database connection lost", environment: "staging",
    };
    await persistEvents(pool, [
      { ...anotherGroup, eventId: randomUUID() },
      { ...anotherGroup, eventId: randomUUID() },
    ], async () => {});
    const recent = await (await call(path + "/incidents", { cookie: aliceCookie })).json();
    assert.equal(recent.incidents[0].title, "payment gateway timeout");
    const sorted = await (await call(path + "/incidents?sort=volume", { cookie: aliceCookie })).json();
    assert.equal(sorted.incidents[0].title, "database connection lost");
    const search = await (await call(path + "/incidents?q=DATABASE&environment=staging", { cookie: aliceCookie })).json();
    assert.deepEqual(search.incidents.map((incident: { title: string }) => incident.title), ["database connection lost"]);
    assert.deepEqual(await (await call(path + "/incidents?q=%25", { cookie: aliceCookie })).json(), { incidents: [] });
    assert.equal((await call(path + "/incidents?sort=invalid", { cookie: aliceCookie })).status, 400);
    const detail = await call(path + "/incidents/" + listing.incidents[0].id, { cookie: aliceCookie });
    assert.equal((await detail.json()).recentEvents[0].eventId, eventId);
    assert.equal((await call(path + "/incidents/" + listing.incidents[0].id, { cookie: bobCookie })).status, 404);
    assert.equal((await call(path + "/keys/" + key.id, { method: "DELETE", cookie: aliceCookie })).status, 204);
    assert.ok((await (await call(path + "/keys", { cookie: aliceCookie })).json()).keys[0].revokedAt);

    assert.equal((await call("/logout", { method: "POST", cookie: aliceCookie })).status, 204);
    assert.equal((await call("/session", { cookie: aliceCookie })).status, 401);
    assert.equal((await call("/auth/login", { method: "POST", body: { ...alice, password: "incorrect password" } })).status, 401);
    assert.equal((await call("/auth/login", { method: "POST", body: alice })).status, 200);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.close();
  }
});
