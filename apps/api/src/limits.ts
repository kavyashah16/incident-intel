import { createClient } from "redis";

export function createLimiter(onError: (error: Error) => void) {
  if (!process.env.REDIS_URL) throw new Error("REDIS_URL is required");
  const client = createClient({
    url: process.env.REDIS_URL,
    disableOfflineQueue: true,
    socket: { connectTimeout: 3_000 },
  });
  client.on("error", onError);
  return client;
}

const consume = `
  if tonumber(redis.call('GET', KEYS[1]) or '0') >= tonumber(ARGV[1]) then return 1 end
  if tonumber(redis.call('GET', KEYS[2]) or '0') >= tonumber(ARGV[2]) then return 2 end
  redis.call('INCR', KEYS[1])
  redis.call('EXPIREAT', KEYS[1], ARGV[3])
  redis.call('INCR', KEYS[2])
  redis.call('EXPIREAT', KEYS[2], ARGV[4])
  return 0
`;

export async function consumeAllowance(client: ReturnType<typeof createLimiter>, tenant: {
  tenant_id: string; ingest_per_minute: number; ingest_per_month: number;
}) {
  const now = new Date();
  const second = Math.floor(now.getTime() / 1_000);
  const minuteEnd = (Math.floor(second / 60) + 1) * 60;
  const monthEnd = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1) / 1_000;
  const prefix = "incident-intel:{" + tenant.tenant_id + "}";
  const result = await client.eval(consume, {
    keys: [prefix + ":minute:" + minuteEnd, prefix + ":month:" + monthEnd],
    arguments: [tenant.ingest_per_minute, tenant.ingest_per_month, minuteEnd, monthEnd].map(String),
  });
  if (result === 0) return;
  return {
    reason: result === 1 ? "rate_limit_exceeded" : "monthly_quota_exceeded",
    retryAfter: (result === 1 ? minuteEnd : monthEnd) - second,
  };
}

export async function allowDashboardAuth(client: ReturnType<typeof createLimiter>, ip: string) {
  const result = await client.eval(`
    local attempts = redis.call('INCR', KEYS[1])
    if attempts == 1 then redis.call('EXPIRE', KEYS[1], 60) end
    return attempts
  `, { keys: ["incident-intel:dashboard-auth:" + ip], arguments: [] });
  return Number(result) <= 10;
}
