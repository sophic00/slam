import assert from "node:assert/strict";
import { timingSafeEqual } from "node:crypto";
import { test } from "node:test";
import type { EntriesPage } from "../src/api.ts";

// Cloudflare Workers exposes crypto.subtle.timingSafeEqual; Node keeps it on node:crypto.
if (typeof crypto.subtle.timingSafeEqual !== "function") {
  crypto.subtle.timingSafeEqual = (a, b) => timingSafeEqual(new Uint8Array(a as ArrayBuffer), new Uint8Array(b as ArrayBuffer));
}

const { default: worker } = await import("../src/worker.ts");

const ORIGIN = "https://slam.sophic.dev";
const SECRET = "0123456789abcdef0123456789abcdef";

interface Fakes {
  owner?: string;
  limitOk?: boolean;
  limitThrows?: boolean;
  dbThrows?: boolean;
  rows?: { id: number; name: string; answers: string; created_at: string }[];
  insertChanges?: number;
}

/** A stand-in for the Worker's bindings, with only the parts it calls. It also keeps what was asked of it. */
function makeEnv({ owner = SECRET, limitOk = true, limitThrows = false, dbThrows = false, rows = [], insertChanges = 1 }: Fakes = {}) {
  const inserted: unknown[][] = [];
  const queries: { sql: string; params: unknown[] }[] = [];
  const env = {
    OWNER_KEY: owner,
    inserted,
    queries,
    LIMIT: {
      async limit() {
        if (limitThrows) throw new Error("boom");
        return { success: limitOk };
      },
    },
    DB: {
      prepare(sql: string) {
        let params: unknown[] = [];
        const stmt = {
          bind(...args: unknown[]) { params = args; return stmt; },
          async run() {
            if (dbThrows) throw new Error("db boom");
            queries.push({ sql, params });
            if (insertChanges) inserted.push(params);
            return { meta: { changes: insertChanges } };
          },
          async all() {
            if (dbThrows) throw new Error("db boom");
            queries.push({ sql, params });
            return { results: rows };
          },
        };
        return stmt;
      },
    },
  };
  return env as unknown as Env & Pick<typeof env, "inserted" | "queries">;
}

function assertApiHeaders(res: Response) {
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.equal(res.headers.get("x-robots-tag"), "noindex");
  assert.equal(res.headers.get("referrer-policy"), "no-referrer");
  assert.equal(res.headers.get("content-security-policy"), "default-src 'none'; frame-ancestors 'none'");
  assert.equal(res.headers.get("vary"), "authorization");
}

/** `duplex` is what Node needs before it sends a stream. */
const req = (path: string, init: RequestInit<IncomingRequestCfProperties> & { duplex?: "half" } = {}) => new Request<unknown, IncomingRequestCfProperties>(`${ORIGIN}${path}`, init);

test("unknown paths return 404 with security headers", async () => {
  const r = await worker.fetch(req("/nope"), makeEnv());
  assert.equal(r.status, 404);
  assertApiHeaders(r);
});

test("unsupported methods return 405 with Allow header", async () => {
  const r = await worker.fetch(req("/api/entries", { method: "DELETE" }), makeEnv());
  assert.equal(r.status, 405);
  assert.equal(r.headers.get("allow"), "GET, POST");
  assertApiHeaders(r);

  const byId = await worker.fetch(req("/api/entries/1", { method: "GET" }), makeEnv());
  assert.equal(byId.status, 405);
  assert.equal(byId.headers.get("allow"), "DELETE");
  assertApiHeaders(byId);

  const nested = await worker.fetch(req("/api/entries/1/extra", { method: "DELETE" }), makeEnv());
  assert.equal(nested.status, 404);
  assertApiHeaders(nested);

  const trailing = await worker.fetch(req("/api/entries/", { method: "DELETE" }), makeEnv());
  assert.equal(trailing.status, 404);
  assertApiHeaders(trailing);
});

