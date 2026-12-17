# Incident Intel

Incident Intel accepts error events over HTTP, publishes them to Kafka, and persists them in monthly PostgreSQL partitions. It groups matching errors into incidents and adds similarity clusters and evidence-linked summaries asynchronously.

## Run locally

Requirements are Node.js 24, npm, Docker Desktop, and k6 for the load script. Start these commands in the project root in Command Prompt. For a fresh checkout, copy `.env.example` to `.env` before running them. Existing checkouts can add `REDIS_URL=redis://127.0.0.1:6379` to their current `.env`.

```cmd
npm ci
docker compose up -d --wait
npm run db:migrate
npm run kafka:init
npm run db:seed
```

Stop any older API or worker processes before migrating an existing development database. The runner records the initial migration if its four tables already exist. The partition migration copies existing events and their deduplication identities in one transaction. It takes a PostgreSQL table lock during the copy. Subsequent runs skip recorded migrations. The seed command rotates the demo project's read and ingest credentials and prints the replacements once.

Run these in separate terminals:

```cmd
npm run dev --workspace @incident-intel/api
npm run dev --workspace @incident-intel/ingestion-worker
npm run intel --workspace @incident-intel/ingestion-worker
```

Keep demo keys in your local terminal. In a separate Command Prompt, set `INGEST_API_KEY` and `READ_API_KEY` to the generated keys and run:

```cmd
npm run verify:smoke
```

## Web dashboard

Start Docker, run the database migrations, and start the API and ingestion worker as shown above. In a separate terminal from the project root:

```cmd
npm --prefix frontend ci
npm --prefix frontend run dev
```

