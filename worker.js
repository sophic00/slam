import { QUESTIONS } from "./public/questions.js";

const MAX_BODY = 8000;

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== "/api/entries") return new Response("Not found", { status: 404 });
    if (request.method !== "GET" && request.method !== "POST") return reply(405, { error: "method" });

    // Slows down spam and guesses at the key. Nothing about the visitor is stored.
    const { success } = await env.LIMIT.limit({ key: `${request.method} ${request.headers.get("cf-connecting-ip")}` });
    if (!success) return reply(429, { error: "busy" });

    return request.method === "POST" ? addEntry(request, env) : listEntries(request, env);
  },
};

/** Anyone with the link may add an entry. Nothing comes back but "ok". */
async function addEntry(request, env) {
  const body = await request.text();
  if (body.length > MAX_BODY) return reply(413, { error: "too long" });
  const entry = readEntry(body);
  if (!entry) return reply(400, { error: "invalid" });
  await env.DB.prepare("INSERT INTO entries (name, answers) VALUES (?, ?)").bind(entry.name, JSON.stringify(entry.answers)).run();
  return reply(201, { ok: true });
}

/** Only the owner may read. */
async function listEntries(request, env) {
  if (!(await isOwner(request, env))) return reply(401, { error: "key" });
  const { results } = await env.DB.prepare("SELECT id, name, answers, created_at FROM entries ORDER BY id DESC").all();
  return reply(200, results.map((r) => ({ id: r.id, name: r.name, at: r.created_at, answers: JSON.parse(r.answers) })));
}

/** Turn a request body into { name, answers }, or null if it isn't a proper entry. */
function readEntry(body) {
  let given;
  try { given = JSON.parse(body); } catch { return null; }
  if (!given || typeof given !== "object") return null;
  const said = {};
  for (const q of QUESTIONS) {
    const text = given[q.id] ?? "";
    if (typeof text !== "string" || text.length > q.max) return null;
    said[q.id] = text.trim();
  }
  if (!said.name) return null;
  return { name: said.name, answers: QUESTIONS.filter((q) => q.id !== "name" && said[q.id]).map((q) => [q.ask, said[q.id]]) };
}

/** Compare hashes, so the time it takes says nothing about the key. Without a key set, nobody gets in. */
async function isOwner(request, env) {
  const [scheme, key] = (request.headers.get("authorization") ?? "").split(" ");
  if (!env.OWNER_KEY || scheme !== "Bearer" || !key) return false;
  const [a, b] = await Promise.all([key, env.OWNER_KEY].map((s) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))));
  return crypto.subtle.timingSafeEqual(a, b);
}

const reply = (status, data) => Response.json(data, { status, headers: { "cache-control": "no-store" } });
