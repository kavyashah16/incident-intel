import { setTimeout as delay } from "node:timers/promises";
import pino from "pino";
import { database } from "../../../../shared/database.js";
import { telemetry } from "../../../../shared/telemetry.js";
import { analyzeIncidents } from "./analysis.js";

const logger = pino({ name: "incident-intel-intelligence-worker" });
const metrics = telemetry("incident-intel-intelligence-worker");
const pool = database();
pool.on("error", (err) => logger.error({ err }, "Idle database connection failed"));
const metricsServer = metrics.serveMetrics(Number(process.env.AI_METRICS_PORT ?? 9466));
const stop = new AbortController();
process.once("SIGINT", () => stop.abort());
process.once("SIGTERM", () => stop.abort());

try {
  while (!stop.signal.aborted) {
    try {
      const time = metrics.operationSeconds.startTimer({ operation: "incident_analysis" });
      try {
        const result = await analyzeIncidents(pool);
        if (result.incidents) {
          metrics.events.inc({ outcome: "analyzed" }, result.incidents);
          logger.info(result, "Incidents analyzed");
        }
      } finally {
        time();
      }
    } catch (err) {
      metrics.events.inc({ outcome: "analysis_retry" });
      logger.warn({ err }, "Incident analysis will retry");
    }
    await delay(2_000, undefined, { signal: stop.signal }).catch((err) => {
      if (!stop.signal.aborted) throw err;
    });
  }
} finally {
  metricsServer.close();
  await Promise.allSettled([pool.end(), metrics.shutdown()]);
}
