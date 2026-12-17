import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { context, SpanKind, SpanStatusCode, trace } from "@opentelemetry/api";
import express, { type Request, type Response } from "express";
import kafkaJs from "kafkajs";
import pino from "pino";
import { ingestEventSchema, type EventEnvelope } from "@incident-intel/contracts";
import { database } from "../../../shared/database.js";
import { eventTopic, kafkaClient } from "../../../shared/kafka.js";
import { telemetry } from "../../../shared/telemetry.js";
import { allowDashboardAuth, consumeAllowance, createLimiter } from "./limits.js";
import { dashboardRouter } from "./dashboard.js";
import { readIncident, readIncidents } from "./incidents.js";

const logger = pino({ name: "incident-intel-api" });
const metrics = telemetry("incident-intel-api");
const pool = database();
const redis = createLimiter((err) => logger.warn({ err }, "Redis connection error"));
const kafka = kafkaClient("incident-intel-api");
const producer = kafka.producer({
  allowAutoTopicCreation: false,
  createPartitioner: kafkaJs.Partitioners.DefaultPartitioner,
});
const app = express();
const host = process.env.API_HOST ?? "127.0.0.1";
const port = Number(process.env.API_PORT ?? 3000);

pool.on("error", (err) => logger.error({ err }, "Idle database connection failed"));
app.disable("x-powered-by");

app.use((request, response, next) => {
  const started = process.hrtime.bigint();
  const span = metrics.tracer.startSpan("HTTP " + request.method, { kind: SpanKind.SERVER }, metrics.incoming(request.headers));
  const record = () => {
    const route = typeof request.route?.path === "string" ? request.route.path : "unmatched";
    const labels = { method: request.method, route };
    metrics.requests.inc({ ...labels, status: String(response.statusCode) });
    metrics.requestSeconds.observe(labels, Number(process.hrtime.bigint() - started) / 1e9);
    span.updateName(request.method + " " + route);
    span.setAttribute("http.response.status_code", response.statusCode);
    if (response.statusCode >= 500) span.setStatus({ code: SpanStatusCode.ERROR });
    span.end();
  };
  response.once("finish", record);
  response.once("close", () => {
    if (!response.writableFinished) {
      span.setStatus({ code: SpanStatusCode.ERROR });
      span.end();
    }
  });
  context.with(trace.setSpan(context.active(), span), next);
});

app.use(express.json({ limit: "128kb" }));
app.get("/metrics", async (_request, response) => {
  response.set("Content-Type", metrics.registry.contentType).send(await metrics.registry.metrics());
});
app.get("/healthz", (_request, response) => {
  response.json({ status: "ok" });
});
app.get("/readyz", async (_request, response) => {
  try {
    await Promise.all([pool.query("SELECT 1"), redis.ping()]);
    response.json({ status: "ready" });
  } catch {
    response.status(503).json({ status: "unavailable" });
  }
});

async function keyFor(request: Request, response: Response, scope: "read" | "ingest") {
  if (scope === "read") response.set("Cache-Control", "no-store");
  const key = request.get("x-api-key");
  if (key) {
    const digest = createHash("sha256").update(key).digest("hex");
    const { rows } = await pool.query<{
      project_id: string; tenant_id: string; ingest_per_minute: number; ingest_per_month: number;
    }>(`
      SELECT k.project_id, p.tenant_id, t.ingest_per_minute, t.ingest_per_month
      FROM api_keys k JOIN projects p ON p.id = k.project_id JOIN tenants t ON t.id = p.tenant_id
      WHERE k.key_hash = $1 AND k.scope = $2 AND k.revoked_at IS NULL
    `, [digest, scope]);
    if (rows[0]) return rows[0];
  }

  response.status(401).json({ error: scope === "read" ? "Invalid or missing read API key" : "Invalid or missing API key" });
}

function uuid(value: unknown, response: Response) {
  const result = ingestEventSchema.shape.eventId.safeParse(value);
  if (result.success) return result.data;
  response.status(400).json({ error: "ID must be a UUID" });
}

