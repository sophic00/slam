/*
 * The scene, from departures.html in the ascii-web repo: birds that write words, a train, and the hour
 * of the day changing behind it. startFlock() returns { write(text, hour), idle }.
 *
 * `idle` lists the words the birds take turns with while nobody asks for one.
 */
import { find } from "./dom.ts";
import { INDEX, type GlyphGrid } from "./scene/glyphs.ts";
import { Lit, paintLand, pen, skinTone } from "./scene/lit.ts";
import { clamp, hash2, hex, mix, noise2, smooth, type Rgb } from "./scene/math.ts";
import { runScene, type Scene } from "./scene/run.ts";

type Tone = "ink" | "far" | "mid" | "land" | "rail";
const TONES: readonly Tone[] = ["ink", "far", "mid", "land", "rail"];
/** The sun or moon: `x` and `y` are parts of the sky, `r` is a part of the screen's height. */
interface Orb { tone: Rgb; x: number; y: number; r: number }
interface Hour extends Record<Tone, Rgb> { sky: string; day: number; star: number; orb: Orb | null }
/** The colours of every column, and how far each is into the next hour. */
type Tints = Record<Tone, Rgb[]> & { day: Float32Array; k: Float32Array };
type Point = [x: number, y: number];

export interface Flock {
  /** The words the birds take turns with while nobody asks for one. */
  idle: string[];
  /** Ask for a new word, and for an hour if it should change. */
  write(text: string, to?: number): void;
}

const canvas = find("#scene", HTMLCanvasElement);
const main = find("main", HTMLElement);
export const HOURS: readonly Hour[] = [
  { sky: "#b9d3cf 0%, #dfe8d3 38%, #f8e3b0 66%, #f5b98f 80%", ink: hex("#162c28"), far: hex("#a3b48f"), mid: hex("#6d9077"), land: hex("#17322c"), rail: hex("#c9a45a"), day: 1, star: 0, orb: null },
  { sky: "#86bfdd 0%, #bfe0e6 38%, #eaf1da 66%, #f3e9c0 80%", ink: hex("#132d38"), far: hex("#8db7a0"), mid: hex("#5a9070"), land: hex("#173528"), rail: hex("#d6b56c"), day: 1.08, star: 0, orb: null },
  { sky: "#93b7bd 0%, #d5d5ae 36%, #f8d482 60%, #f6ac62 78%", ink: hex("#2b2517"), far: hex("#b9a468"), mid: hex("#7f8450"), land: hex("#1f2f22"), rail: hex("#e0ab55"), day: .95, star: 0, orb: null },
  { sky: "#5f6197 0%, #c2839a 36%, #f79f72 58%, #ffc772 74%", ink: hex("#201a33"), far: hex("#94698a"), mid: hex("#64496b"), land: hex("#241d33"), rail: hex("#e0935a"), day: .82, star: .1, orb: { tone: hex("#ffe49a"), x: .515, y: -.085, r: .062 } },
  { sky: "#1c2350 0%, #44467c 36%, #8a6590 60%, #c98f8c 78%", ink: hex("#f0e8f4"), far: hex("#5a4f80"), mid: hex("#3a3764"), land: hex("#161a32"), rail: hex("#a98d98"), day: .66, star: .5, orb: null },
  { sky: "#0b1533 0%, #1b2d55 36%, #3a567f 60%, #7089a3 78%", ink: hex("#e4edf7"), far: hex("#3a5075"), mid: hex("#253753"), land: hex("#0c1626"), rail: hex("#8a93a8"), day: .55, star: 1, orb: { tone: hex("#f4f3e4"), x: .84, y: -.8, r: .036 } },
];
const CROSSING = 3.6; // Seconds for a train to reach the other side.
let SOFT = 460; // How wide the change of light is, in pixels.
const front = { x: 0, on: false };
let hour = 0, now = HOURS[0], next = HOURS[0];
let tints: Tints | undefined;
// The birds: how many, where they are, how fast they go, where they belong, and how long since they took off.
let N = 0;
let px = new Float32Array(0), py = px, vx = px, vy = px, tx = px, ty = px, since = px;
// The next word: the birds from left to right, and a place for each.
let order: number[] = [], nextX: number[] = [], nextY: number[] = [], cursor = 0;
/** The page: its size, the height of the sky, the size of the train, and how much the country shrinks to leave a low sky room for words. */
let D = { w: 0, h: 0, sky: 0, size: 0, cars: 0, low: 1 };
/** How far settled birds may drift: 1 for big letters, and less for small ones, or they would blur into each other. */
let calm = 1;
/** Where the few birds that never settle fly: around this height, this far up and down, and this loosely. */
let strays: { y: number; reach: number; spread: number } | null = null;
let scene: Scene | undefined;
const train = { x: -1, on: false, wait: 7 }, wind = { x: 0, on: false };
let written = "", asked: string | null = null, turn = 0;
const flock: Flock = { idle: [], write };

