import { readFile } from "node:fs/promises";
import { eventEnvelopeSchema } from "@incident-intel/contracts";
import { deadLetterTopic, eventTopic, kafkaClient } from "../shared/kafka.js";

const kafka = kafkaClient("incident-intel-admin");
const [action, filename] = process.argv.slice(2);
if (action === "init") {
  const admin = kafka.admin();
  await admin.connect();
  try {
    await admin.createTopics({
      waitForLeaders: true,
      topics: [eventTopic, deadLetterTopic].map((topic) => ({ topic, numPartitions: 3, replicationFactor: 1 })),
    });
  } finally {
    await admin.disconnect();
  }
} else if (action === "replay" && filename) {
  const input = JSON.parse(await readFile(filename, "utf8"));
  if (input.truncated === true) throw new Error("Use a complete corrected event envelope");
  const raw = typeof input.valueBase64 === "string" ? JSON.parse(Buffer.from(input.valueBase64, "base64").toString("utf8")) : input;
  const event = eventEnvelopeSchema.parse(raw);
  const producer = kafka.producer({ allowAutoTopicCreation: false });
  await producer.connect();
  try {
    await producer.send({
      topic: eventTopic,
      acks: -1,
      messages: [{ key: [event.projectId, event.eventId.toLowerCase()].join(":"), value: JSON.stringify(event) }],
    });
    console.log("Replayed event", event.eventId);
  } finally {
    await producer.disconnect();
  }
} else {
  throw new Error("Use init or replay <file.json>");
}
