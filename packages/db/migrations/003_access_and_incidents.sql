ALTER TABLE api_keys ADD COLUMN scope text NOT NULL DEFAULT 'ingest'
    CHECK (scope IN ('ingest', 'read'));

ALTER TABLE tenants
    ADD COLUMN ingest_per_minute integer NOT NULL DEFAULT 600 CHECK (ingest_per_minute > 0),
    ADD COLUMN ingest_per_month integer NOT NULL DEFAULT 100000 CHECK (ingest_per_month > 0);

CREATE TABLE incidents (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id uuid NOT NULL REFERENCES projects(id),
    environment text NOT NULL,
    fingerprint text NOT NULL,
    fingerprint_text text NOT NULL,
    event_count bigint NOT NULL CHECK (event_count > 0),
    first_seen timestamptz NOT NULL,
    last_seen timestamptz NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    cluster_id uuid REFERENCES incidents(id),
    embedding_model text,
    embedding double precision[],
    summary jsonb,
    summary_cache_key text,
    analysis_profile text,
    analyzed_count bigint NOT NULL DEFAULT 0,
    analysis_after timestamptz NOT NULL DEFAULT now(),
    analysis_failures integer NOT NULL DEFAULT 0,
    analysis_lease uuid,
    leased_until timestamptz,
    UNIQUE (project_id, environment, fingerprint)
);

CREATE INDEX incidents_by_project_latest ON incidents (project_id, last_seen DESC, id DESC);
CREATE INDEX incidents_analysis_due ON incidents (analysis_after) WHERE analyzed_count < event_count;

ALTER TABLE events ADD COLUMN fingerprint text;
CREATE INDEX events_by_incident ON events (project_id, environment, fingerprint, received_at DESC)
    WHERE fingerprint IS NOT NULL;

CREATE FUNCTION event_signature(message text, stack_trace text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
    SELECT btrim(regexp_replace(regexp_replace(regexp_replace(
        lower(left(message, 2000) || ' ' || left(coalesce(stack_trace, ''), 1500)),
        '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|0x[0-9a-f]+|[0-9]+',
        '#', 'g'), '[[:space:]]+', ' ', 'g'), '[[:cntrl:]]', '', 'g'))
$$;

UPDATE events SET fingerprint = encode(sha256(convert_to(event_signature(message, stack_trace), 'UTF8')), 'hex');

INSERT INTO incidents (project_id, environment, fingerprint, fingerprint_text, event_count, first_seen, last_seen)
SELECT project_id, environment, fingerprint, min(event_signature(message, stack_trace)),
       count(*), min(occurred_at), max(occurred_at)
FROM events GROUP BY project_id, environment, fingerprint;

ALTER TABLE events ALTER COLUMN fingerprint SET NOT NULL;
