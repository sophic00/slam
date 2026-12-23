/*
 * runScene: the parts every prototype needs around its drawing code.
 * Fixed time step, resize, pointer, pausing, and a still frame for people
 * who ask their system for less motion (unless `alwaysMove` is on).
 *
 * Movement is worked out 60 times a second and blended in between, so it is
 * even on any screen. `track` lists what to blend: arrays, or [object, keys].
 * List each object once, with all its keys: values are remembered per object.
 * When something jumps to a new place, call `scene.cut(object)` in that step,
 * or it is drawn halfway there for a moment.
 *
 * `fonts` lists the other fonts that `setup` or `resize` draws with.
 */
import { GlyphGrid, type Box, type GridOptions } from "./glyphs.ts";
import { mix } from "./math.ts";

const STEP = 1 / 60;

export interface Pointer { x: number; y: number; active: boolean; speed: number; moved: number }

/** How well the drawing keeps up with the screen. */
interface Pace { every: number; beat: number; work: number; gap: number; seen: number; last: number; strain: number }

export interface Scene {
  readonly grid: GlyphGrid;
  readonly pointer: Pointer;
  readonly pace: Pace;
  time: number;
  paused: boolean;
  /** How far this frame is between two steps, 0 to 1. */
  alpha: number;
  /** True for people who ask for less motion. */
  readonly still: boolean;
  /** Don't blend these from where they were: they jumped. */
  cut(...objects: object[]): void;
  /** Show the result of a change when nothing is animating. */
  refresh(seconds?: number): void;
  /** Work out this many seconds at once, and show the last moment. */
  advance(seconds: number): void;
}

/** Something to blend between steps: an array, or an object and the names of its numbers. */
export type Tracked = Float32Array | readonly [object: object, keys: readonly string[]];

export interface SceneOptions {
  canvas: HTMLCanvasElement;
  grid: Partial<GridOptions> & Pick<GridOptions, "family">;
  step(scene: Scene, dt: number): void;
  draw(scene: Scene): void;
  setup?(scene: Scene): void;
  resize?(scene: Scene): void;
  click?(scene: Scene, x: number, y: number): void;
  track?(scene: Scene): Tracked[];
  /** Seconds to work out before the first picture. */
  settle?: number;
  fonts?: string[];
  /** Move even if the system asks for less motion. */
  alwaysMove?: boolean;
}

