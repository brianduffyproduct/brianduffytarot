// Visitor stats for the /live page. Requires the same PIN as the live switch.
// Also deletes visit records older than 90 days, as the privacy page promises.
import { getStore } from "@netlify/blobs";

const DAY = 86400000;
const KEEP_DAYS = 90;
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

const parse = (key) => {
  const [ms, type, product, visitor] = key.split("/")[2].split("_");
  return { ms: Number(ms), type, product, visitor };
};

function summarize(events) {
  const visitors = new Set(), taps = {}, checkouts = {};
  let views = 0;
  for (const e of events) {
    if (e.type === "view") { views++; visitors.add(e.visitor); }
    if (e.type === "tap") taps[e.product] = (taps[e.product] || 0) + 1;
    if (e.type === "checkout") checkouts[e.product] = (checkouts[e.product] || 0) + 1;
  }
  const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
  return { visitors: visitors.size, views, taps: sum(taps), checkouts: sum(checkouts), tapsBy: taps, checkoutsBy: checkouts };
}

export default async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const pin = process.env.LIVE_PIN;
  let body;
  try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  if (!pin || String(body.pin || "") !== pin) return json({ error: "Wrong PIN" }, 401);

  const analytics = getStore({ name: "analytics" });
  const live = getStore({ name: "live", consistency: "strong" });
  const now = Date.now();

  const { blobs } = await analytics.list({ prefix: "e/" });
  const cutoff = now - KEEP_DAYS * DAY;
  const events = [], old = [];
  for (const b of blobs) {
    const e = parse(b.key);
    (e.ms < cutoff ? old : events).push(e.ms < cutoff ? b.key : e);
  }
  await Promise.all(old.map((k) => analytics.delete(k)));

  const within = (from, to = Infinity) => events.filter((e) => e.ms >= from && e.ms < to);
  const sessions = ((await live.get("sessions", { type: "json" })) || [])
    .slice(-10).reverse()
    .map((s) => ({ ...s, ...summarize(within(s.start, s.end || now)) }));

  return json({
    sessions,
    last24h: summarize(within(now - DAY)),
    last7d: summarize(within(now - 7 * DAY)),
    last30d: summarize(within(now - 30 * DAY)),
  });
};

export const config = { path: "/api/stats" };
