import { HOURS, startFlock } from "./flock.js";

const $ = (id) => document.getElementById(id);
const door = $("door"), key = $("key"), note = $("note"), pages = $("pages"), lock = $("lock");
const nav = pages.querySelector("nav"), panel = pages.querySelector("section");
const KEY = "slambook-key";
const flock = startFlock("slam book", 0);
let hour = 0;

const el = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
const day = (at) => new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });

async function open(secret) {
  note.textContent = "";
  const r = await fetch("/api/entries", { headers: { authorization: `Bearer ${secret}` } }).catch(() => null);
  if (r?.ok) {
    localStorage.setItem(KEY, secret);
    return list(await r.json());
  }
  if (r?.status === 401) localStorage.removeItem(KEY);
  door.hidden = false;
  key.focus();
  key.select();
  note.textContent = r?.status === 401 ? "That key doesn't fit." : r?.status === 429 ? "Too many tries. Wait a minute, then try again." : "The book didn't open. Check your connection and try again.";
}

function list(entries) {
  door.hidden = true;
  pages.hidden = lock.hidden = false;
  const links = entries.map((entry) => {
    const link = el("button", entry.name);
    link.type = "button";
    link.addEventListener("click", () => show(entry, link));
    return link;
  });
  nav.replaceChildren(...links);
  if (entries.length) show(entries[0], links[0]);
  else panel.replaceChildren(el("p", "No pages yet. Send your friends the link and they will show up here."));
}

function show(entry, link) {
  for (const other of nav.children) other.setAttribute("aria-current", other === link);
  const answers = document.createElement("dl");
  for (const [question, answer] of entry.answers) answers.append(el("dt", question), el("dd", answer));
  if (!entry.answers.length) answers.append(el("dd", "Left every question blank."));
  panel.replaceChildren(answers, el("p", `Written on ${day(entry.at)}`));
  panel.scrollTop = 0;
  hour = (hour + 1) % HOURS.length;
  flock.write(entry.name.split(/\s+/)[0].slice(0, 14), hour);
}

door.addEventListener("submit", (e) => { e.preventDefault(); open(key.value.trim()); });
lock.addEventListener("click", () => { localStorage.removeItem(KEY); location.reload(); });

const saved = localStorage.getItem(KEY);
if (saved) open(saved);
else { door.hidden = false; key.focus(); }
