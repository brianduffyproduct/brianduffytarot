// Cookieless visit counter. Each event is saved as its own tiny record whose key holds
// everything we keep: time, event type, product, and a daily-changing visitor code.
// No cookies, no raw IP addresses, nothing that identifies a person is stored.
import { getStore } from "@netlify/blobs";
import { createHash, randomBytes } from "node:crypto";

const TYPES = new Set(["view", "tap", "checkout"]);
const PRODUCTS = new Set(["1", "2", "3", "video", "-"]);
const BOTS = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse/i;

const day = (ms) => new Date(ms).toISOString().slice(0, 10);

// A random salt per day, used to scramble visitor codes. Salts older than two days are
// deleted, so old visitor codes can never be traced back to anyone.
async function saltFor(store, today) {
  const key = `salt/${today}`;
  let salt = await store.get(key);
  if (!salt) {
    salt = randomBytes(16).toString("hex");
    await store.set(key, salt);
    const { blobs } = await store.list({ prefix: "salt/" });
    const keep = new Set([today, day(Date.now() - 86400000)]);
    await Promise.all(blobs.filter((b) => !keep.has(b.key.slice(5))).map((b) => store.delete(b.key)));
  }
  return salt;
}

export default async (req, context) => {
  if (req.method !== "POST") return new Response(null, { status: 405 });
  const ua = req.headers.get("user-agent") || "";
  if (BOTS.test(ua)) return new Response(null, { status: 204 });

  let body;
  try { body = JSON.parse(await req.text()); } catch { return new Response(null, { status: 400 }); }
  const type = String(body.type || "");
  const product = String(body.product || "-");
  if (!TYPES.has(type) || !PRODUCTS.has(product)) return new Response(null, { status: 400 });

  const store = getStore({ name: "analytics" });
  const now = Date.now();
  const today = day(now);
  const salt = await saltFor(store, today);
  const visitor = createHash("sha256").update(`${salt}|${context.ip || ""}|${ua}`).digest("hex").slice(0, 12);
  const rand = randomBytes(3).toString("hex");

  await store.set(`e/${today}/${now}_${type}_${product}_${visitor}_${rand}`, "");
  return new Response(null, { status: 204 });
};

export const config = { path: "/api/track" };
