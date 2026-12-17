import type { Request, Response } from "express";
import type { Pool } from "pg";

const periods = {
  "24h": { unit: "hour", buckets: 24 },
  "7d": { unit: "day", buckets: 7 },
  "30d": { unit: "day", buckets: 30 },
} as const;

export async function readAnalytics(pool: Pool, projectId: string, request: Request, response: Response) {
  const period = request.query.period ?? "7d";
  if (period !== "24h" && period !== "7d" && period !== "30d") {
    response.status(400).json({ error: "Choose 24h, 7d, or 30d." });
    return;
  }
  const { unit, buckets } = periods[period];
  const { rows: [analytics] } = await pool.query(`
    WITH bounds AS (
      SELECT date_trunc($2, now() AT TIME ZONE 'UTC') AS latest, ('1 ' || $2)::interval AS step
    ), events_in_period AS MATERIALIZED (
      SELECT e.environment, e.fingerprint, date_trunc($2, e.received_at AT TIME ZONE 'UTC') AS bucket
      FROM events e CROSS JOIN bounds b
      WHERE e.project_id = $1 AND e.received_at >= (b.latest - ($3::int - 1) * b.step) AT TIME ZONE 'UTC'
        AND e.received_at < now()
    ), bucket_counts AS (
      SELECT bucket, count(*)::int AS count FROM events_in_period GROUP BY bucket
    ), environments AS (
      SELECT environment, count(*)::int AS count FROM events_in_period GROUP BY environment
    )
    SELECT (SELECT count(*)::int FROM events_in_period) AS "totalEvents",
      (SELECT count(DISTINCT (environment, fingerprint))::int FROM events_in_period) AS "incidentGroups",
      (SELECT count(*)::int FROM environments) AS "environmentCount",
      (SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY count DESC, environment), '[]') FROM environments e) AS environments,
      (SELECT jsonb_agg(jsonb_build_object('start', s.bucket AT TIME ZONE 'UTC', 'count', coalesce(c.count, 0)) ORDER BY s.bucket)
        FROM bounds b CROSS JOIN LATERAL generate_series(b.latest - ($3::int - 1) * b.step, b.latest, b.step) s(bucket)
        LEFT JOIN bucket_counts c ON c.bucket = s.bucket) AS series
  `, [projectId, unit, buckets]);
  response.json(analytics);
}