app.get("/v1/events/:eventId", async (request, response) => {
  const key = await keyFor(request, response, "read");
  if (!key) return;
  const eventId = uuid(request.params.eventId, response);
  if (!eventId) return;
  const { rows } = await pool.query(`
    SELECT e.event_id AS "eventId", e.occurred_at AS "occurredAt",
      e.received_at AS "receivedAt", e.message, e.stack_trace AS "stackTrace", e.environment, e.release
    FROM event_identities i JOIN events e USING (project_id, event_id, received_at)
    WHERE i.project_id = $1 AND i.event_id = $2
  `, [key.project_id, eventId]);
  if (!rows[0]) {
    response.status(404).json({ error: "Event not found" });
    return;
  }
  response.json(rows[0]);
});

app.get("/v1/incidents", async (request, response) => {
  const key = await keyFor(request, response, "read");
  if (key) await readIncidents(pool, key.project_id, request, response);
});

app.get("/v1/incidents/:incidentId", async (request, response) => {
  const key = await keyFor(request, response, "read");
  if (key) await readIncident(pool, key.project_id, request, response);
});

app.use("/dashboard/api", dashboardRouter(pool, (ip) => allowDashboardAuth(redis, ip)));
app.use("/dashboard", express.static(fileURLToPath(new URL("../../../frontend/dist/", import.meta.url)), {
  setHeaders(response) {
    response.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    response.setHeader("X-Content-Type-Options", "nosniff");
  },
}));

app.post("/v1/events", async (request, response) => {
  const receivedAt = new Date().toISOString();
  const key = await keyFor(request, response, "ingest");
  if (!key) return;
  const parsed = ingestEventSchema.safeParse(request.body);

  if (!parsed.success) {
    response.status(400).json({
      error: "Invalid event",
      issues: parsed.error.issues.map(({ path, message }) => ({ path, message })),
    });
    return;
  }

  const denied = await consumeAllowance(redis, key);
  if (denied) {
    metrics.events.inc({ outcome: denied.reason });
    response.set("Retry-After", String(denied.retryAfter)).status(429).json({ error: denied.reason });
    return;
  }

  const event: EventEnvelope = { ...parsed.data, schemaVersion: 1, projectId: key.project_id, receivedAt };
  await metrics.span("events.publish", SpanKind.PRODUCER, context.active(), () => producer.send({
    topic: eventTopic,
    acks: -1,
    timeout: 5_000,
    messages: [{
      key: [event.projectId, event.eventId.toLowerCase()].join(":"),
      value: JSON.stringify(event),
      headers: metrics.outgoing(),
    }],
  }));
  metrics.events.inc({ outcome: "accepted" });
  response.status(202).json({ status: "accepted", eventId: event.eventId });
});

app.use((err: unknown, _request: Request, response: Response, next: express.NextFunction) => {
  if (response.headersSent) return next(err);
  const status = (err as { status?: number } | null)?.status;
  if (status === 400 || status === 413) {
    response.status(status).json({ error: status === 413 ? "Request body too large" : "Invalid request body" });
    return;
  }
  logger.error({ err }, "API request failed");
  response.status(503).json({ error: "Service unavailable" });
});

await producer.connect();
void redis.connect().catch((err) => logger.error({ err }, "Redis connection failed"));
const metricsServer = metrics.serveMetrics(Number(process.env.API_METRICS_PORT ?? 9464));
const server = app.listen(port, host, (err) => {
  if (err) {
    logger.fatal({ err, host, port }, "API failed to start");
    process.exitCode = 1;
    void closeConnections();
    return;
  }
  logger.info({ host, port }, "API listening");
});

async function closeConnections() {
  metricsServer.close();
  if (redis.isOpen) redis.destroy();
  const outcomes = await Promise.allSettled([producer.disconnect(), pool.end(), metrics.shutdown()]);
  for (const result of outcomes) {
    if (result.status === "rejected") {
      logger.error({ err: result.reason }, "Failed to close API connection");
      process.exitCode = 1;
    }
  }
}

process.once("SIGINT", () => server.close(() => void closeConnections()));
process.once("SIGTERM", () => server.close(() => void closeConnections()));
