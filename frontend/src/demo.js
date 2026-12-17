// Public, read-only examples. Derive every summary and list from the same buckets.
const projects = [{ id: "checkout", name: "Checkout API" }, { id: "store", name: "Storefront" }];
const samples = [
  ["Payment provider timed out", "production", "The payment service didn't respond within 10 seconds. Check provider latency and the timeout configured on the checkout client."],
  ["Database connection refused", "staging", "The application could not open a database connection. Check whether the staging database is accepting connections."],
  ["Invalid checkout session", "development", "The session ID was missing or expired when the customer returned to checkout."],
  ["Failed to retrieve customer profile", "production", "Profile requests failed while reading the customer record. Check the response from the profile service."],
  ["Inventory lookup failed", "production", "Product pages couldn't fetch inventory data. Check the inventory service for slow responses."],
  ["Image transformation failed", "staging", "The image service could not resize the requested file. Review the source file and format."],
];
const hour = 3600000;
const pattern = [19, 26, 17, 46, 21, 31, 24, 37, 82, 41, 30, 39, 28, 57, 45, 32, 51, 93, 54, 62, 36, 42, 21, 30];

function projectData(store) {
  const now = Date.now();
  const end = Math.floor(now / hour) * hour;
  const groups = samples.slice(store ? 2 : 0, store ? 6 : 4).map(([title, environment, summary], index) => ({
    id: "sample-" + index, title, environment, summary: { source: "llm", summary },
    eventCount: 0, firstSeen: end - (700 - index) * hour, recentEvents: [],
  }));
  const buckets = [];
  for (let i = 719; i >= 0; i--) {
    const start = end - i * hour;
    const base = pattern[(23 - i % 24 + (store ? 7 : 0)) % 24];
    const total = Math.round(base * (store ? .45 : 1) * (i < 24 ? 1 : .72 + .43 * Math.sin(i / 46)));
    const counts = [Math.floor(total * .53), Math.floor(total * .27), Math.floor(total * .12)];
    counts.push(total - counts.reduce((sum, n) => sum + n, 0));
    buckets.push({start, counts});
    groups.forEach((group, index) => {
      group.eventCount += counts[index];
      if (counts[index] && group.firstSeen > start) group.firstSeen = start;
      if (i) return;
      for (let j = 0; j < Math.min(10,group.eventCount); j++) {
        const occurredAt = now - (index + 1 + j * 5) * 60000;
        group.recentEvents.push({ eventId: group.id + "-" + j, occurredAt, message: group.title, release: "v2.8.1" });
      }
      group.lastSeen = group.recentEvents[0].occurredAt;
    });
  }
  return { groups, buckets, end };
}

export function createDemo() {
  const examples = { checkout: projectData(false), store: projectData(true) };
  return async function readExample(path) {
    const [route, query] = path.split("?");
    const params = new URLSearchParams(query);
    if (route === "/projects") return {projects};
    const [,, id, resource, target] = route.split("/");
    const { groups, buckets, end } = examples[id];
    if (resource === "incidents") {
      if (target) return groups.find(group => group.id === target);
      const env = params.get("environment");
      const q = params.get("q")?.toLowerCase() ?? "";
      const incidents = groups.filter(item => (!env || item.environment === env) && item.title.toLowerCase().includes(q));
      if (params.get("sort") === "volume") incidents.sort((a,b) => b.eventCount - a.eventCount);
      return { incidents };
    }
    const period = params.get("period");
    const step = period === "24h" ? hour : 24 * hour;
    const length = parseInt(period, 10);
    const first = Math.floor(end / step) * step - (length - 1) * step;
    const series = Array.from({length}, (_,i) => ({start: first + i * step, count: 0}));
    const totals = new Map();
    let totalEvents = 0;
    for (const bucket of buckets) {
      if (bucket.start < first) continue;
      bucket.counts.forEach((n, i) => {
        const env = groups[i].environment;
        totals.set(env, (totals.get(env) ?? 0) + n);
        series[Math.floor((bucket.start - first) / step)].count += n;
        totalEvents += n;
      });
    }
    const environments = Array.from(totals, ([environment,count]) => ({environment,count})).sort((a,b) => b.count-a.count);
    return {series,totalEvents,environments,environmentCount:totals.size,incidentGroups:groups.length};
  };
}