/** Returns nothing if this browser can't draw the scene. The page works without it. */
export async function runScene({ canvas, grid: opts, settle = 4, fonts = [], alwaysMove = false, setup, resize, step, draw, click, track }: SceneOptions): Promise<Scene | undefined> {
  await Promise.all([`${opts.weight || 500} 16px ${opts.family}`, ...fonts].map((f) => document.fonts.load(f).catch(() => {})));
  let grid: GlyphGrid;
  try {
    grid = new GlyphGrid(canvas, opts);
  } catch (err) {
    console.error(err);
    canvas.remove();
    return;
  }
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const pointer: Pointer = { x: -9999, y: -9999, active: false, speed: 0, moved: 0 };
  // Even pacing matters more than raw speed. If a frame takes too long for this
  // screen, draw every second one; if that is still too much, use bigger cells.
  const pace: Pace = { every: 1, beat: 0, work: 0, gap: 99, seen: 0, last: 0, strain: 0 };
  const scene: Scene = {
    grid, pointer, pace, time: 0, paused: false, alpha: 1,
    get still() { return !alwaysMove && calm.matches; },
    cut(...objects) { for (const o of objects) jumped.add(o); },
    refresh(seconds = 2) { if (scene.still || scene.paused) scene.advance(seconds); },
    advance(seconds) {
      for (let t = 0; t < seconds; t += STEP) tick();
      paint();
    },
  };
  let raf = 0, last = 0, acc = 0;
  const before = new Map<object, Float64Array>(), after = new Map<object, Float64Array>(), jumped = new Set<object>();

  // An array is read by position and an object by name. Both are just numbers under a key.
  type Numbers = Record<string | number, number>;
  const each = (fn: (o: Numbers, keys: readonly string[] | null, length: number) => void) => {
    for (const t of track?.(scene) ?? []) {
      if (t instanceof Float32Array) fn(t as unknown as Numbers, null, t.length);
      else fn(t[0] as Numbers, t[1], t[1].length);
    }
  };
  const copy = (store: Map<object, Float64Array>) => each((o, keys, n) => {
    let p = store.get(o);
    if (!p || p.length !== n) store.set(o, (p = new Float64Array(n)));
    if (keys) for (let i = 0; i < n; i++) p[i] = o[keys[i]];
    else for (let i = 0; i < n; i++) p[i] = o[i];
  });
  const tick = () => {
    copy(before);
    scene.time += STEP;
    step(scene, STEP);
    for (const o of jumped) before.delete(o); // Nothing to blend from.
    jumped.clear();
  };
  const paint = (alpha = 1, dt?: number) => {
    const time = scene.time;
    scene.alpha = alpha;
    if (alpha < 1) {
      copy(after);
      scene.time -= (1 - alpha) * STEP;
      each((o, keys) => {
        const p = before.get(o), q = after.get(o);
        if (p && q && p.length === q.length) for (let i = 0; i < q.length; i++) o[keys ? keys[i] : i] = mix(p[i], q[i], alpha);
      });
    }
    draw(scene);
    if (alpha < 1) each((o, keys) => {
      const q = after.get(o);
      if (q) for (let i = 0; i < q.length; i++) o[keys ? keys[i] : i] = q[i];
    });
    scene.time = time;
    grid.flush(dt);
  };
  const keepUp = (work: number) => {
    pace.work += (work - pace.work) * 0.06;
    if (++pace.seen < 50) return;
    if (pace.gap < 50) pace.beat = pace.gap; // How often this screen refreshes.
    if (pace.every === 2 && pace.beat > 12) pace.every = 1; // Moved to a slower screen.
    const room = pace.gap * pace.every;
    if (pace.every === 1 && pace.gap < 10 && pace.work > room * 0.62) pace.every = 2;
    pace.strain = pace.work > room * 0.8 ? pace.strain + 1 : 0;
    if (pace.strain >= 4 && (opts.grow || 1) < 1.5) { // Slow for a few seconds, not just a hiccup.
      pace.strain = 0;
      opts.grow = grid.opts.grow = (opts.grow || 1) * 1.2;
      grid.resize();
      resize?.(scene);
    }
    pace.seen = 0;
    pace.gap = 99;
  };
  const frame = (now: number): void => {
    if (now - pace.last > 3) pace.gap = Math.min(pace.gap, now - pace.last);
    pace.last = now;
    // Go by time, not by counting refreshes: if the browser skipped one, draw now and don't wait for another.
    if (now - last < pace.beat * (pace.every - 0.5)) { raf = requestAnimationFrame(frame); return; }
    const started = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    acc += dt;
    let n = 0;
    while (acc >= STEP && n++ < 4) {
      tick();
      acc -= STEP;
    }
    if (acc >= STEP) acc = 0;
    pointer.speed *= 0.9;
    // A cursor left lying still is forgotten, and the scene goes back to its own life.
    if (pointer.active && now - pointer.moved > 6000) pointer.active = false;
    paint(acc / STEP, dt);
    keepUp(performance.now() - started);
    raf = requestAnimationFrame(frame);
  };
  const schedule = (): void => {
    cancelAnimationFrame(raf);
    if (scene.paused || document.hidden) return;
    if (scene.time < 1) scene.advance(scene.still ? settle : Math.min(settle, 3));
    if (scene.still) return paint();
    last = performance.now();
    raf = requestAnimationFrame(frame);
  };

  setup?.(scene);
  resize?.(scene);
  // Goes by the canvas, not the window: a phone's keyboard only changes the first.
  let { width: w, height: h } = canvas.getBoundingClientRect();
  new ResizeObserver(() => {
    const r = canvas.getBoundingClientRect();
    if (w === r.width && h === r.height) return;
    w = r.width;
    h = r.height;
    grid.resize();
    resize?.(scene);
    paint(); // At once, or an empty canvas shows for a moment.
  }).observe(canvas);

  const at = (e: MouseEvent): [x: number, y: number] => {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  addEventListener("pointermove", (e) => {
    const [x, y] = at(e);
    if (pointer.active) pointer.speed = Math.min(80, pointer.speed + Math.hypot(x - pointer.x, y - pointer.y) * 0.2);
    Object.assign(pointer, { x, y, active: true, moved: performance.now() });
  }, { passive: true });
  const gone = () => { pointer.active = false; };
  document.documentElement.addEventListener("pointerleave", gone);
  addEventListener("blur", gone);
  addEventListener("pointerup", (e) => { if (e.pointerType === "touch") gone(); });
  addEventListener("click", (e) => {
    if ((e.target instanceof Element && e.target.closest("a, button, input, label, form")) || String(getSelection())) return;
    const [x, y] = at(e);
    click?.(scene, x, y);
    scene.refresh(1);
  });

  const button = document.querySelector<HTMLButtonElement>("[data-pause]");
  const label = () => { if (button) button.textContent = scene.paused ? "Play" : "Pause"; };
  button?.addEventListener("click", () => {
    scene.paused = !scene.paused;
    label();
    schedule();
  });
  const motion = () => {
    if (button) button.hidden = scene.still;
    schedule();
  };
  calm.addEventListener("change", motion);
  document.addEventListener("visibilitychange", schedule);
  label();
  motion();
  return scene;
}

/** Page elements as boxes in canvas pixels. */
export function boxesOf(canvas: HTMLCanvasElement, selector: string): Box[] {
  const o = canvas.getBoundingClientRect();
  return [...document.querySelectorAll(selector)]
    .map((n) => n.getBoundingClientRect())
    .filter((b) => b.width && b.height)
    .map((b) => ({ left: b.left - o.left, right: b.right - o.left, top: b.top - o.top, bottom: b.bottom - o.top }));
}
