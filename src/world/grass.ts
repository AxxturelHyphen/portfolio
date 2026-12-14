import { TERRAIN } from '../core/terrain.ts';
import type { Tier } from '../types.ts';
import { THICK } from './enclosure.ts';
import { clearOf, pathDistance } from './groundplan.ts';
import type { GroundData } from './layout.ts';
import { hash01 } from './wall.ts';

/**
 * Where the free-roam lawn's low nap of grass stands (gl/grass.ts builds the blades): candidates on a fine grid over the
 * closed garden, each thrown up to a cell and a half from its own (so no row or column shows), kept by a fixed hash
 * against the ground's weight there. The weight is nil off the lawn: on the path, its stones, the worn earth either side
 * and the bank kerb (PATH_CLEAR from the centre line, the grotto's spur too), in the pond and on its rim, in puddles,
 * inside the walls' feet and piers, in solid props' boxes; it is thin in the soil beds behind the bank front and toward
 * the front kerb. It gathers where a gardener's lawn grows thick: at the walls' feet, along the lawn side of the beds'
 * front, round solid props and on the lip where the worn earth meets the lawn; on the open lawn it comes in clumps on a
 * fine lattice inside broader drifts, with bare ground between. Each tuft takes a shape (gl/grass.ts SHAPES): the tall
 * spikes and wind-combed arches where the lawn is sheltered, low mats and short fans out in the open. The same hash
 * decides every tier, so a lower tier keeps a subset. Pure, load time only.
 */

/** Floats per tuft: x, z, the cell's index (the seed of its blades) and its shape (gl/grass.ts SHAPES). */
export const TUFT = 4;
/** Grid cell (m), the margin kept inside the walls' faces (piers and base courses stand proud of them, m). */
const CELL = 0.2;
/** How far a candidate may fall from its cell's corner, in cells: more than one, so the grid never shows. */
const THROW = 1.5;
const WALL_MARGIN = 0.28;
/** How far a tuft's blades may stand from its centre (m); gl/grass.ts keeps to it. */
export const TUFT_SPREAD = 0.06;
/** Path distance (m) inside which no tuft stands (the stones and the worn earth, ground.frag.glsl WORN_EDGE) and from which the lawn is full. */
export const PATH_CLEAR = { clear: 0.85, full: 1.15 } as const;
/** The beds' soil behind the bank front keeps this share; the lawn's last `lip` metres before it grow full. */
const SOIL = { keep: 0.1, lip: 0.55 } as const;
/** Clumps on the open lawn: value noise on a lattice of `m` metres, kept from `from` and full at `full`. */
const CLUMP = { m: 0.45, from: 0.44, full: 0.6 } as const;
/** Toward the front kerb, out of the walking camera's foreground (z where it thins and how much is left). */
const FRONT = { z: [5.8, 7.4], keep: 0.5 } as const;
/**
 * The nap grows in drifts: a smooth noise on a lattice of `m` metres keeps the tufts where it passes `from` and gathers
 * them where it reaches `full`, leaving `bare` of them between, so the grass reads as patches of a lawn, not a sprinkle.
 */
const DRIFT = { m: 1.7, from: 0.34, full: 0.6, bare: 0.05 } as const;
/**
 * Where the nap gathers: within `path` (m from the centre line, full to faded: the lip on the worn earth's edge),
 * `wall` (m off a wall face) and `prop` (m round a prop's box) it grows full; on the open lawn only `open` of the
 * drift's weight is left.
 */
const GATHER = { path: [1.15, 1.6], wall: [0.5, 1.4], prop: 0.45, open: 0.65 } as const;
/** Shapes (gl/grass.ts SHAPES): fan, spike, mat, arch. Their shares out on the lawn and where it is sheltered. */
const SHAPE_SHARE = { open: [0.5, 0.08, 0.34, 0.08], sheltered: [0.3, 0.3, 0.1, 0.3] } as const;
/** A prop's box grows by this much (m) on every side. */
const PROP_MARGIN = 0.06;
/** The share of the tufts each tier keeps: the low tier about a third, in the same draw. */
const SHARE: Readonly<Record<Tier, number>> = { high: 1, mid: 0.6, low: 0.34 };
const SALT = { x: 0x6a1, z: 0x6a2, keep: 0x6a3, drift: 0x6a4, clump: 0x6a5, shape: 0x6a6 } as const;

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function inBox(boxes: Float32Array, x: number, z: number, m = PROP_MARGIN): boolean {
  for (let i = 0; i + 4 <= boxes.length; i += 4) {
    if (x > boxes[i]! - m && x < boxes[i + 2]! + m && z > boxes[i + 1]! - m && z < boxes[i + 3]! + m) return true;
  }
  return false;
}

