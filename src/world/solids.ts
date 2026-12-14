import { Vector4 } from 'three';
import { TERRAIN, terrainField, terrainRect, type TerrainPond } from '../core/terrain.ts';
import { hash01 } from './wall.ts';

/**
 * Free roam's low solid stonework on the ground, as plain data for gl/masonry.ts: a rim of irregular stones round the
 * pond and a kerb of laid stones along the front of the raised planting bank, on its edge line (core/terrain.ts
 * TERRAIN.edging). Both stand on the ground they sit on and reach a little into it. Load time only.
 */

/** A stone of the pond rim or the kerb: its outline (x, z pairs, counter-clockwise seen from above), bottom and top. */
export interface RimStone { outline: number[]; y0: number; y1: number }

/** The outline in counter-clockwise order seen from above (+y): reversed when its signed area says otherwise. */
export function counterClockwise(o: number[]): number[] {
  let area = 0;
  for (let i = 0; i < o.length; i += 2) {
    const j = (i + 2) % o.length;
    area += o[i + 1]! * o[j]! - o[i]! * o[j + 1]!;
  }
  if (area >= 0) return o;
  const r: number[] = [];
  for (let i = o.length - 2; i >= 0; i -= 2) r.push(o[i]!, o[i + 1]!);
  return r;
}

/** Pond rim: stones per metre of shore, the gap between them, how far each reaches inside and outside the shore line. */
const RIM = { perM: 2.2, gap: 0.035, inner: 0.1, outer: 0.2, sink: 0.06, top: [0.07, 0.13], corners: 7, jitter: 0.22 } as const;

/** The rim round the pond's ellipse: stones of slightly varied size, height and outline, from a fixed hash. */
export function pondRim(p: TerrainPond): RimStone[] {
  const n = Math.round((Math.PI * (3 * (p.rx + p.rz) - Math.sqrt((3 * p.rx + p.rz) * (p.rx + 3 * p.rz))) * RIM.perM));
  const out: RimStone[] = [];
  const at = (t: number, off: number): [number, number] => {
    const c = Math.cos(t);
    const s = Math.sin(t);
    const nx = c / p.rx;
    const nz = s / p.rz;
    const l = Math.hypot(nx, nz);
    return [p.x + p.rx * c + (nx / l) * off, p.z + p.rz * s + (nz / l) * off];
  };
  for (let i = 0; i < n; i++) {
    const t0 = ((i + 0.5 * hash01(i, 0x31) * RIM.jitter) / n) * Math.PI * 2;
    const t1 = ((i + 1 + 0.5 * hash01(i + 1, 0x31) * RIM.jitter) / n) * Math.PI * 2;
    const mid = (t0 + t1) / 2;
    const [cx, cz] = at(mid, (RIM.outer - RIM.inner) / 2);
    // The stone is an irregular convex polygon inside the quad between its two shore angles, its gap taken off each end.
    const [ax, az] = at(t0, -RIM.inner);
    const [bx, bz] = at(t1, -RIM.inner);
    const [ex, ez] = at(t1, RIM.outer);
    const [fx, fz] = at(t0, RIM.outer);
    const quad = [ax, az, bx, bz, ex, ez, fx, fz];
    const outline: number[] = [];
    for (let k = 0; k < RIM.corners; k++) {
      const e = (k / RIM.corners) * 4;
      const j = Math.floor(e);
      const f = e - j;
      const px = quad[j * 2]! + (quad[((j + 1) % 4) * 2]! - quad[j * 2]!) * f;
      const pz = quad[j * 2 + 1]! + (quad[((j + 1) % 4) * 2 + 1]! - quad[j * 2 + 1]!) * f;
      const len = Math.hypot(px - cx, pz - cz) || 1;
      const shrink = RIM.gap / 2 + 0.03 * hash01(i * 13 + k, 0x5a) + (f < 0.05 ? 0.02 : 0);
      outline.push(px - ((px - cx) / len) * shrink, pz - ((pz - cz) / len) * shrink);
    }
    const h = RIM.top[0] + (RIM.top[1] - RIM.top[0]) * hash01(i, 0x77);
    out.push({ outline: counterClockwise(outline), y0: -RIM.sink, y1: h });
  }
  return out;
}

/**
 * Bank kerb: sample step along the path (m), its width, depth into the ground and rise above the bank; each stone's length
 * (least, spread), the joint between stones, the corner chamfer (least, spread), and the jitter of its width, top and
 * outline (m). Stones keep `clear` metres off the slabs' reach, and a run shorter than `minRun` (m) is left out: a stub
 * beside a bend reads as a box cut into the path, not as a kerb along a bank. The kerb lines only stretches of path that
 * run along the bank front (`along`: the sine of the steepest heading off x kept): one beside a path heading into the
 * bank, seen end on, reads as a rail.
 */
const KERB = {
  step: 0.25, width: TERRAIN.edging[1], sink: 0.1, rise: 0.015, length: [0.3, 0.15], joint: 0.03, chamfer: [0.012, 0.014],
  widthJitter: 0.012, topJitter: 0.01, outlineJitter: 0.006, clear: TERRAIN.edging[0] - 0.01, minRun: 1.2, along: 0.6,
} as const;

