import { context, propagation, SpanKind, SpanStatusCode, trace, type Context } from "@opentelemetry/api";
import { W3CTraceContextPropagator } from "@opentelemetry/core";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { BatchSpanProcessor, NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import { createServer } from "node:http";
import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from "prom-client";

export function telemetry(service: string) {
  const endpoint = process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT;
  const provider = new NodeTracerProvider({
    resource: resourceFromAttributes({ "service.name": service }),
    spanProcessors: endpoint ? [new BatchSpanProcessor(new OTLPTraceExporter({ url: endpoint }), {
      maxQueueSize: 512,
      exportTimeoutMillis: 3_000,
    })] : [],
  });
  provider.register({ propagator: new W3CTraceContextPropagator() });
  const tracer = trace.getTracer(service);
  const registry = new Registry();
  collectDefaultMetrics({ register: registry });
  const requests = new Counter({ name: "incident_http_requests_total", help: "Completed HTTP requests", labelNames: ["method", "route", "status"] as const, registers: [registry] });
  const requestSeconds = new Histogram({ name: "incident_http_request_seconds", help: "HTTP request latency in seconds", labelNames: ["method", "route"] as const, registers: [registry] });
  const events = new Counter({ name: "incident_events_total", help: "Event processing outcomes", labelNames: ["outcome"] as const, registers: [registry] });
  const operationSeconds = new Histogram({ name: "incident_operation_seconds", help: "Operation duration in seconds", labelNames: ["operation"] as const, registers: [registry] });
  const lag = new Gauge({ name: "incident_kafka_observed_lag", help: "Records behind the high watermark at the last successful batch commit", labelNames: ["partition"] as const, registers: [registry] });

  function incoming(headers: Record<string, unknown>) {
    const value = headers.traceparent;
    if (typeof value === "string" || Buffer.isBuffer(value)) {
      return propagation.extract(context.active(), { traceparent: value.toString() });
    }
    return context.active();
  }

  async function span<T>(name: string, kind: SpanKind, parent: Context, run: () => Promise<T>) {
    return tracer.startActiveSpan(name, { kind }, parent, async (current) => {
      try {
        return await run();
      } catch (error) {
        current.setStatus({ code: SpanStatusCode.ERROR });
        throw error;
      } finally {
        current.end();
      }
    });
  }

  function outgoing() {
    const headers: Record<string, string> = {};
    propagation.inject(context.active(), headers);
    return headers;
  }

  function serveMetrics(port: number) {
    const server = createServer(async (request, response) => {
      if (request.url !== "/metrics") {
        response.writeHead(404).end();
        return;
      }
      response.setHeader("Content-Type", registry.contentType);
      response.end(await registry.metrics());
    }).listen(port, process.env.METRICS_HOST ?? "127.0.0.1");
    return server;
  }

  return { registry, requests, requestSeconds, events, operationSeconds, lag, incoming, outgoing, span, tracer, serveMetrics, shutdown: () => provider.shutdown() };
}