test("rate limit returns 429 with Retry-After and errors return 500", async () => {
  const limited = await worker.fetch(req("/api/entries"), makeEnv({ limitOk: false }));
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "60");
  assertApiHeaders(limited);

  const failed = await worker.fetch(req("/api/entries"), makeEnv({ limitThrows: true }));
  assert.equal(failed.status, 500);
  assertApiHeaders(failed);
});

test("POST rejects foreign Origin, cross-site Fetch Metadata, and non-JSON Content-Type", async () => {
  const badOrigin = await worker.fetch(
    req("/api/entries", { method: "POST", headers: { origin: "https://evil.example", "content-type": "application/json" }, body: '{"name":"a"}' }),
    makeEnv(),
  );
  assert.equal(badOrigin.status, 403);
  assertApiHeaders(badOrigin);

  const crossSite = await worker.fetch(
    req("/api/entries", { method: "POST", headers: { "sec-fetch-site": "cross-site", "content-type": "application/json" }, body: '{"name":"a"}' }),
    makeEnv(),
  );
  assert.equal(crossSite.status, 403);

  const plain = await worker.fetch(
    req("/api/entries", { method: "POST", headers: { "content-type": "text/plain" }, body: '{"name":"a"}' }),
    makeEnv(),
  );
  assert.equal(plain.status, 415);
});

test("POST enforces UTF-8 byte cap via Content-Length and streaming, and rejects invalid UTF-8", async () => {
  const clTooBig = await worker.fetch(
    req("/api/entries", { method: "POST", headers: { "content-type": "application/json", "content-length": "9000" }, body: '{"name":"a"}' }),
    makeEnv(),
  );
  assert.equal(clTooBig.status, 413);

  const multi = JSON.stringify({ name: "a", word: "ह".repeat(3000) });
  assert.ok(multi.length < 8000);
  assert.ok(new TextEncoder().encode(multi).byteLength > 8000);
  const stream = new ReadableStream({
    start(ctrl) {
      ctrl.enqueue(new TextEncoder().encode(multi));
      ctrl.close();
    },
  });
  const streamedTooBig = await worker.fetch(
    req("/api/entries", { method: "POST", headers: { "content-type": "application/json" }, body: stream, duplex: "half" }),
    makeEnv(),
  );
  assert.equal(streamedTooBig.status, 413);

  const badUtf8 = new ReadableStream({
    start(ctrl) {
      ctrl.enqueue(new Uint8Array([0xff, 0xfe]));
      ctrl.close();
    },
  });
  const invalidUtf8 = await worker.fetch(
    req("/api/entries", { method: "POST", headers: { "content-type": "application/json" }, body: badUtf8, duplex: "half" }),
    makeEnv(),
  );
  assert.equal(invalidUtf8.status, 400);
});

test("POST validates JSON shape, strips control/BiDi chars, keeps emoji, and enforces entry cap", async () => {
  const arr = await worker.fetch(req("/api/entries", { method: "POST", headers: { "content-type": "application/json" }, body: "[]" }), makeEnv());
  assert.equal(arr.status, 400);

  const invisible = await worker.fetch(
    req("/api/entries", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "\u200B\u3164\u2800" }) }),
    makeEnv(),
  );
  assert.equal(invisible.status, 400);

  const envOk = makeEnv();
  const created = await worker.fetch(
    req("/api/entries", {
      method: "POST",
      headers: { origin: ORIGIN, "sec-fetch-site": "same-origin", "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        name: "Asha\u202E\u0000",
        memory: "line1\r\n\r\n\r\nline2",
        book: "👨‍👩‍👧",
        __proto__: { polluted: true },
      }),
    }),
    envOk,
  );
  assert.equal(created.status, 201);
  assertApiHeaders(created);
  assert.equal("polluted" in {}, false);
  assert.equal(envOk.inserted[0][0], "Asha");
  assert.deepEqual(JSON.parse(String(envOk.inserted[0][1])), [
    ["Our best memory?", "line1\n\nline2"],
    ["A book I should read?", "👨‍👩‍👧"],
  ]);
  assert.equal(envOk.inserted[0][2], 1000);

  const full = await worker.fetch(
    req("/api/entries", { method: "POST", headers: { "content-type": "application/json" }, body: '{"name":"Asha"}' }),
    makeEnv({ insertChanges: 0 }),
  );
  assert.equal(full.status, 503);
});

