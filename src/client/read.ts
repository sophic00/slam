import type { EntriesPage, Entry } from "../api.ts";
import { find } from "./dom.ts";
import { HOURS, startFlock } from "./flock.ts";

interface Item { entry: Entry; button: HTMLButtonElement }

const door = find("#door", HTMLFormElement), key = find("#key", HTMLInputElement), note = find("#note", HTMLElement);
const pages = find("#pages", HTMLElement), lock = find("#lock", HTMLButtonElement);
const nav = find("nav", HTMLElement, pages), panel = find("section", HTMLElement, pages);
const KEY = "slambook-key";
const flock = startFlock("slam book", 0);
let hour = 0, activeSecret = "", nextBefore: number | null = null, currentId: number | null = null;
let items: Item[] = [], more: HTMLButtonElement | null = null;
const deleting = new Set<number>();

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = ""): HTMLElementTagNameMap[K] => Object.assign(document.createElement(tag), { textContent: text });
const day = (at: string): string => new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
const auth = (secret: string): Record<string, string> => ({ authorization: `Bearer ${secret}` });

/** Null if there is no connection. */
async function fetchPage(secret: string, before: number | null = null): Promise<Response | null> {
  const qs = before ? `?before=${before}` : "";
  return fetch(`/api/entries${qs}`, { headers: auth(secret) }).catch(() => null);
}

/** Take the entries out of a reply, and remember where the next page starts. */
async function unpack(r: Response): Promise<Entry[]> {
  const data = (await r.json()) as Partial<EntriesPage> | Entry[];
  nextBefore = Array.isArray(data) ? null : data.nextBefore ?? null;
  return Array.isArray(data) ? data : data.entries ?? [];
}

function fail(r: Pick<Response, "status"> | null): void {
  if (r?.status === 401) sessionStorage.removeItem(KEY);
  door.hidden = false;
  key.focus();
  key.select();
  note.textContent = r?.status === 401 ? "That key doesn't fit." : r?.status === 429 ? "Too many tries. Wait a minute, then try again." : "The book didn't open. Check your connection and try again.";
}

async function open(secret: string): Promise<void> {
  note.textContent = "";
  if (!secret || !/^[\x21-\xFF]+$/.test(secret)) return fail({ status: 401 });
  const r = await fetchPage(secret);
  if (r?.ok) {
    activeSecret = secret;
    sessionStorage.setItem(KEY, secret);
    return list(await unpack(r));
  }
  fail(r);
}

function makeButton(text: string, onClick: () => void, cls?: string): HTMLButtonElement {
  const b = el("button", text);
  b.type = "button";
  if (cls) b.className = cls;
  b.addEventListener("click", onClick);
  return b;
}

function makeItem(entry: Entry): Item {
  const button = makeButton(entry.name, () => show(entry, button));
  return { entry, button };
}

function syncMore(): void {
  more?.remove();
  more = null;
  if (nextBefore === null) return;
  more = makeButton("Load older", () => void loadOlder());
  nav.append(more);
}

async function loadOlder(): Promise<void> {
  if (!more || nextBefore === null) return;
  more.disabled = true;
  more.textContent = "Loading";
  const r = await fetchPage(activeSecret, nextBefore);
  if (!r?.ok) {
    more.disabled = false;
    more.textContent = "Load older";
    if (r?.status === 401) {
      pages.hidden = lock.hidden = true;
      fail(r);
    }
    return;
  }
  const added = (await unpack(r)).map(makeItem);
  items.push(...added);
  more.before(...added.map((item) => item.button));
  syncMore();
}

function list(entries: Entry[]): void {
  door.hidden = true;
  pages.hidden = lock.hidden = false;
  deleting.clear();
  items = entries.map(makeItem);
  nav.replaceChildren(...items.map((item) => item.button));
  syncMore();
  if (items.length) show(items[0].entry, items[0].button);
  else showEmpty();
}