/** Letters smaller than this, in pixels, are hard to make out of birds. */
const SMALL = 110;
/** Letters from this size up stay readable however much the birds drift. */
const LARGE = 170;
/** Where the heading at the top of the page ends, in pixels. */
const HEADING = 56;

/** How to write some words: the lines, the size of the letters, and the height at which the middle goes. */
interface Layout { lines: string[]; size: number; middle: number }

/**
 * One line across the sky, if it is high enough and that leaves the letters big. On a phone it doesn't, so there the
 * words go under each other, broken wherever the letters come out biggest, between the heading and the hills.
 */
function fold(k: CanvasRenderingContext2D, text: string): Layout {
  const { w, h, sky, low } = D;
  k.font = '700 100px "Familjen Grotesk"';
  const fit = (lines: string[], width: number, height: number) => Math.min((width / Math.max(...lines.map((line) => k.measureText(line).width))) * 100, height / lines.length);
  const one: Layout = { lines: [text], size: fit([text], w * .86, sky * .62), middle: sky * .47 };
  if (low === 1 && one.size >= SMALL) return one;

  const country = Math.max(84, 12 + h * .14) * low; // The tallest tree, or the highest hill.
  const room = Math.max(sky - country - HEADING, sky * .35), middle = sky - country - room / 2;
  const words = text.trim().split(/\s+/), gaps = Math.min(words.length - 1, 10);
  let best: Layout = { lines: [text], size: 0, middle };
  // Each number is one way to break the gaps between the words: bit 0 is the first gap, and so on.
  for (let breaks = 0; breaks < 1 << gaps; breaks++) {
    const lines = [words[0]];
    words.slice(1).forEach((word, i) => { if ((breaks >> i) & 1) lines.push(word); else lines[lines.length - 1] += ` ${word}`; });
    const size = fit(lines, w * .92, room);
    if (size > best.size) best = { lines, size, middle };
  }
  return best;
}

/** Points inside a word, sorted left to right, one per bird. */
function spots(text: string): Point[] {
  const c = document.createElement("canvas"), k = c.getContext("2d", { willReadFrequently: true });
  if (!k || D.sky < 1) return []; // A keyboard can cover the whole sky.
  const { w, sky } = D, { lines, size, middle } = fold(k, text);
  calm = clamp((size - 40) / (LARGE - 40), .15, 1);
  // The strays need a lane of their own above small letters. If there is none, they join the word.
  const lane = middle - lines.length * size / 2 - HEADING;
  strays = calm === 1 ? { y: sky * .46, reach: sky * .33, spread: 2.2 }
    : lane > 40 ? { y: HEADING + lane / 2, reach: lane * .3, spread: Math.min(2.2, lane * .2 / 11) } : null;

  const grain = calm === 1 ? 3 : 1, cw = Math.ceil(w / grain), ch = Math.ceil(sky / grain); // Pixels per point.
  c.width = cw; c.height = ch;
  k.scale(1 / grain, 1 / grain);
  k.font = `700 ${size}px "Familjen Grotesk"`;
  k.textAlign = "center"; k.textBaseline = "middle";
  lines.forEach((line, i) => {
    const y = middle + (i - (lines.length - 1) / 2) * size;
    k.fillText(line, w / 2, y);
    if (calm === 1) return;
    // A bird is wider than a point. Shave that off small letters, or the gaps in and between them would close.
    k.globalCompositeOperation = "destination-out";
    k.lineWidth = 4 * (1 - calm); k.lineJoin = "round";
    k.strokeText(line, w / 2, y);
    k.globalCompositeOperation = "source-over";
  });
  const d = k.getImageData(0, 0, cw, ch).data, all: Point[] = [];
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) if (d[(y * cw + x) * 4 + 3] > 120) all.push([x * grain + Math.random() * grain, y * grain + Math.random() * grain]);
  if (!all.length) return text === "hello" ? [] : spots("hello"); // A name made of characters that leave no mark.
  const out: Point[] = [];
  for (let i = 0; i < N; i++) out.push(all[(Math.random() * all.length) | 0]);
  return out.sort((a, b) => a[0] - b[0]);
}

