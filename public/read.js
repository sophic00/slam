import { HOURS, startFlock } from "./flock.js";

const $ = (id) => document.getElementById(id);
const door = $("door"), key = /** @type {HTMLInputElement} */ ($("key")), note = $("note"), pages = $("pages"), lock = $("lock");
const nav = pages.querySelector("nav"), panel = pages.querySelector("section");
const KEY = "slambook-key";
const flock = startFlock("slam book", 0);
let hour = 0, activeSecret = "", nextBefore = null, entryButtons = [], more = null;

const el = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
const day = (at) => new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });

async function fetchPage(secret, before = null) {
  const qs = before ? `?before=${encodeURIComponent(before)}` : "";
  return fetch(`/api/entries${qs}`, { headers: { authorization: `Bearer ${secret}` } }).catch(() => null);
}

function fail(r) {
  if (r?.status === 401) sessionStorage.removeItem(KEY);
  door.hidden = false;
  key.focus();
  key.select();
  note.textContent = r?.status === 401 ? "That key doesn't fit." : r?.status === 429 ? "Too many tries. Wait a minute, then try again." : "The book didn't open. Check your connection and try again.";
}

async function open(secret) {
  note.textContent = "";
  if (!secret || !/^[\x21-\xFF]+$/.test(secret)) return fail({ status: 401 });
  const r = await fetchPage(secret);
  if (r?.ok) {
    activeSecret = secret;
    sessionStorage.setItem(KEY, secret);
    const data = await r.json();
    const entries = Array.isArray(data) ? data : data.entries ?? [];
    nextBefore = Array.isArray(data) ? null : data.nextBefore ?? null;
    return list(entries);
  }
  fail(r);
}

function makeLink(entry) {
  const link = el("button", entry.name);
  link.type = "button";
  link.addEventListener("click", () => show(entry, link));
  return link;
}

function syncMore() {
  more?.remove();
  more = null;
  if (nextBefore === null) return;
  more = el("button", "Load older");
  more.type = "button";
  more.addEventListener("click", loadOlder);
  nav.append(more);
}

async function loadOlder() {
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
  const data = await r.json();
  const entries = Array.isArray(data) ? data : data.entries ?? [];
  nextBefore = Array.isArray(data) ? null : data.nextBefore ?? null;
  const added = entries.map(makeLink);
  entryButtons.push(...added);
  more.before(...added);
  syncMore();
}

function list(entries) {
  door.hidden = true;
  pages.hidden = lock.hidden = false;
  entryButtons = entries.map(makeLink);
  nav.replaceChildren(...entryButtons);
  syncMore();
  if (entries.length) show(entries[0], entryButtons[0]);
  else panel.replaceChildren(el("p", "No pages yet. Send your friends the link and they will show up here."));
}

function show(entry, link) {
  for (const other of entryButtons) other.setAttribute("aria-current", other === link);
  const answers = document.createElement("dl");
  for (const [question, answer] of entry.answers) answers.append(el("dt", question), el("dd", answer));
  if (!entry.answers.length) answers.append(el("dd", "Left every question blank."));
  panel.replaceChildren(answers, el("p", `Written on ${day(entry.at)}`));
  panel.scrollTop = 0;
  hour = (hour + 1) % HOURS.length;
  flock.write(entry.name.split(/\s+/)[0].slice(0, 14), hour);
}

door.addEventListener("submit", (e) => { e.preventDefault(); open(key.value.trim()); });
lock.addEventListener("click", () => { sessionStorage.removeItem(KEY); location.reload(); });

const saved = sessionStorage.getItem(KEY);
if (saved) open(saved);
else { door.hidden = false; key.focus(); }