Open [Incident Intel](http://127.0.0.1:5173/dashboard/). The landing page links to login and signup. After signing in, create a project and open **API keys** to generate an ingest key. Copy the key before closing the dialog. Use **Send a test error**, then open **Errors** and refresh to inspect the incident. The **Overview** tab shows error volume, incident groups, and environments for the selected time range. Start the intelligence worker for incident summaries.

To serve the built frontend from Express, run `npm --prefix frontend run build` and open [the dashboard on port 3000](http://127.0.0.1:3000/dashboard/).

Each dashboard account has its own tenant. Projects created through the CLI or demo seed stay under their existing tenants. Set `DASHBOARD_SECURE_COOKIES=true` when serving the dashboard over HTTPS.

## HTTP API

| Method and path | Credential | Behavior |
| --- | --- | --- |
| GET /healthz | None | Process liveness |
| GET /readyz | None | PostgreSQL and Redis readiness |
| POST /v1/events | Project ingest key | Validates one event and returns 202 after Kafka acknowledges it |
| GET /v1/events/:eventId | Project read key | Retrieves one persisted event |
| GET /v1/incidents | Project read key | Lists incident groups by recency with optional environment, limit, and offset |
| GET /v1/incidents/:incidentId | Project read key | Returns incident counts, analysis, and recent event samples |

Supply project keys in the `x-api-key` header. Required event fields are `eventId` (a client-generated UUID), `occurredAt` (ISO timestamp with a timezone), `message`, and `environment`. Optional fields are `stackTrace` and `release`. Reuse the same event ID when retrying the same event.

Local operators can create tenants and projects, configure per-minute and calendar-month tenant limits, and issue or revoke project keys:

```cmd
npm run admin --workspace @incident-intel/db -- tenant-create "Example Tenant"
npm run admin --workspace @incident-intel/db -- project-create TENANT_ID "Example Project"
npm run admin --workspace @incident-intel/db -- tenant-limits TENANT_ID 600 100000
npm run admin --workspace @incident-intel/db -- key-issue PROJECT_ID ingest "SDK"
npm run admin --workspace @incident-intel/db -- key-issue PROJECT_ID read "Support"
npm run admin --workspace @incident-intel/db -- key-list PROJECT_ID
npm run admin --workspace @incident-intel/db -- key-revoke PROJECT_ID KEY_ID
```

Redis checks both UTC windows atomically. The counters track valid, authenticated publish attempts admitted by the limiter, including repeated event IDs and attempts whose subsequent Kafka publish fails. Rejections return 429 with `Retry-After`.

## Delivery and recovery

The consumer commits its offsets after the PostgreSQL write and any dead-letter publishes succeed. A separate table enforces project/event identity across partitions. Its insert, the partitioned event insert, and the incident update run in one statement. The worker limits fetched bytes and retries dependency failures with capped backoff while maintaining group membership. Its partitions use server receipt time in UTC and are created as needed.

Invalid envelopes and events for unknown projects go to `events.dlq.v1`. The dead-letter key identifies the source topic, partition, and offset. A retry can produce multiple dead-letter entries for the same source key, so operators can use that key to reconcile them. Large payloads are truncated in the DLQ with a SHA-256 digest of the original. Treat dead-letter records as sensitive event data.

```cmd
docker compose exec kafka /opt/kafka/bin/kafka-console-consumer.sh --bootstrap-server kafka:29092 --topic events.dlq.v1 --from-beginning --max-messages 1 --timeout-ms 10000
npm run kafka:replay -- corrected-event.json
```

Replay accepts an exported dead-letter JSON record containing an intact valid envelope or a corrected event envelope. Preserve the original project ID and event ID, and validate that the project still exists before replay.

## Observability and load

Run `docker compose --profile observability up -d --wait` to start the optional collector, Jaeger, Prometheus, and Grafana services. On Docker Desktop, set `METRICS_HOST=0.0.0.0` and `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=http://127.0.0.1:4318/v1/traces` in `.env`, then restart the app processes. Metrics listeners serve operational counters on ports 9464–9466. The API still binds to loopback. The Grafana dashboard is at [localhost:3001](http://127.0.0.1:3001) and Jaeger is at [localhost:16686](http://127.0.0.1:16686). OpenTelemetry propagates W3C trace context through the Kafka message. A batch persistence span follows the first available trace in the batch. The lag gauge reflects the high watermark observed on the last processed batch. Inspect current broker lag using:

```cmd
docker compose exec kafka /opt/kafka/bin/kafka-consumer-groups.sh --bootstrap-server kafka:29092 --describe --group incident-intel-ingestion-v1
```

For a throughput test, use a dedicated tenant with limits appropriate for the run. The default demo rate limit can intentionally return 429 under k6 load.

```cmd
set "VUS=5"
set "DURATION=30s"
k6 run scripts/load.k6.js
```

To exercise recovery on your development stack, send test events while the API and worker are running, stop PostgreSQL briefly with `docker compose stop postgres`, and restore it with `docker compose up -d --wait postgres`. Check that the worker catches up and repeated event IDs still produce one stored copy. Requests received while the API cannot look up a key can return 503.

## Intelligence worker

Ingestion groups events by a normalized message and stack signature scoped to project and environment. The intelligence worker uses database leases, batches embedding and summary requests, and stores analysis on incident rows. Cosine similarity over up to 500 recently updated incidents links similar incidents within the same project and environment. The SQL stores vectors as PostgreSQL arrays. Embedding vectors are cached per incident and provider/model. Summaries are cached by provider/model, representative samples, and the event-count order of magnitude. Cached summary evidence can therefore lag the live count.

With no `AI_API_KEY`, the worker runs locally with hashed token vectors and deterministic summaries. Set `AI_API_KEY` and optionally the OpenAI-compatible `AI_BASE_URL`, `AI_EMBEDDING_MODEL`, or `AI_SUMMARY_MODEL` settings to enable provider-backed embeddings and LLM summaries. Provider prompts use bounded, redacted samples and validate evidence IDs against the supplied events. Treat model hints as hypotheses. Review the source data before enabling a remote provider.

```cmd
npm run typecheck
npm test
```

The test suite runs migrations and batch inserts against an embedded PostgreSQL instance, then exercises event schema validation, vector similarity, and redaction. The smoke and k6 commands exercise a running stack.