function write(text: string, to = hour): void {
  asked = text; hour = to;
  scene?.refresh(9);
}

function begin(s: Scene, text: string): void {
  // Birds and places are both sorted from left to right, so each bird moves to a nearby letter.
  written = text; asked = null;
  const to = spots(written);
  if (!to.length) return;
  order = [...tx.keys()].sort((a, b) => tx[a] - tx[b]);
  nextX = to.map((p) => p[0]); nextY = to.map((p) => p[1]);
  cursor = 0;
  wind.on = true; wind.x = -20;
  // If a train is still passing, the birds don't wait for another one.
  if (!train.on) { train.on = true; train.x = -20; s.cut(train); }
}

/** Set off towards the hour that was asked for, unless it is already here or on its way. */
function changeLight(s: Scene): void {
  if (front.on || now === HOURS[hour]) return;
  next = HOURS[hour]; front.on = true; front.x = -20;
  s.cut(front);
}

function layout(s: Scene): void {
  const { width: w, height: h } = s.grid, band = main.getBoundingClientRect().height;
  const size = clamp(w / 22, 34, 62);
  const sky = h - band;
  D = { w, h, sky, size, cars: Math.max(3, Math.round(w * 1.1 / (size * 3.5))), low: clamp(sky / 340, .4, 1) };
  SOFT = Math.min(460, w * .6);
  if (!N) return;
  const to = spots(written);
  if (to.length) [...tx.keys()].sort((a, b) => tx[a] - tx[b]).forEach((b, i) => { tx[b] = to[i][0]; ty[b] = to[i][1]; });
  train.on = wind.on = false; train.x = -20;
}

function step(s: Scene, dt: number): void {
  const { time, pointer } = s, { w, sky } = D, speed = w / CROSSING;
  if (asked) begin(s, asked);
  changeLight(s);
  if (front.on) {
    front.x += speed * dt;
    if (front.x > w + SOFT + 20) { front.on = false; now = next; } // The new hour is here.
    const dark = (at: number) => (front.on && front.x > at ? next : now).star > 0;
    document.body.classList.toggle("dark-left", dark(SOFT * .6 + 60));
    document.body.classList.toggle("dark-right", dark(w * .92));
  }
  if (wind.on) {
    wind.x += speed * dt;
    // Everything the engine passes takes off and heads for the next word.
    while (cursor < N && tx[order[cursor]] < wind.x) {
      const b = order[cursor];
      tx[b] = nextX[cursor]; ty[b] = nextY[cursor]; since[b] = 0;
      vx[b] += 130 + Math.random() * 170; vy[b] -= 90 + Math.random() * 330;
      cursor++;
    }
    if (cursor === N) wind.on = false;
  }
  if (train.on) {
    train.x += speed * dt;
    if (train.x > w + D.size * 3.5 * D.cars) { train.on = false; train.x = -20; train.wait = 7; }
  } else if (flock.idle.length && (train.wait -= dt) < 0) asked = flock.idle[++turn % flock.idle.length];

  for (let i = 0; i < N; i++) {
    const t = (since[i] += dt), home = smooth(.45, 2.6, t), loose = 1 - home;
    const n = noise2(px[i] * .006 + time * .3, py[i] * .006 + 9) * 12.6 + time * .4;
    // Loose birds ride the wind. Settled birds hover and jostle.
    const push = 420 * loose + 34 * calm, fx = Math.cos(n + i * loose * .002), fy = Math.sin(n);
    let gx = tx[i], gy = ty[i];
    if (strays && i % 13 === 0) { // A few never settle: they weave in and out of big letters, or over small ones, as a ribbon.
      const a = time * .55 + (i / N) * 1.5, wide = ((i * 37) % 23) - 11;
      gx = w * .5 + Math.cos(a) * w * .43 + wide * 1.6; gy = strays.y + Math.sin(a * 2.3) * strays.reach + wide * strays.spread;
    } else { // The rest ride a breeze that runs along the letters.
      const wave = Math.sin(gx * .011 - time * 1.7);
      gy += (wave * 9 + Math.sin(time * 1.9 + i * 2.4) * 3.5) * calm; gx += (wave * 4 + Math.cos(time * 1.6 + i * 1.3) * 3.5) * calm;
    }
    let ax = (gx - px[i]) * 15 * home + fx * push - vx[i] * (.9 + 5.4 * home);
    let ay = (gy - py[i]) * 15 * home + fy * push - vy[i] * (.9 + 5.4 * home);
    if (home > .9) { ax += Math.sin(time * 5 + i) * 40 * calm; ay += Math.cos(time * 4.3 + i * 1.7) * 40 * calm; }
    if (py[i] > sky - 40) ay -= (py[i] - sky + 40) * 20;
    if (py[i] < 14) ay += (14 - py[i]) * 20;
    if (pointer.active) {
      const dx = px[i] - pointer.x, dy = py[i] - pointer.y, d2 = dx * dx + dy * dy;
      if (d2 < 14400) { const d = Math.sqrt(d2) || 1, k = (1 - d / 120) * 5200; ax += (dx / d) * k; ay += (dy / d) * k; }
    }
    vx[i] += ax * dt; vy[i] += ay * dt;
    px[i] += vx[i] * dt; py[i] += vy[i] * dt;
  }
}

