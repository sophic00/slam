import { QUESTIONS } from "../questions.ts";
import { find } from "./dom.ts";
import { HOURS, startFlock } from "./flock.ts";

interface Draft { step: number; said: Record<string, string> }

const form = find("#book", HTMLFormElement), done = find("#done", HTMLElement);
const label = find("label", HTMLLabelElement, form), answer = find("#answer", HTMLTextAreaElement);
const go = find(".go", HTMLButtonElement, form), back = find("#back", HTMLButtonElement);
const count = find("#count", HTMLElement), note = find("#note", HTMLElement);
const last = QUESTIONS.length - 1;

// Kept until it is sent, so nothing is lost if the phone reloads the page.
const DRAFT = "slambook-draft";
function loadDraft(): Draft {
  try {
    const saved = JSON.parse(sessionStorage.getItem(DRAFT) ?? "null") as Partial<Draft> | null;
    if (saved && typeof saved.step === "number" && Number.isInteger(saved.step) && saved.step >= 0 && saved.said && typeof saved.said === "object" && !Array.isArray(saved.said)) {
      return { step: Math.min(saved.step, last), said: saved.said };
    }
  } catch { /* ignore malformed draft */ }
  return { step: 0, said: {} };
}
const draft = loadDraft();
const keep = () => sessionStorage.setItem(DRAFT, JSON.stringify(draft));

const firstName = () => draft.said.name.split(/\s+/)[0].slice(0, 14);
/** The birds repeat the last answer if it is short. Otherwise the question has its own word. */
function wordFor(step: number): string {
  if (step === 1) return firstName();
  const before = step && draft.said[QUESTIONS[step - 1].id];
  return before && before.length <= 14 ? before : QUESTIONS[step].birds;
}
/** The book starts in the morning and ends at night. */
const hourFor = (step: number): number => Math.round((step / last) * (HOURS.length - 1));

const flock = startFlock(wordFor(draft.step), hourFor(draft.step));

function show(): void {
  const { step, said } = draft, q = QUESTIONS[step];
  label.textContent = q.ask;
  answer.value = said[q.id] ?? "";
  answer.maxLength = q.max;
  answer.autocomplete = q.id === "name" ? "given-name" : "off";
  answer.enterKeyHint = step === last ? "send" : "next";
  back.hidden = step === 0;
  count.textContent = `${step + 1} of ${QUESTIONS.length}`;
  note.textContent = step === 0 ? "Skip any question after this one. Only I can read your answers." : "";
  flock.idle = step === 0 ? ["Vaibhav", "slam book", "hello"] : [];
  typed();
}

/** Fit the box and the button to what is in it. */
function typed(): void {
  answer.style.height = "auto";
  answer.style.height = answer.scrollHeight + "px";
  const empty = !answer.value.trim();
  go.textContent = draft.step === last ? "Send" : draft.step && empty ? "Skip" : "Next";
}

function move(by: number): void {
  draft.said[QUESTIONS[draft.step].id] = answer.value.trim();
  draft.step += by;
  keep();
  show();
  flock.write(wordFor(draft.step), hourFor(draft.step));
  answer.focus();
}

async function send(): Promise<void> {
  draft.said[QUESTIONS[last].id] = answer.value.trim();
  keep();
  go.disabled = back.disabled = answer.readOnly = true;
  go.textContent = "Sending";
  note.textContent = "";
  const status = await fetch("/api/entries", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(draft.said) }).then((r) => r.status, () => 0);
  go.disabled = back.disabled = answer.readOnly = false;
  typed();
  if (status !== 201) {
    note.textContent = status === 429 ? "Too many at once. Wait a minute, then press Send again." : status === 503 ? "This book is full right now." : "That didn't send. Your answers are still here, so press Send again.";
    return;
  }
  sessionStorage.removeItem(DRAFT);
  form.hidden = true;
  done.hidden = false;
  const thanks = find("h2", HTMLHeadingElement, done);
  thanks.textContent = `Thank you, ${draft.said.name}.`;
  thanks.focus();
  flock.idle = [firstName(), "thank you"];
  flock.write("thank you");
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  if (go.disabled) return;
  if (draft.step === 0 && !answer.value.trim()) {
    note.textContent = "Write your name first, so I know whose page this is.";
    answer.focus();
    return;
  }
  if (draft.step === last) void send();
  else move(1);
});
back.addEventListener("click", () => move(-1));
answer.addEventListener("input", () => { typed(); draft.said[QUESTIONS[draft.step].id] = answer.value; keep(); });
answer.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
  e.preventDefault();
  if (!e.repeat) form.requestSubmit();
});
// Pressing a button must not take the focus, or a phone would close its keyboard after every answer.
form.addEventListener("mousedown", (e) => { if (e.target instanceof Element && e.target.closest("button")) e.preventDefault(); });

show();
void document.fonts.ready.then(typed);
if (matchMedia("(pointer: fine)").matches) answer.focus();
