import { randomUUID } from "node:crypto";
import type pg from "pg";
import {
  analysisProfile, cosine, embed, embeddingProfile, hash, providerKey, redact, summarize, summaryProfile,
  type Evidence,
} from "./provider.js";

type Incident = {
  id: string; project_id: string; environment: string; fingerprint: string; fingerprint_text: string;
  event_count: string; embedding: number[] | null; embedding_model: string | null;
  summary_cache_key: string | null; cluster_id: string | null;
};
type Sample = Evidence["samples"][number];

const threshold = Number(process.env.AI_CLUSTER_THRESHOLD ?? (providerKey ? 0.87 : 0.76));

export async function analyzeIncidents(pool: Pick<pg.Pool, "query">) {
  const lease = randomUUID();
  const { rows } = await pool.query<Incident>(`
    WITH due AS (
      SELECT id FROM incidents
      WHERE (analyzed_count < event_count OR analysis_profile IS DISTINCT FROM $2)
        AND analysis_after <= now() AND (leased_until IS NULL OR leased_until < now())
      ORDER BY analysis_after, id LIMIT 8 FOR UPDATE SKIP LOCKED
    )
    UPDATE incidents SET analysis_lease = $1, leased_until = now() + interval '2 minutes'
    FROM due WHERE incidents.id = due.id RETURNING incidents.*
  `, [lease, analysisProfile]);
  if (!rows.length) return { incidents: 0, freshSummaries: 0 };

  try {
    const needVectors = rows.filter((row) => row.embedding_model !== embeddingProfile || !row.embedding);
    const vectors = await embed(needVectors.map((row) => redact(row.fingerprint_text)));
    const computed = new Map(needVectors.map((row, index) => [row.id, vectors[index]]));
    const prepared = await Promise.all(rows.map(async (row) => {
      const { rows: samples } = await pool.query<Sample>(`
        SELECT event_id AS "eventId", left(message, 1000) AS message, release
        FROM events WHERE project_id = $1 AND environment = $2 AND fingerprint = $3
        ORDER BY received_at, event_id LIMIT 3
      `, [row.project_id, row.environment, row.fingerprint]);
      const input: Evidence = {
        id: row.id, environment: redact(row.environment), eventCount: row.event_count,
        samples: samples.map((sample) => ({
          ...sample, message: redact(sample.message), release: sample.release ? redact(sample.release) : null,
        })),
      };
      const countBucket = BigInt(row.event_count).toString().length;
      const cacheKey = hash(JSON.stringify([summaryProfile, countBucket, input.environment, input.samples]));
      return { row, input, cacheKey, vector: computed.get(row.id) ?? row.embedding! };
    }));

    const newSummaries = await summarize(prepared.filter(({ row, cacheKey }) => row.summary_cache_key !== cacheKey).map(({ input }) => input));
    const byId = new Map(newSummaries.map(({ id, ...summary }) => [id, summary]));

    for (const { row, cacheKey, vector } of prepared) {
      const { rows: candidates } = await pool.query<{
        id: string; cluster_id: string | null; embedding: number[];
      }>(`
        SELECT id, cluster_id, embedding FROM incidents
        WHERE project_id = $1 AND environment = $2 AND embedding_model = $3
          AND embedding IS NOT NULL AND id <> $4
        ORDER BY updated_at DESC, id LIMIT 500
      `, [row.project_id, row.environment, embeddingProfile, row.id]);
      let score = threshold;
      let clusterId = row.embedding_model === embeddingProfile ? row.cluster_id ?? row.id : row.id;
      for (const candidate of candidates) {
        const similarity = cosine(vector, candidate.embedding);
        if (similarity >= score) {
          score = similarity;
          clusterId = candidate.cluster_id ?? candidate.id;
        }
      }

      const summary = byId.get(row.id);

      await pool.query(`
        UPDATE incidents SET cluster_id = $3, embedding_model = $4, embedding = $5,
          summary = coalesce($6::jsonb, summary), summary_cache_key = $7,
          analyzed_count = $8, analysis_profile = $9, analysis_failures = 0,
          analysis_after = now() + interval '5 seconds', analysis_lease = NULL, leased_until = NULL
        WHERE id = $1 AND analysis_lease = $2
      `, [row.id, lease, clusterId, embeddingProfile, vector, summary ? JSON.stringify(summary) : null, cacheKey, row.event_count, analysisProfile]);
    }
    return { incidents: rows.length, freshSummaries: newSummaries.length };
  } catch (err) {
    await pool.query(`
      UPDATE incidents SET analysis_after = now() + make_interval(secs => least(300, 5 * power(2, least(analysis_failures, 6))::int)),
        analysis_failures = analysis_failures + 1, analysis_lease = NULL, leased_until = NULL
      WHERE analysis_lease = $1
    `, [lease]);
    throw err;
  }
}