function draw(s: Scene): void {
  const { grid: g, time } = s;
  g.sky = { stops: [now.sky, next.sky], mix: [front.on ? 1 : 0, 0], front: front.x, soft: SOFT };
  // Every column has its own light, because the next hour arrives from the left.
  if (tints?.ink.length !== g.cols) {
    const row = () => Array.from({ length: g.cols }, (): Rgb => [0, 0, 0]);
    tints = { ink: row(), far: row(), mid: row(), land: row(), rail: row(), day: new Float32Array(g.cols), k: new Float32Array(g.cols) };
  }
  const t = tints;
  for (let x = 0; x < g.cols; x++) {
    const k = (t.k[x] = front.on ? clamp((front.x - (x + .5) * g.cw) / SOFT) : 0);
    for (const n of TONES) for (let c = 0; c < 3; c++) t[n][x][c] = mix(now[n][c], next[n][c], k);
    t.day[x] = mix(now.day, next.day, k);
  }
  g.clear();
  for (let i = 0; i < N; i++) {
    const X = px[i] / g.sx | 0, Y = py[i] / g.sy | 0, flap = Math.sin(time * 16 + i) > 0, INK = t.ink[clamp(X >> 1, 0, g.cols - 1)];
    g.put(X, Y, ...INK, .95);
    const f = vx[i] * vx[i] + vy[i] * vy[i] > 3600;
    if (f) { g.put(X - 1, Y - (flap ? 1 : 0), ...INK, .6); g.put(X + 1, Y - (flap ? 1 : 0), ...INK, .6); }
    else g.put(X + (i & 1 ? 1 : -1), Y, ...INK, .7);
  }
  g.resolve(0);
  heavens(g, time, t);
  land(g, time, t);
}

/** Stars, and the sun or moon. Birds always pass in front. */
function heavens(g: GlyphGrid, time: number, tints: Tints): void {
  const { cols, cw, ch, glyph, bg } = g, { w, h, sky } = D;
  if (now.star || (front.on && next.star)) for (let y = 0; y < (sky / ch) * .8; y++) for (let x = 0; x < cols; x++) {
    const q = hash2(x, y * 7), a = mix(now.star, front.on ? next.star : now.star, tints.k[x]);
    if (q > 1 - .011 * a && !glyph[y * cols + x]) g.cell(x, y, q > .997 ? "*" : ".", 240, 244, 255, a * (1 - y / ((sky / ch) * .8)) * (.4 + .6 * Math.abs(Math.sin(time * .6 + q * 900))));
  }
  for (const [{ orb, star }, side] of [[now, 0], [next, 1]] as const) {
    if (!orb || (side && !front.on)) continue;
    const r = h * orb.r, X = w * orb.x, Y = sky + sky * orb.y;
    for (let y = Math.max(0, ((Y - r) / ch - 1) | 0); y <= (Y + r) / ch + 1; y++) for (let x = Math.max(0, ((X - r) / cw - 1) | 0); x <= Math.min(cols - 1, (X + r) / cw + 1); x++) {
      const i = y * cols + x, e = clamp((r - Math.hypot((x + .5) * cw - X, (y + .5) * ch - Y)) / 7 + .5) * (side ? tints.k[x] : 1 - tints.k[x]);
      if (e < .02) continue;
      bg[i * 4] = orb.tone[0]; bg[i * 4 + 1] = orb.tone[1]; bg[i * 4 + 2] = orb.tone[2]; bg[i * 4 + 3] = 255 * e;
      if (!glyph[i]) g.cell(x, y, "@O0"[(x * 7 + y * 3) % 3], orb.tone[0] * .86, orb.tone[1] * .84, orb.tone[2] * .8, e);
      else if (star > .5) { g.fg[i * 4] = 40; g.fg[i * 4 + 1] = 52; g.fg[i * 4 + 2] = 84; } // Birds crossing the moon.
    }
  }
}