function showEmpty(): void {
  currentId = null;
  const text = nextBefore !== null
    ? "No pages loaded. Press Load older to read more."
    : "No pages yet. Send your friends the link and they will show up here.";
  panel.replaceChildren(el("p", text));
  hour = 0;
  flock.write("slam book", 0);
}

function dropEntry(id: number): void {
  const idx = items.findIndex((item) => item.entry.id === id);
  if (idx === -1) return;
  items[idx].button.remove();
  items.splice(idx, 1);
  if (currentId !== id) return;
  if (items.length) {
    const next = items[Math.min(idx, items.length - 1)];
    show(next.entry, next.button);
    next.button.focus();
  } else {
    showEmpty();
    (more ?? panel).focus();
  }
}

async function remove(entry: Entry, yes: HTMLButtonElement, cancel: HTMLButtonElement, status: HTMLElement): Promise<void> {
  if (deleting.has(entry.id)) return;
  deleting.add(entry.id);
  yes.disabled = cancel.disabled = true;
  yes.textContent = "Deleting";
  status.textContent = "";
  const r = await fetch(`/api/entries/${entry.id}`, { method: "DELETE", headers: auth(activeSecret) }).catch(() => null);
  deleting.delete(entry.id);
  if (r?.status === 401) {
    pages.hidden = lock.hidden = true;
    return fail(r);
  }
  if (r?.ok || r?.status === 404) return dropEntry(entry.id);
  if (currentId === entry.id) {
    yes.disabled = cancel.disabled = false;
    yes.textContent = "Yes, delete";
    status.textContent = r?.status === 429
      ? "Too many tries. Wait a minute, then try again."
      : "Couldn't delete. Check your connection and try again.";
    cancel.focus();
  }
}

function buildFooter(entry: Entry): DocumentFragment {
  const frag = document.createDocumentFragment();
  const meta = el("div");
  meta.className = "entry-meta";
  const actions = el("div");
  actions.className = "entry-actions";
  const status = el("p");
  status.className = "entry-note";
  status.setAttribute("role", "status");

  const onEsc = (e: KeyboardEvent): void => {
    if (e.key === "Escape" && !deleting.has(entry.id)) showIdle(true);
  };

  const showIdle = (focus = false): void => {
    actions.removeEventListener("keydown", onEsc);
    const busy = deleting.has(entry.id);
    const del = makeButton(busy ? "Deleting" : "Delete", () => showConfirm(), "delete");
    del.disabled = busy;
    actions.replaceChildren(del);
    if (focus) del.focus();
  };

  const showConfirm = (): void => {
    status.textContent = "";
    actions.addEventListener("keydown", onEsc);
    const yes = makeButton("Yes, delete", () => void remove(entry, yes, cancel, status), "confirm");
    const cancel = makeButton("Cancel", () => showIdle(true));
    actions.replaceChildren(el("span", "Delete this page?"), yes, cancel);
    cancel.focus();
  };

  showIdle();
  meta.append(el("p", `Written on ${day(entry.at)}`), actions);
  frag.append(meta, status);
  return frag;
}

function show(entry: Entry, link: HTMLButtonElement): void {
  currentId = entry.id;
  for (const item of items) item.button.setAttribute("aria-current", String(item.button === link));
  const answers = document.createElement("dl");
  for (const [question, answer] of entry.answers) answers.append(el("dt", question), el("dd", answer));
  if (!entry.answers.length) answers.append(el("dd", "Left every question blank."));
  panel.replaceChildren(answers, buildFooter(entry));
  panel.scrollTop = 0;
  hour = (hour + 1) % HOURS.length;
  flock.write(entry.name.split(/\s+/)[0].slice(0, 14), hour);
}

door.addEventListener("submit", (e) => { e.preventDefault(); void open(key.value.trim()); });
lock.addEventListener("click", () => { sessionStorage.removeItem(KEY); location.reload(); });

const saved = sessionStorage.getItem(KEY);
if (saved) void open(saved);
else { door.hidden = false; key.focus(); }
