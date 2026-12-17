ALTER TABLE events RENAME TO events_before_partitioning;

CREATE TABLE events (
    project_id uuid NOT NULL REFERENCES projects(id),
    event_id uuid NOT NULL,
    occurred_at timestamptz NOT NULL,
    received_at timestamptz NOT NULL,
    message text NOT NULL,
    stack_trace text,
    environment text NOT NULL,
    release text,
    PRIMARY KEY (project_id, event_id, received_at)
) PARTITION BY RANGE (received_at);

CREATE INDEX events_by_project_time ON events (project_id, received_at DESC);

CREATE TABLE event_identities (
    project_id uuid NOT NULL REFERENCES projects(id),
    event_id uuid NOT NULL,
    received_at timestamptz NOT NULL,
    PRIMARY KEY (project_id, event_id)
);

CREATE FUNCTION ensure_event_partition(event_time timestamptz) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
    month_start date := date_trunc('month', event_time AT TIME ZONE 'UTC')::date;
    next_month date := (month_start + interval '1 month')::date;
    partition_name text := 'events_' || to_char(month_start, 'YYYY_MM');
BEGIN
    IF to_regclass('public.' || partition_name) IS NOT NULL THEN
        RETURN;
    END IF;
    PERFORM pg_advisory_xact_lock(46190317);
    EXECUTE format(
        'CREATE TABLE IF NOT EXISTS public.%I PARTITION OF public.events FOR VALUES FROM (%L) TO (%L)',
        partition_name, month_start::text || ' 00:00:00+00', next_month::text || ' 00:00:00+00'
    );
END;
$$;

SELECT ensure_event_partition(month_start AT TIME ZONE 'UTC')
FROM (
    SELECT DISTINCT date_trunc('month', received_at AT TIME ZONE 'UTC') AS month_start
    FROM events_before_partitioning
    UNION
    SELECT date_trunc('month', now() AT TIME ZONE 'UTC')
) AS months;

INSERT INTO event_identities (project_id, event_id, received_at)
SELECT project_id, event_id, received_at FROM events_before_partitioning;

INSERT INTO events (project_id, event_id, occurred_at, received_at, message, stack_trace, environment, release)
SELECT project_id, event_id, occurred_at, received_at, message, stack_trace, environment, release
FROM events_before_partitioning;

DROP TABLE events_before_partitioning;