/* ---------- the country under the birds ---------- */
const LEAF: readonly [Rgb, Rgb, Rgb] = [hex("#0f2822"), hex("#2f5a47"), hex("#8fae76")];
let tops: Float32Array[] | undefined, lit: Lit | undefined;
function land(g: GlyphGrid, time: number, tints: Tints): void {
  const { w, h, sky, size, low } = D, { W, cols, rows, cw, ch, sx, sy } = g;
  if (tops?.[0].length !== W) tops = [0, 1, 2].map(() => new Float32Array(W));
  for (let i = 0; i < W; i++) { const x = (i + .5) * sx; tops[0][i] = sky; tops[1][i] = sky - 4 - h * .075 * low * noise2(x * .007 + 11, 11); tops[2][i] = sky - 12 - h * low * (.04 + .1 * (1 - Math.abs(noise2(x * .004 + 3, 3) * 2 - 1))); }
  paintLand(g, null, null, [
    { top: tops[0], tones: tints.land, mark(x, y) { const q = hash2(x, y); pen.set(tints.land[x], 24); return q > .9 ? "\"" : q > .8 ? "," : q > .72 ? "." : " "; } },
    { top: tops[1], tones: tints.mid, mark(x, y) { const q = hash2(x, y); pen.set(tints.mid[x], 24); return q > .62 ? "n" : q > .36 ? "\"" : q > .2 ? "," : " "; } },
    { top: tops[2], tones: tints.far, mark(x, y, _px, _py, d) { const q = hash2(x, y); pen.set(tints.far[x], d < h * .03 ? 34 : 18); return q > .7 ? "^" : q > .45 ? "/" : q > .25 ? "\\" : " "; } },
  ]);
  // Trees along the line. They lean when the train goes by.
  lit ||= new Lit(g);
  lit.begin(); lit.light = [-.2, -.34];
  for (let i = 0; i < w / 96; i++) {
    const x = i * 96 + hash2(i, 5) * 64, t = (34 + hash2(i, 9) * 44) * low, gust = train.on ? Math.exp(-(((x - train.x + 80) / 130) ** 2)) : 0, sway = Math.sin(time * 1.1 + i * 2) * 1.6 + gust * 9;
    lit.limb(x, sky, x + sway * .5, sky - t * .6, 2.6, 2, 0, 1);
    for (const [a, b, r] of [[-.2, .62, .2], [.18, .66, .21], [0, .88, .2], [-.05, .7, .22]]) lit.ball(x + a * t + sway * b, sky - b * t, r * t, 1, 0);
  }
  lit.paint((id, u, v, light, out, x) => {
    const c = clamp((x / cw) | 0, 0, cols - 1), k = clamp((1.05 - tints.day[c]) * 1.35), m = tints.mid[c];
    skinTone(LEAF, id ? .1 : noise2(u * 3 + 5, v * 3) > .5 ? .62 : .36, light, out);
    for (let i = 0; i < 3; i++) out[i] = mix(out[i], m[i] * .72, k); // Trees take the colour of the hour.
    return light;
  });
  lit.over(tints.land[cols >> 1], .7);
  // Each sample of the train is a part of a carriage; a cell shows their average, so it glides.
  const deck = sky - 3, car = size * 3.5, high = size, y0 = Math.floor((deck - high) / ch), y1 = Math.ceil(deck / ch), BODY = hex("#1b2f33"), ROOF = hex("#0d1c1d"), BAND = hex("#e0623a"), GLASS = hex("#ffe39a");
  const partAt = (x: number, y: number) => {
    const back = train.x - x, i = Math.floor(back / car), a = back - i * car, up = (deck - y) / high;
    if (back < 0 || i >= D.cars || up < 0 || up > 1) return 0;
    if (i === 0 && a < size * .9 && up > .34 + .66 * Math.sqrt(a / (size * .9))) return 0;
    if (a < 4 && i > 0) return up > .12 && up < .7 ? 1 : 0;
    if (up < .1) return a % (car * .5) < car * .16 && a % (car * .5) > 10 ? 1 : 0;
    if (up > .9) return 1;
    if (up > .24 && up < .34) return 3;
    const p = (a - 12) % 30;
    return up > .5 && up < .8 && a > 12 && a < car - 12 && p < 22 && !(i === 0 && a < size * .7) ? 4 : 2;
  };
  const tone = [ROOF, BODY, BAND, GLASS];
  if (train.on) for (let y = Math.max(0, y0); y < y1; y++) for (let x = Math.max(0, Math.floor((train.x - car * D.cars) / cw)); x < Math.min(cols, train.x / cw + 1); x++) {
    let r = 0, gg = 0, b = 0, n = 0, main = 0;
    for (let k = 0; k < 6; k++) { const id = partAt((x * 2 + (k & 1) + .5) * sx, (y * 3 + (k >> 1) + .5) * sy); if (!id) continue; const c = tone[id - 1]; n++; r += c[0]; gg += c[1]; b += c[2]; if (k < 4 || !main) main = id; }
    if (!n) continue;
    const i = y * cols + x, o = i * 4, a = n / 6, B = g.bg[o + 3] / 255, all = a + B * (1 - a), k = a / all;
    r /= n; gg /= n; b /= n;
    g.bg[o] = mix(g.bg[o], r, k); g.bg[o + 1] = mix(g.bg[o + 1], gg, k); g.bg[o + 2] = mix(g.bg[o + 2], b, k); g.bg[o + 3] = 255 * all;
    if (a < .5) continue;
    const up = main === 4 ? -44 : 34;
    g.glyph[i] = INDEX[main === 4 ? "#" : main === 3 ? "=" : main === 1 ? "-" : (x + y) % 3 ? "=" : ":"];
    g.fg[o] = r + up; g.fg[o + 1] = gg + up; g.fg[o + 2] = b + up; g.fg[o + 3] = 255;
  }
  // The line itself, and lamplight sliding over the grass.
  const r0 = Math.floor(sky / ch);
  for (let x = 0; x < cols; x++) {
    g.cell(x, r0, "=", ...tints.rail[x]);
    if (train.on) for (let y = r0 + 1; y < Math.min(rows, r0 + 4); y++) { const px = (x + .5) * cw, back = train.x - px, o = (y * cols + x) * 4, k = back > -160 && back < car * D.cars ? (back < 0 ? 1 + back / 160 : 1) * (.2 - .05 * (y - r0)) * (1.9 - tints.day[x]) * (.7 + .3 * Math.sin(back * .2)) : 0; for (let c = 0; c < 3; c++) g.bg[o + c] = mix(g.bg[o + c], GLASS[c], clamp(k)); }
  }
}

