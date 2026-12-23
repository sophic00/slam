// Globals exposed on window by the vendored public/shared/*.js scene helpers.
interface Window {
  ME?: { alwaysMove?: boolean };
  scene?: { refresh(seconds?: number): void; cut(obj: unknown): void };
}

declare const GlyphGrid: { INDEX: Record<string, number> };

declare class Lit {
  light: [number, number];
  constructor(grid: unknown);
  begin(): void;
  limb(x1: number, y1: number, x2: number, y2: number, r1: number, r2: number, id1: number, id2: number): void;
  ball(x: number, y: number, r: number, id1: number, id2: number): void;
  paint(fn: (id: number, u: number, v: number, light: number, out: number[], x: number) => number): void;
  over(color: number[], alpha: number): void;
}

declare function skinTone(palette: number[][], m: number, light: number, out: number[]): void;
declare const pen: { set(color: number[], k?: number, a?: number): void };
declare function paintLand(
  g: unknown,
  sky: unknown,
  skyMark: unknown,
  layers: Array<{
    top: Float32Array;
    tones: number[][];
    mark(x: number, y: number, px: number, py: number, d: number): string;
  }>,
): void;

declare function clamp(v: number, lo?: number, hi?: number): number;
declare function mix(a: number, b: number, t: number): number;
declare function smooth(a: number, b: number, v: number): number;
declare function hex(s: string): number[];
declare function hash2(x: number, y: number): number;
declare function noise2(x: number, y: number): number;
declare function runScene(opts: Record<string, unknown>): Promise<unknown>;
