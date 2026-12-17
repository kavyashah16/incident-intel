import { z } from "zod";

const postgresText = (length: number) => z.string().max(length).refine(
  (value) => !/[\u0000\uD800-\uDFFF]/u.test(value),
  "Text must be valid Unicode without null characters",
);
const dateTime = (offset: boolean) => z.iso.datetime({ offset }).refine(
  (value) => !value.startsWith("0000-"),
  "Year 0000 is unsupported",
);

export const ingestEventSchema = z.strictObject({
  eventId: z.uuid(),
  occurredAt: dateTime(true),
  message: postgresText(4_000).trim().min(1),
  stackTrace: postgresText(20_000).optional(),
  environment: postgresText(64).trim().min(1),
  release: postgresText(128).trim().min(1).optional(),
});

export const eventEnvelopeSchema = ingestEventSchema.extend({
  schemaVersion: z.literal(1),
  projectId: z.uuid(),
  receivedAt: dateTime(false),
});

export type IngestEvent = z.infer<typeof ingestEventSchema>;
export type EventEnvelope = z.infer<typeof eventEnvelopeSchema>;