/** Start with `text` already in the sky, at the given hour. */
export function startFlock(text: string, at = 0): Flock {
  written = text; hour = at;
  now = next = HOURS[hour];
  for (const side of ["dark-left", "dark-right"]) document.body.classList.toggle(side, now.star > 0);
  void runScene({
    canvas, step, draw, settle: 6,
    alwaysMove: true, // Even if the device is set to "reduce motion". The Pause button still works.
    grid: { family: '"Overpass Mono"', weight: 700, size: 11, cell: [6, 10], narrow: .62, low: 500, fade: 30, hold: 0 },
    fonts: ['700 100px "Familjen Grotesk"'],
    track: () => [px, py, [train, ["x"]], [front, ["x"]]],
    setup(s) {
      scene = s;
      const n = Math.round(clamp(innerWidth * innerHeight / 270, 2600, 5200));
      layout(s);
      N = n;
      [px, py, vx, vy, tx, ty, since] = Array.from({ length: 7 }, () => new Float32Array(N));
      const start = spots(written);
      if (start.length) start.forEach((p, i) => { tx[i] = p[0]; ty[i] = p[1]; px[i] = D.w * Math.random(); py[i] = D.sky * Math.random() * .8; });
    },
    resize: layout,
    click: () => { if (!train.on) asked = written; },
  });
  return flock;
}

/*
 * When a phone's keyboard opens, it covers the bottom of the page, where the
 * question is. Keep the whole page in the part that is still visible.
 */
const view = window.visualViewport;
const fit = (): void => {
  if (!view) return;
  if (view.scale > 1.01) return; // Zoomed in by hand.
  const covered = document.documentElement.clientHeight - view.height > 80, { style } = document.documentElement;
  document.body.classList.toggle("typing", covered);
  if (covered) { style.setProperty("--top", view.offsetTop + "px"); style.setProperty("--tall", view.height + "px"); }
  else { style.removeProperty("--top"); style.removeProperty("--tall"); }
};
view?.addEventListener("resize", fit);
view?.addEventListener("scroll", fit);
