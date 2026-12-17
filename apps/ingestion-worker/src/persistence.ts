import type pg from "pg";
import type { EventEnvelope } from "@incident-intel/contracts";

const persistSql = `
  WITH input AS MATERIALIZED (
    SELECT DISTINCT ON ("projectId", "eventId") *,
      event_signature(message, "stackTrace") AS signature
    FROM jsonb_to_recordset($1::jsonb) AS event (
      "projectId" uuid, "eventId" uuid, "occurredAt" timestamptz,
      "receivedAt" timestamptz, message text, "stackTrace" text,
      environment text, release text
    )
    ORDER BY "projectId", "eventId", "receivedAt"
  ), claimed AS (
    INSERT INTO event_identities (project_id, event_id, received_at)
    SELECT "projectId", "eventId", "receivedAt" FROM input ORDER BY "projectId", "eventId"
    ON CONFLICT (project_id, event_id) DO NOTHING
    RETURNING project_id, event_id
  ), stored AS (
    INSERT INTO events (project_id, event_id, occurred_at, received_at, message,
                        stack_trace, environment, release, fingerprint)
    SELECT "projectId", "eventId", "occurredAt", "receivedAt", message,
           "stackTrace", environment, release, encode(sha256(convert_to(signature, 'UTF8')), 'hex')
    FROM input JOIN claimed ON claimed.project_id = input."projectId" AND claimed.event_id = input."eventId"
    RETURNING project_id, event_id, environment, fingerprint, occurred_at
  ), grouped AS (
    INSERT INTO incidents (project_id, environment, fingerprint, fingerprint_text, event_count, first_seen, last_seen)
    SELECT project_id, stored.environment, fingerprint, min(signature), count(*), min(occurred_at), max(occurred_at)
    FROM stored JOIN input ON stored.project_id = input."projectId" AND stored.event_id = input."eventId"
    GROUP BY project_id, stored.environment, fingerprint
    ORDER BY project_id, stored.environment, fingerprint
    ON CONFLICT (project_id, environment, fingerprint) DO UPDATE SET
      event_count = incidents.event_count + excluded.event_count,
      first_seen = least(incidents.first_seen, excluded.first_seen),
      last_seen = greatest(incidents.last_seen, excluded.last_seen),
      updated_at = now()
    RETURNING id
  )
  SELECT count(*)::int AS inserted FROM stored
`;

const preparedMonths = new Set<string>();

export async function persistEvents(pool: Pick<pg.Pool, "query">, events: EventEnvelope[], heartbeat: () => Promise<void>) {
  if (!events.length) return 0;

  for (const month of new Set(events.map(({ receivedAt }) => receivedAt.slice(0, 7)))) {
    if (preparedMonths.has(month)) continue;
    await pool.query("SELECT ensure_event_partition($1::timestamptz)", [month + "-01T00:00:00Z"]);
    preparedMonths.add(month);
    await heartbeat();
  }

  const result = await pool.query<{ inserted: number }>(persistSql, [JSON.stringify(events)]);
  return result.rows[0].inserted;
}
