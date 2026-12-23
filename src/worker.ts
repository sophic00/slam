import type { EntriesPage, Entry } from "./api.ts";
import { QUESTIONS } from "./questions.ts";

const MAX_BODY = 8000;
const MAX_ENTRIES = 1000;
const PAGE_SIZE = 100;
const API_HEADERS = {
  "cache-control": "no-store",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "x-robots-tag": "noindex",
  "vary": "authorization",
};

/** A row of the entries table. */
interface Row { id: number; name: string; answers: string; created_at: string }
type Body = { text: string; error?: undefined } | { error: 400 | 413 };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const idMatch = /^\/api\/entries\/([^/]+)$/.exec(url.pathname);
    if (url.pathname === "/api/entries") {
      if (request.method !== "GET" && request.method !== "POST") {
        return reply(405, { error: "method" }, { allow: "GET, POST" });
      }
    } else if (idMatch) {
      if (request.method !== "DELETE") {
        return reply(405, { error: "method" }, { allow: "DELETE" });
      }
    } else {
      return new Response("Not found", { status: 404, headers: { ...API_HEADERS, "content-type": "text/plain; charset=utf-8" } });
    }

    // Slows down spam and guesses at the key. Nothing about the visitor is stored.
    const ip = request.headers.get("cf-connecting-ip") ?? "local";
    let success: boolean;
    try {
      ({ success } = await env.LIMIT.limit({ key: `${request.method} ${ip}` }));
    } catch {
      return reply(500, { error: "server" });
    }
    if (!success) return reply(429, { error: "busy" }, { "retry-after": "60" });

    if (idMatch) return deleteEntry(request, env, idMatch[1]);
    return request.method === "POST" ? addEntry(request, env, url) : listEntries(request, env, url);
  },
} satisfies ExportedHandler<Env>;

/** Anyone with the link may add an entry. Nothing comes back but "ok". */
async function addEntry(request: Request, env: Env, url: URL): Promise<Response> {
  const origin = request.headers.get("origin");
  if ((origin && origin !== url.origin) || request.headers.get("sec-fetch-site") === "cross-site") {
    return reply(403, { error: "origin" });
  }
  const media = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (media !== "application/json") return reply(415, { error: "type" });

  const read = await readBody(request, MAX_BODY);
  if (read.error) return reply(read.error, { error: read.error === 413 ? "too long" : "invalid" });
  const entry = readEntry(read.text);
  if (!entry) return reply(400, { error: "invalid" });

  try {
    const result = await env.DB.prepare(
      "INSERT INTO entries (name, answers) SELECT ?, ? WHERE (SELECT COUNT(*) FROM entries) < ?"
    ).bind(entry.name, JSON.stringify(entry.answers), MAX_ENTRIES).run();
    if (!result.meta?.changes) return reply(503, { error: "full" });
  } catch {
    return reply(500, { error: "server" });
  }
  return reply(201, { ok: true });
}

/** Only the owner may read. */
async function listEntries(request: Request, env: Env, url: URL): Promise<Response> {
  if (!(await isOwner(request, env))) return reply(401, { error: "key" });

  const rawLimit = url.searchParams.get("limit");
  const limit = rawLimit ? Math.min(Math.max(Number.parseInt(rawLimit, 10) || PAGE_SIZE, 1), PAGE_SIZE) : PAGE_SIZE;
  const rawBefore = url.searchParams.get("before");
  const before = rawBefore && /^\d+$/.test(rawBefore) ? Number.parseInt(rawBefore, 10) : null;
  if (rawBefore && (!before || !Number.isSafeInteger(before))) return reply(400, { error: "invalid" });

  try {
    const stmt = before
      ? env.DB.prepare("SELECT id, name, answers, created_at FROM entries WHERE id < ? ORDER BY id DESC LIMIT ?").bind(before, limit + 1)
      : env.DB.prepare("SELECT id, name, answers, created_at FROM entries ORDER BY id DESC LIMIT ?").bind(limit + 1);
    const { results } = await stmt.all<Row>();
    const hasMore = results.length > limit;
    const page = hasMore ? results.slice(0, limit) : results;
    const entries = page.map((r) => ({ id: r.id, name: r.name, at: r.created_at, answers: parseAnswers(r.answers) }));
    const nextBefore = hasMore && page.length ? page[page.length - 1].id : null;
    return reply(200, { entries, nextBefore } satisfies EntriesPage);
  } catch {
    return reply(500, { error: "server" });
  }
}

/** Only the owner may delete an entry. */
async function deleteEntry(request: Request, env: Env, rawId: string): Promise<Response> {
  if (!(await isOwner(request, env))) return reply(401, { error: "key" });

  const id = /^[1-9]\d*$/.test(rawId) ? Number(rawId) : 0;
  if (!id || !Number.isSafeInteger(id)) return reply(400, { error: "invalid" });

  try {
    const result = await env.DB.prepare("DELETE FROM entries WHERE id = ?").bind(id).run();
    if (!result.meta?.changes) return reply(404, { error: "missing" });
  } catch {
    return reply(500, { error: "server" });
  }
  return reply(200, { ok: true });
}

/** Stream the request body up to maxBytes UTF-8 bytes without buffering unbounded payloads. */
async function readBody(request: Request, maxBytes: number): Promise<Body> {
  const cl = request.headers.get("content-length");
  if (cl !== null && /^\d+$/.test(cl.trim()) && Number(cl) > maxBytes) return { error: 413 };
  if (!request.body) return { text: "" };

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return { error: 413 };
      }
      chunks.push(value);
    }
  } catch {
    return { error: 400 };
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return { text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes) };
  } catch {
    return { error: 400 };
  }
}

/** Remove C0/C1 controls (except newline) and BiDi/invisible formatting characters, collapsing excess newlines. */
const clean = (s: string): string =>
  s
    .replace(/\r\n?/g, "\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F\u200B\u200C\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

const hasVisible = (s: string): boolean => s.replace(/[\s\p{Cf}\u115F\u1160\u2800\u3164\uFFA0]/gu, "").length > 0;

function parseAnswers(raw: string): Entry["answers"] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [["(unreadable entry)", ""]];
  }
}

/** Turn a request body into { name, answers }, or null if it isn't a proper entry. */
function readEntry(body: string): Pick<Entry, "name" | "answers"> | null {
  let given: unknown;
  try { given = JSON.parse(body); } catch { return null; }
  if (!given || typeof given !== "object" || Array.isArray(given)) return null;
  const said: Record<string, string> = {};
  for (const q of QUESTIONS) {
    const text: unknown = Object.hasOwn(given, q.id) ? (given as Record<string, unknown>)[q.id] : "";
    if (typeof text !== "string" || text.length > q.max) return null;
    said[q.id] = clean(text);
  }
  if (!hasVisible(said.name)) return null;
  return { name: said.name, answers: QUESTIONS.filter((q) => q.id !== "name" && hasVisible(said[q.id])).map((q): [string, string] => [q.ask, said[q.id]]) };
}

/** Compare hashes, so the time it takes says nothing about the key. Without a key set, nobody gets in. */
async function isOwner(request: Request, env: Env): Promise<boolean> {
  const match = /^Bearer (\S+)$/i.exec(request.headers.get("authorization") ?? "");
  if (!env.OWNER_KEY || !match) return false;
  const [a, b] = await Promise.all([match[1], env.OWNER_KEY].map((s) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))));
  return crypto.subtle.timingSafeEqual(a, b);
}

const reply = (status: number, data: unknown, extra: Record<string, string> = {}): Response => Response.json(data, { status, headers: { ...API_HEADERS, ...extra } });