/** Distance from (x, z) to the polyline. */
function distTo(pts: readonly (readonly [number, number])[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i]!;
    const [bx, bz] = pts[i + 1]!;
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

/** Metres per level of the baked path field (core/terrain.ts LEVEL_M). */
const FIELD_LEVEL_M = 0.01;

/**
 * Distance from (x, z) to the nearest slab's centre line: the polyline's, or, once the ground has baked its path field
 * (core/terrain.ts, with every spur), the field's nearest texel where that is nearer.
 */
function slabDist(path: readonly (readonly [number, number])[], x: number, z: number): number {
  const line = distTo(path, x, z);
  const f = terrainField();
  if (f === null) return line;
  const r = terrainRect();
  const i = Math.floor(((x - r.x0) / (r.x1 - r.x0)) * f.w);
  const j = Math.floor(((z - r.z0) / (r.z1 - r.z0)) * f.h);
  if (i < 0 || j < 0 || i >= f.w || j >= f.h) return line;
  return Math.min(line, (f.data[j * f.w + i] ?? 0) * FIELD_LEVEL_M);
}

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** The bank share from which the kerb stands. */
const BANK_KEPT = 0.15;

/** How much of the raised bank stands at (x, z), 0 to 1 (ground.height.glsl bankKeep). */
function bankKeep(x: number, z: number, pond: TerrainPond | null): number {
  let keep = 1 - smooth(TERRAIN.bankFront[1], TERRAIN.bankFront[0], z);
  if (pond !== null) keep *= smooth(TERRAIN.pondClear[0], TERRAIN.pondClear[1], Math.hypot((x - pond.x) / pond.rx, (z - pond.z) / pond.rz));
  return keep;
}

/**
 * The kerb's runs: centre lines (x, z pairs) along both sides of the path at the edging's middle, kept only where the
 * bank stands, the path runs along the bank front and no other stretch of path comes nearer.
 */
function bankKerbs(path: readonly (readonly [number, number])[], pond: TerrainPond | null): number[][] {
  const mid = TERRAIN.edging[0] + TERRAIN.edging[1] / 2;
  const runs: number[][] = [];
  for (const side of [1, -1]) {
    let run: number[] = [];
    for (let i = 0; i + 1 < path.length; i++) {
      const [ax, az] = path[i]!;
      const [bx, bz] = path[i + 1]!;
      const len = Math.hypot(bx - ax, bz - az);
      const nx = (-(bz - az) / len) * side;
      const nz = ((bx - ax) / len) * side;
      const steps = Math.max(1, Math.round(len / KERB.step));
      const along = Math.abs(bz - az) <= KERB.along * len;
      for (let k = i === 0 ? 0 : 1; k <= steps; k++) {
        const x = ax + ((bx - ax) * k) / steps + nx * mid;
        const z = az + ((bz - az) * k) / steps + nz * mid;
        if (along && bankKeep(x, z, pond) > BANK_KEPT && slabDist(path, x, z) > mid - 0.02) run.push(x, z);
        else {
          keepRun(runs, run);
          run = [];
        }
      }
    }
    keepRun(runs, run);
  }
  return runs;
}

/** Adds the run to `runs` when it is at least KERB.minRun long. */
function keepRun(runs: number[][], run: number[]): void {
  let len = 0;
  for (let i = 2; i < run.length; i += 2) len += Math.hypot(run[i]! - run[i - 2]!, run[i + 1]! - run[i - 1]!);
  if (len >= KERB.minRun) runs.push(run);
}

/** Whether every corner of the outline keeps KERB.clear off every slab's centre line. */
function clearOfPath(path: readonly (readonly [number, number])[], outline: readonly number[]): boolean {
  for (let i = 0; i < outline.length; i += 2) if (slabDist(path, outline[i]!, outline[i + 1]!) < KERB.clear) return false;
  return true;
}

/** The point at arc length s along a line (x, z pairs) whose cumulative lengths are `at`. */
function pointAt(line: readonly number[], at: readonly number[], s: number): [number, number] {
  let i = 0;
  while (i + 2 < at.length && at[i + 1]! < s) i++;
  const f = Math.min(1, Math.max(0, (s - at[i]!) / (at[i + 1]! - at[i]! || 1)));
  return [line[i * 2]! + (line[i * 2 + 2]! - line[i * 2]!) * f, line[i * 2 + 1]! + (line[i * 2 + 3]! - line[i * 2 + 1]!) * f];
}

/** Corner bearings of a run's end stone's rounded nose, from its outer side round to its inner one. */
const NOSE = [Math.PI * 0.75, Math.PI, Math.PI * 1.25] as const;

/**
 * A kerb stone's corners (along, across) about its centre, counter-clockwise: a chamfered block, its run's first or last
 * stone with a rounded nose at the run's end, so the end turns its faces to the light instead of one dark slab.
 */
function stoneCorners(half: number, w: number, c: number, start: boolean, end: boolean): [number, number][] {
  const tail: [number, number][] = start ? NOSE.map((t) => [-half + w + w * Math.cos(t), w * Math.sin(t)]) : [[-half, w - c], [-half, -w + c]];
  const head: [number, number][] = end ? NOSE.map((t) => [half - w - w * Math.cos(t), -w * Math.sin(t)]) : [[half, -w + c], [half, w - c]];
  const inStart = start ? w : c;
  const inEnd = end ? w : c;
  return [[-half + inStart, -w], [half - inEnd, -w], ...head, [half - inEnd, w], [-half + inStart, w], ...tail];
}

/**
 * The kerb as stones set end to end along each run: each a chamfered block of slightly varied length, width, top and
 * outline from a fixed hash, an open joint between them, a run's end stones rounded at its ends. Its top is the bank's height there plus a low rise, so the
 * kerb sinks with the bank where it gives out; a stone any corner of which reaches the slabs is left out, so no stone
 * crosses the path at a bend.
 */
export function kerbStones(path: readonly (readonly [number, number])[], pond: TerrainPond | null): RimStone[] {
  const out: RimStone[] = [];
  let seed = 0;
  for (const line of bankKerbs(path, pond)) {
    const at = [0];
    for (let i = 2; i < line.length; i += 2) at.push(at[at.length - 1]! + Math.hypot(line[i]! - line[i - 2]!, line[i + 1]! - line[i - 1]!));
    const total = at[at.length - 1]!;
    let s0 = 0;
    while (s0 < total - 0.05) {
      const n = seed++;
      let s1 = s0 + KERB.length[0] + KERB.length[1] * hash01(n, 0x4b);
      // A short remainder joins its stone, or halves the pair when that would make a log.
      if (total - s1 < KERB.length[0] * 0.6) s1 = total - s0 > KERB.length[0] + KERB.length[1] ? (s0 + total) / 2 : total;
      const [ax, az] = pointAt(line, at, s0 + KERB.joint / 2);
      const [bx, bz] = pointAt(line, at, s1 - KERB.joint / 2);
      const len = Math.hypot(bx - ax, bz - az) || 1;
      const ux = (bx - ax) / len;
      const uz = (bz - az) / len;
      const half = len / 2;
      const w = (KERB.width + KERB.widthJitter * (hash01(n, 0x2c) - 0.5) * 2) / 2;
      const c = KERB.chamfer[0] + KERB.chamfer[1] * hash01(n, 0x6e);
      const corners = stoneCorners(half, w, c, s0 === 0, s1 >= total);
      const cx = (ax + bx) / 2;
      const cz = (az + bz) / 2;
      const outline: number[] = [];
      corners.forEach(([u, v], k) => {
        const j = KERB.outlineJitter * (hash01(n * 8 + k, 0x19) - 0.5) * 2;
        outline.push(cx + ux * (u + j) - uz * v, cz + uz * (u + j) + ux * v);
      });
      s0 = s1;
      if (!clearOfPath(path, outline)) continue;
      const top = TERRAIN.bank * bankKeep(cx, cz, pond) + KERB.rise + KERB.topJitter * (hash01(n, 0x58) - 0.5) * 2;
      out.push({ outline: counterClockwise(outline), y0: -KERB.sink, y1: top });
    }
  }
  return out;
}

/**
 * The Estanque's sundial stone (world/props.solid.ts dials, in place of the drum card): a plinth, a squared pillar and a
 * cap the armillary card rests on, each a chamfered block, the pillar's front face carrying the phenakistoscope disc
 * (gl/dial.ts). Sizes in metres: width, depth, bottom and top above the ground at its foot; the disc's radius, centre
 * height and its lift off the face.
 */
export const SUNDIAL = {
  plinth: [0.89, 0.68, -0.04, 0.12], pillar: [0.65, 0.46, 0.12, 0.95], cap: [0.81, 0.62, 0.95, 1.11], chamfer: 0.04,
  disc: { r: 0.26, y: 0.54, lift: 0.004 },
} as const;

/** The disc's uDial (gl/shaders/dial.frag.glsl): its turn, its loop's phase and smear, written by world/sundial.ts. */
export const SUNDIAL_DIAL = new Vector4();

/** The sundial's three stones standing at (x, z) on ground at height `ground`. */
export function sundialStones(x: number, z: number, ground: number): RimStone[] {
  const c = SUNDIAL.chamfer;
  return [SUNDIAL.plinth, SUNDIAL.pillar, SUNDIAL.cap].map(([w, d, y0, y1]) => {
    const u = w / 2;
    const v = d / 2;
    const corners = [[-u + c, -v], [u - c, -v], [u, -v + c], [u, v - c], [u - c, v], [-u + c, v], [-u, v - c], [-u, -v + c]];
    return { outline: counterClockwise(corners.flatMap(([a, b]) => [x + a!, z + b!])), y0: ground + y0, y1: ground + y1 };
  });
}
