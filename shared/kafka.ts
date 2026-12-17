import kafkaJs from "kafkajs";

export const eventTopic = "events.v1";
export const deadLetterTopic = "events.dlq.v1";

export function kafkaClient(clientId: string) {
  const brokers = (process.env.KAFKA_BROKERS ?? "").split(",").map((broker) => broker.trim()).filter(Boolean);
  if (!brokers.length) throw new Error("KAFKA_BROKERS is required");
  return new kafkaJs.Kafka({ clientId, brokers, connectionTimeout: 3_000, requestTimeout: 5_000, retry: { retries: 4 } });
}