/** Value noise 0..1 over a lattice of `m` metres, its corners hashed with `salt`. */
function noise(x: number, z: number, m: number, salt: number): number {
  const u = x / m;
  const v = z / m;
  const i = Math.floor(u);
  const j = Math.floor(v);
  const at = (di: number, dj: number): number => hash01(Math.imul(i + di, 0x9e37) ^ (j + dj), salt);
  const a = smooth(0, 1, u - i);
  const b = smooth(0, 1, v - j);
  const top = at(0, 0) + (at(1, 0) - at(0, 0)) * a;
  const bottom = at(0, 1) + (at(1, 1) - at(0, 1)) * a;
  return top + (bottom - top) * b;
}

/**
 * The lawn's weight for grass at (x, z) and how sheltered it stands there (0..1): weight 0 off the lawn, up to 1 in a
 * clump on the foreground lawn.
 */
function grassWeight(g: GroundData, props: Float32Array, x: number, z: number): [number, number] {
  if (!clearOf(g, x, z) || inBox(props, x, z)) return [0, 0];
  const pd = Math.min(pathDistance(g.path.points, x, z), pathDistance(g.path.spur, x, z));
  if (pd <= PATH_CLEAR.clear) return [0, 0];
  const e = g.enclosure;
  const [bedFront, bedFull] = TERRAIN.bankFront;
  const wall = 1 - smooth(GATHER.wall[0], GATHER.wall[1], Math.min(z - g.wall.z, x - e.x[0], e.x[1] - x));
  const lip = 1 - smooth(0, SOIL.lip, z - bedFront);
  const shelter = Math.max(wall, lip * (z > bedFront ? 1 : 0), inBox(props, x, z, GATHER.prop) ? 1 : 0);
  const gather = Math.max(1 - smooth(GATHER.path[0], GATHER.path[1], pd), shelter);
  const soil = 1 - (1 - SOIL.keep) * smooth(bedFront, bedFull, z) * (1 - wall);
  const front = 1 - (1 - FRONT.keep) * smooth(FRONT.z[0], FRONT.z[1], z);
  const patch = DRIFT.bare + (1 - DRIFT.bare) * smooth(DRIFT.from, DRIFT.full, noise(x, z, DRIFT.m, SALT.drift));
  const clump = smooth(CLUMP.from, CLUMP.full, noise(x, z, CLUMP.m, SALT.clump));
  const w = smooth(PATH_CLEAR.clear, PATH_CLEAR.full, pd) * soil * front * Math.max(gather * (0.55 + 0.45 * patch), GATHER.open * clump * (0.4 + 0.6 * patch));
  return [w, shelter];
}

/** A tuft's shape: drawn from the open lawn's shares or the sheltered ones by how sheltered it stands. */
function shapeOf(k: number, shelter: number): number {
  const u = hash01(k, SALT.shape);
  const share = shelter > 0.5 ? SHAPE_SHARE.sheltered : SHAPE_SHARE.open;
  let acc = 0;
  for (let i = 0; i < share.length; i++) {
    acc += share[i]!;
    if (u < acc) return i;
  }
  return 0;
}

/** The tufts of the closed garden for a tier, TUFT floats each; `props` are the solid props' boxes (x0, z0, x1, z1). */
export function grassTufts(g: GroundData, props: Float32Array, tier: Tier): Float32Array {
  const e = g.enclosure;
  const x0 = e.x[0] + WALL_MARGIN;
  const z0 = g.wall.z + WALL_MARGIN;
  const cols = Math.floor((e.x[1] - WALL_MARGIN - x0) / CELL);
  const rows = Math.floor((e.front - THICK - WALL_MARGIN - z0) / CELL);
  const out: number[] = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const k = j * cols + i;
      const x = x0 + (i + (THROW + 1) * hash01(k, SALT.x) - THROW / 2) * CELL;
      const z = z0 + (j + (THROW + 1) * hash01(k, SALT.z) - THROW / 2) * CELL;
      if (x < x0 || x > x0 + cols * CELL || z < z0 || z > z0 + rows * CELL) continue;
      const [w, shelter] = grassWeight(g, props, x, z);
      if (hash01(k, SALT.keep) < w * SHARE[tier]) out.push(x, z, k, shapeOf(k, shelter));
    }
  }
  return new Float32Array(out);
}
