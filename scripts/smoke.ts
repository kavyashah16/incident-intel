import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { database } from "../shared/database.js";

const { INGEST_API_KEY, READ_API_KEY } = process.env;
if (!INGEST_API_KEY || !READ_API_KEY) throw new Error("Set INGEST_API_KEY and READ_API_KEY in the current shell");
const url = process.env.API_URL ?? "http://127.0.0.1:3000";
const pool = database();
const eventId = randomUUID();
const environment = "smoke-" + eventId.slice(0, 8);
const event = { eventId, occurredAt: new Date().toISOString(), message: "Synthetic checkout failure", environment };

function get(path: string, key?: string) {
  return fetch(url + path, { headers: key ? { "x-api-key": key } : {}, signal: AbortSignal.timeout(5_000) });
}

try {
  assert.equal((await get("/readyz")).status, 200, "API dependencies must be ready");
  assert.equal((await get("/v1/events/" + eventId)).status, 401);
  assert.equal((await get("/v1/events/" + eventId, INGEST_API_KEY)).status, 401);
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch(url + "/v1/events", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": INGEST_API_KEY },
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(8_000),
    });
    assert.equal(response.status, 202);
  }

  let stored: Response | undefined;
  for (let attempt = 0; attempt < 30; attempt++) {
    stored = await get("/v1/events/" + eventId, READ_API_KEY);
    if (stored.ok) break;
    assert.equal(stored.status, 404);
    await delay(1_000);
  }
  assert.equal(stored?.status, 200, "The worker must persist the event");
  assert.equal((await stored!.json()).eventId, eventId);
  assert.equal((await pool.query("SELECT count(*)::int AS copies FROM events WHERE event_id = $1", [eventId])).rows[0].copies, 1);
  const incidentResponse = await get("/v1/incidents?environment=" + environment, READ_API_KEY);
  assert.equal(incidentResponse.status, 200);
  const { incidents } = await incidentResponse.json();
  assert.equal(incidents.length, 1);
  assert.equal(Number(incidents[0].eventCount), 1);
  assert.equal((await get("/v1/incidents/" + incidents[0].id, READ_API_KEY)).status, 200);
  console.log("Smoke check passed for event", eventId);
} finally {
  await pool.end();
}
