import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { SpanKind } from "@opentelemetry/api";
import pino from "pino";
import { eventEnvelopeSchema, type EventEnvelope } from "@incident-intel/contracts";
import { database } from "../../../shared/database.js";
import { deadLetterTopic, eventTopic, kafkaClient } from "../../../shared/kafka.js";
import { telemetry } from "../../../shared/telemetry.js";
import { persistEvents } from "./persistence.js";

const logger = pino({ name: "incident-intel-ingestion-worker" });
const metrics = telemetry("incident-intel-ingestion-worker");
const pool = database();
const kafka = kafkaClient("incident-intel-ingestion-worker");
const producer = kafka.producer({ allowAutoTopicCreation: false });
const consumer = kafka.consumer({
  groupId: "incident-intel-ingestion-v1",
  allowAutoTopicCreation: false,
  maxBytesPerPartition: 512 * 1024,
  maxBytes: 2 * 1024 * 1024,
});
pool.on("error", (err) => logger.error({ err }, "Idle database connection failed"));
let stopping = false;
let metricsServer: ReturnType<typeof metrics.serveMetrics> | undefined;

async function stop() {
  if (stopping) return;
  stopping = true;
  metricsServer?.close();
  try {
    await consumer.disconnect();
  } finally {
    await Promise.allSettled([producer.disconnect(), pool.end(), metrics.shutdown()]);
  }
}

function stopOnSignal() {
  void stop().catch((err) => {
    process.exitCode = 1;
    logger.error({ err }, "Worker shutdown failed");
  });
}

process.once("SIGINT", stopOnSignal);
process.once("SIGTERM", stopOnSignal);
consumer.on(consumer.events.CRASH, ({ payload }) => {
  if (!payload.restart && !stopping) {
    process.exitCode = 1;
    stopOnSignal();
  }
});

function parseEvent(value: Buffer | null) {
  if (!value) return undefined;
  try {
    const parsed = eventEnvelopeSchema.safeParse(JSON.parse(value.toString("utf8")));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

try {
  await pool.query("SELECT 1");
  await producer.connect();
  await consumer.connect();
  await consumer.subscribe({ topic: eventTopic, fromBeginning: true });
  metricsServer = metrics.serveMetrics(Number(process.env.WORKER_METRICS_PORT ?? 9465));
  await consumer.run({
    autoCommit: false,
    eachBatchAutoResolve: false,
    eachBatch: async ({ batch, resolveOffset, heartbeat, isRunning, isStale }) => {
      const lastMessage = batch.messages.at(-1);
      const active = () => !stopping && isRunning() && !isStale();
      if (!lastMessage || !active()) return;
      const parsed = batch.messages.map((message) => ({ message, event: parseEvent(message.value) }));
      let failures = 0;

      while (active()) {
        try {
          const ids = [...new Set(parsed.flatMap(({ event }) => event ? [event.projectId.toLowerCase()] : []))];
          const projects = await pool.query<{ id: string }>("SELECT id FROM projects WHERE id = ANY($1::uuid[])", [ids]);
          const known = new Set(projects.rows.map(({ id }) => id));
          const valid: EventEnvelope[] = [];
          for (const { message, event } of parsed) {
            if (!active()) return;
            if (event && known.has(event.projectId.toLowerCase())) {
              valid.push(event);
              continue;
            }
            const source = { topic: batch.topic, partition: batch.partition, offset: message.offset };
            const value = message.value ?? Buffer.alloc(0);
            await producer.send({
              topic: deadLetterTopic,
              acks: -1,
              messages: [{
                key: [source.topic, source.partition, source.offset].join(":"),
                value: JSON.stringify({
                  source,
                  reason: event ? "unknown_project" : "invalid_envelope",
                  failedAt: new Date().toISOString(),
                  valueBase64: value.subarray(0, 512 * 1024).toString("base64"),
                  truncated: value.length > 512 * 1024,
                  sha256: createHash("sha256").update(value).digest("hex"),
                }),
              }],
            });
            metrics.events.inc({ outcome: "dead_letter" });
            await heartbeat();
          }
          if (!active()) return;
          // The batch span follows the first available event trace and records the batch size.
          const headers = batch.messages.find(({ headers }) => headers?.traceparent)?.headers ?? {};
          const timer = metrics.operationSeconds.startTimer({ operation: "persist_batch" });
          let inserted: number;
          try {
            inserted = await metrics.span("events.persist", SpanKind.CONSUMER, metrics.incoming(headers), () =>
              persistEvents(pool, valid, heartbeat));
          } finally {
            timer();
          }

          if (!active()) return;
          await heartbeat();
          const nextOffset = (BigInt(batch.lastOffset()) + 1n).toString();
          await consumer.commitOffsets([{ topic: batch.topic, partition: batch.partition, offset: nextOffset }]);
          resolveOffset(lastMessage.offset);
          const lag = BigInt(batch.highWatermark) - BigInt(nextOffset);
          metrics.lag.set({ partition: String(batch.partition) }, Number(lag > 0n ? lag : 0n));
          metrics.events.inc({ outcome: "inserted" }, inserted);
          metrics.events.inc({ outcome: "duplicate" }, valid.length - inserted);
          logger.info({ partition: batch.partition, received: parsed.length, inserted, nextOffset }, "Event batch persisted");
          return;
        } catch (err) {
          if (!active()) return;
          failures++;
          metrics.events.inc({ outcome: "batch_retry" });
          const backoffMs = Math.min(5_000, 250 * 2 ** Math.min(failures, 5));
          logger.warn({ err, partition: batch.partition, backoffMs }, "Event batch will retry");
          // Keep group membership during a storage outage, without fetching another batch.
          for (let remaining = backoffMs; active() && remaining > 0; remaining -= 1_000) {
            await heartbeat();
            await delay(Math.min(remaining, 1_000));
          }
        }
      }
    },
  });
} catch (err) {
  logger.fatal({ err }, "Worker startup failed");
  process.exitCode = 1;
  await stop();
}
