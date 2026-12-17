import type { Request, Response } from "express";
import type { Pool } from "pg";
import { ingestEventSchema } from "@incident-intel/contracts";

const incidentFields = `
  id, environment, fingerprint, event_count AS "eventCount",
  first_seen AS "firstSeen", last_seen AS "lastSeen", cluster_id AS "clusterId", summary
`;

export async function readIncidents(pool: Pool, projectId: string, request: Request, response: Response, includeTitle = false) {
  const fields = includeTitle ? incidentFields + ', left(fingerprint_text, 180) AS title' : incidentFields;
  const { environment, limit = "25", offset = "0" } = request.query;
  if ((environment !== undefined && (typeof environment !== "string" || environment.length > 64))
    || typeof limit !== "string" || !/^\d{1,3}$/.test(limit) || +limit < 1 || +limit > 100
    || typeof offset !== "string" || !/^\d{1,7}$/.test(offset)) {
    response.status(400).json({ error: "Invalid environment, limit or offset" });
    return;
  }

  const search = includeTitle ? request.query.q : undefined;
  const sort = includeTitle ? request.query.sort : undefined;
  if ((search !== undefined && (typeof search !== "string" || search.length > 160 || /[\u0000-\u001f\ud800-\udfff]/u.test(search))) ||
    (sort !== undefined && sort !== "volume" && sort !== "recent")) {
    response.status(400).json({ error: "Invalid incident search or sort." });
    return;
  }

  const conditions = ["project_id = $1"];
  const params: Array<string | number> = [projectId, Number(limit), Number(offset)];
  if (typeof environment === "string") {
    params.push(environment);
    conditions.push("environment = $" + params.length);
  }
  if (typeof search === "string" && search.trim()) {
    params.push(search.trim());
    conditions.push("strpos(lower(fingerprint_text), lower($" + params.length + ")) > 0");
  }
  const order = sort === "volume" ? "event_count DESC, last_seen DESC, id DESC" : "last_seen DESC, id DESC";
  const { rows } = await pool.query(`
    SELECT ${fields} FROM incidents WHERE ${conditions.join(" AND ")}
    ORDER BY ${order} LIMIT $2 OFFSET $3
  `, params);
  response.json({ incidents: rows });
}

export async function readIncident(pool: Pool, projectId: string, request: Request, response: Response, includeTitle = false) {
  const fields = includeTitle ? incidentFields + ', left(fingerprint_text, 180) AS title' : incidentFields;
  const parsed = ingestEventSchema.shape.eventId.safeParse(request.params.incidentId);
  if (!parsed.success) {
    response.status(400).json({ error: "ID must be a UUID" });
    return;
  }
  const id = parsed.data;

  const { rows } = await pool.query(`
    SELECT ${fields}, (
      SELECT coalesce(jsonb_agg(sample ORDER BY sample."receivedAt" DESC, sample."eventId"), '[]'::jsonb)
      FROM (
        SELECT event_id AS "eventId", received_at AS "receivedAt", occurred_at AS "occurredAt", message, release
        FROM events
        WHERE project_id = incidents.project_id AND environment = incidents.environment
          AND fingerprint = incidents.fingerprint
        ORDER BY received_at DESC, event_id LIMIT 10
      ) AS sample
    ) AS "recentEvents"
    FROM incidents WHERE project_id = $1 AND id = $2
  `, [projectId, id]);
  if (!rows[0]) {
    response.status(404).json({ error: "Incident not found" });
    return;
  }
  response.json(rows[0]);
}
