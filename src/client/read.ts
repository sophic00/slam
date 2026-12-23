import type { EntriesPage, Entry } from "../api.ts";
import { find } from "./dom.ts";
import { HOURS, startFlock } from "./flock.ts";

const door = find("#door", HTMLFormElement), key = find("#key", HTMLInputElement), note = find("#note", HTMLElement);
const pages = find("#pages", HTMLElement), lock = find("#lock", HTMLButtonElement);
const nav = find("nav", HTMLElement, pages), panel = find("section", HTMLElement, pages);
const KEY = "slambook-key";
const flock = startFlock("slam book", 0);
let hour = 0, activeSecret = "", nextBefore: number | null = null;
let entryButtons: HTMLButtonElement[] = [], more: HTMLButtonElement | null = null;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text: string): HTMLElementTagNameMap[K] => Object.assign(document.createElement(tag), { textContent: text });
const day = (at: string): string => new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });

/** Null if there is no connection. */
async function fetchPage(secret: string, before: number | null = null): Promise<Response | null> {
  const qs = before ? `?before=${before}` : "";
  return fetch(`/api/entries${qs}`, { headers: { authorization: `Bearer ${secret}` } }).catch(() => null);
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

function makeLink(entry: Entry): HTMLButtonElement {
  const link = el("button", entry.name);
  link.type = "button";
  link.addEventListener("click", () => show(entry, link));
  return link;
}

function syncMore(): void {
  more?.remove();
  more = null;
  if (nextBefore === null) return;
  more = el("button", "Load older");
  more.type = "button";
  more.addEventListener("click", () => void loadOlder());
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
  const added = (await unpack(r)).map(makeLink);
  entryButtons.push(...added);
  more.before(...added);
  syncMore();
}

function list(entries: Entry[]): void {
  door.hidden = true;
  pages.hidden = lock.hidden = false;
  entryButtons = entries.map(makeLink);
  nav.replaceChildren(...entryButtons);
  syncMore();
  if (entries.length) show(entries[0], entryButtons[0]);
  else panel.replaceChildren(el("p", "No pages yet. Send your friends the link and they will show up here."));
}

function show(entry: Entry, link: HTMLButtonElement): void {
  for (const other of entryButtons) other.setAttribute("aria-current", String(other === link));
  const answers = document.createElement("dl");
  for (const [question, answer] of entry.answers) answers.append(el("dt", question), el("dd", answer));
  if (!entry.answers.length) answers.append(el("dd", "Left every question blank."));
  panel.replaceChildren(answers, el("p", `Written on ${day(entry.at)}`));
  panel.scrollTop = 0;
  hour = (hour + 1) % HOURS.length;
  flock.write(entry.name.split(/\s+/)[0].slice(0, 14), hour);
}

door.addEventListener("submit", (e) => { e.preventDefault(); void open(key.value.trim()); });
lock.addEventListener("click", () => { sessionStorage.removeItem(KEY); location.reload(); });

const saved = sessionStorage.getItem(KEY);
if (saved) void open(saved);
else { door.hidden = false; key.focus(); }