test("GET checks Bearer auth strictly, paginates, survives corrupt rows, and handles DB errors", async () => {
  assert.equal((await worker.fetch(req("/api/entries"), makeEnv({ owner: "" }))).status, 401);
  assert.equal((await worker.fetch(req("/api/entries", { headers: { authorization: `Bearer ${SECRET} extra` } }), makeEnv())).status, 401);
  assert.equal((await worker.fetch(req("/api/entries", { headers: { authorization: "Bearer wrong" } }), makeEnv())).status, 401);

  const badBefore = await worker.fetch(req("/api/entries?before=0", { headers: { authorization: `Bearer ${SECRET}` } }), makeEnv());
  assert.equal(badBefore.status, 400);

  const envList = makeEnv({
    rows: [
      { id: 3, name: "A", answers: '[["Q","A"]]', created_at: "2026-12-23T00:00:00Z" },
      { id: 2, name: "B", answers: "{corrupt", created_at: "2026-12-22T00:00:00Z" },
      { id: 1, name: "C", answers: "[]", created_at: "2026-12-21T00:00:00Z" },
    ],
  });
  const ok = await worker.fetch(req("/api/entries?limit=2&before=10", { headers: { authorization: `bearer ${SECRET}` } }), envList);
  assert.equal(ok.status, 200);
  assertApiHeaders(ok);
  const data = (await ok.json()) as EntriesPage;
  assert.equal(data.nextBefore, 2);
  assert.equal(data.entries.length, 2);
  assert.deepEqual(data.entries[1].answers, [["(unreadable entry)", ""]]);
  assert.deepEqual(envList.queries[0].params, [10, 3]);

  const dbErr = await worker.fetch(req("/api/entries", { headers: { authorization: `Bearer ${SECRET}` } }), makeEnv({ dbThrows: true }));
  assert.equal(dbErr.status, 500);
});

test("DELETE checks Bearer auth, validates entry id, returns 404 when missing, and handles DB errors", async () => {
  assert.equal((await worker.fetch(req("/api/entries/3", { method: "DELETE" }), makeEnv())).status, 401);
  assert.equal((await worker.fetch(req("/api/entries/3", { method: "DELETE", headers: { authorization: "Bearer wrong" } }), makeEnv())).status, 401);
  assert.equal((await worker.fetch(req("/api/entries/3", { method: "DELETE", headers: { authorization: `Bearer ${SECRET}` } }), makeEnv({ owner: "" }))).status, 401);

  for (const bad of ["0", "01", "-1", "abc", "1.5", "9007199254740993"]) {
    const r = await worker.fetch(req(`/api/entries/${bad}`, { method: "DELETE", headers: { authorization: `Bearer ${SECRET}` } }), makeEnv());
    assert.equal(r.status, 400, `expected 400 for id=${bad}`);
    assertApiHeaders(r);
  }

  const missing = await worker.fetch(
    req("/api/entries/99", { method: "DELETE", headers: { authorization: `Bearer ${SECRET}` } }),
    makeEnv({ insertChanges: 0 }),
  );
  assert.equal(missing.status, 404);
  assertApiHeaders(missing);

  const envOk = makeEnv();
  const ok = await worker.fetch(req("/api/entries/42", { method: "DELETE", headers: { authorization: `Bearer ${SECRET}` } }), envOk);
  assert.equal(ok.status, 200);
  assertApiHeaders(ok);
  assert.deepEqual(await ok.json(), { ok: true });
  assert.deepEqual(envOk.queries[0], { sql: "DELETE FROM entries WHERE id = ?", params: [42] });

  const dbErr = await worker.fetch(
    req("/api/entries/42", { method: "DELETE", headers: { authorization: `Bearer ${SECRET}` } }),
    makeEnv({ dbThrows: true }),
  );
  assert.equal(dbErr.status, 500);
  assertApiHeaders(dbErr);
});
