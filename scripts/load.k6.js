import http from "k6/http";
import { check } from "k6";
import { randomBytes } from "k6/crypto";

export const options = {
  vus: Number(__ENV.VUS || 5),
  duration: __ENV.DURATION || "30s",
  thresholds: {
    http_req_duration: ["p(95)<250"],
    http_req_failed: ["rate<0.01"],
  },
};

export default function () {
  if (!__ENV.INGEST_API_KEY) throw new Error("INGEST_API_KEY is required");
  const bytes = new Uint8Array(randomBytes(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
  const eventId = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
  const response = http.post((__ENV.API_URL || "http://127.0.0.1:3000") + "/v1/events", JSON.stringify({
    eventId,
    occurredAt: new Date().toISOString(),
    message: "Synthetic checkout timeout",
    environment: "load-test",
  }), { headers: { "content-type": "application/json", "x-api-key": __ENV.INGEST_API_KEY } });
  check(response, { "event accepted": (result) => result.status === 202 });
}
