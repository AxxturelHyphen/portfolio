import { ConeGeometry, IcosahedronGeometry, Matrix4, Quaternion, Vector3 } from 'three';
import type { BufferGeometry } from 'three';
import { terrainY } from '../core/terrain.ts';
import { rng } from '../world/groundplan.ts';
import { DOME, GROTTO, grottoRocks, PEBBLES, type Rock } from '../world/grotto.ts';
import type { SolidBuilder } from './masonry.ts';
import type { SolidPaint } from './solid.paint.ts';

/**
 * The grotto chamber as rock (world/grotto.ts lays it out): the dome's inner shell with its opening, the floor running
 * on from the lawn at the terrain's height with a hollow for the puddle and rising into the dome's foot, and the
 * boulders and stalactites, all on the shared lit solid material, so the shaft and the carried lantern's pool light
 * them. The shell and the stalactites are shaded smooth, the floor and the boulders flat (every triangle its own face
 * normal). The shell and the floor go into the builder that paints before the beds' cards
 * (they lie behind everything in the chamber and the cards' contact shadows lie on the floor); the rocks into the one
 * that paints after the cards, depth tested, so they stand among them. Load time only; the low tier builds the same room
 * with fewer facets.
 */

/**
 * Bare cracked rock (the mossy rock's tile with its hue let go, solid.frag.glsl ROCK) laid near its real size (rock:
 * times the tile's size) with the hand-made marks, the floor the same rock finer and darker, and moss where it rises
 * into the foot or round the pebbles.
 * Every facet's tint carries how far it lies from the pool the shaft lays on the floor (GROTTO.shaft), the chamber's
 * one source at every hour (solid.frag.glsl lights it): bright round the pool, dark in the corners, the creases and
 * the shell turned away from it, so the back of the chamber recedes into the dark.
 */
const ROCK: SolidPaint = { tile: 'tile/moss', tint: [0.86, 0.76, 0.64], rock: 0.6 };
const FLOOR: SolidPaint = { tile: 'tile/moss', tint: [0.6, 0.52, 0.43], rock: 0.55 };
const MOSS: SolidPaint = { tile: 'tile/moss', tint: [0.3, 0.42, 0.26], rock: 1.2 };
/** The floor turns to moss where it has risen this share of the way into the dome's foot. */
const MOSS_FROM = 0.35;
/** Facets per tier: the dome's azimuth and elevation steps, the floor's grid, the rocks' subdivision, a moss patch's sides. */
const DETAIL = { high: { az: 64, el: 18, floor: 44, rock: 1, patch: 28 }, low: { az: 30, el: 9, floor: 16, rock: 0, patch: 12 } } as const;
/** The floor stands this far over the terrain so the closed ground under it never shows through. */
const FLOOR_LIFT = 0.012;
/**
 * How far the shell's masses and its creases push out (m: never in, so the chamber only grows; the floor runs on under
 * the widest), and the hollow's depth.
 */
const MASS = 0.75;
const CREASE = 0.22;
const HOLLOW = 0.035;
/** The shell's lowest ring (m): just under the floor's top, never deeper (the closed ground draws no depth there). */
const SHELL_FOOT = 0.06;
/** The shaft's pool (a little over the floor) as the room's light: its reach (m), the share left in the far corners and on faces turned away. */
const POOL = new Vector3(GROTTO.shaft.foot[0], 0.5, GROTTO.shaft.foot[2]);
const REACH = 2.6;
const CORNER = 0.3;
const AWAY = 0.4;
/** How much a crease (its push past the masses round it, 0 to 1) darkens. */
const CREASE_DARK = 0.6;
/** A pebble cluster's moss: its mean radius (m) and how far it lies over the floor (m). */
const PEBBLE_MOSS = 0.55;
const MOSS_LIFT = 0.015;
/** The moss rim's half width in footOf's units (0 to 1 across the dome's foot): wider than a floor cell's step. */
const RIM = 0.22;
/** The stones round the opening. */
const LIP_STONES = 22;
const up = new Vector3(0, 1, 0);
const n = new Vector3();
const e = new Vector3();
const c = new Vector3();

/** `base` under the pool's light at the facet's centre c with normal n, darkened by its crease (0 to 1). */
function lit(base: SolidPaint, crease: number): SolidPaint {
  e.subVectors(POOL, c);
  const d = e.length();
  const facing = AWAY + (1 - AWAY) * Math.max(0, n.dot(e) / d);
  const k = (CORNER + (1 - CORNER) / (1 + (d / REACH) ** 2)) * facing * (1 - CREASE_DARK * crease);
  const t = base.tint;
  return { ...base, tint: [t[0] * k, t[1] * k, t[2] * k] };
}

/**
 * One triangle p q r (counter-clockwise seen from the side it faces), painted under the pool's light: flat, or shaded
 * smooth over the vertex normals `ns` (the shell, so its masses read as rounded rock, not as facets).
 */
function facet(out: SolidBuilder, p: Vector3, q: Vector3, r: Vector3, base: SolidPaint, crease = 0, ns?: readonly [Vector3, Vector3, Vector3]): void {
  n.subVectors(q, p).cross(e.subVectors(r, p));
  // A face folded flat against the wall line (z clamped to DOME.front) has no side to show.
  if (n.lengthSq() < 1e-12) return;
  n.normalize();
  c.copy(p).add(q).add(r).divideScalar(3);
  out.paint(lit(base, crease));
  const [a, b, d] = ns ?? [n, n, n];
  const i = out.vertex(p.x, p.y, p.z, a.x, a.y, a.z);
  out.vertex(q.x, q.y, q.z, b.x, b.y, b.z);
  out.vertex(r.x, r.y, r.z, d.x, d.y, d.z);
  out.triangle(i, i + 1, i + 2);
}

/** A smooth seeded noise over the dome's grid, `cells` across its azimuth (wrapping) and `rows` up it, 0 to 1. */
function noise(seed: number, cells: number, rows: number): (u: number, v: number) => number {
  const rand = rng(seed);
  const g = new Float32Array(cells * (rows + 1)).map(() => rand());
  const s = (t: number): number => t * t * (3 - 2 * t);
  return (u, v) => {
    const x = u * cells;
    const y = v * rows;
    const i = Math.floor(x);
    const j = Math.min(Math.floor(y), rows - 1);
    const fx = s(x - i);
    const fy = s(y - j);
    const at = (a: number, b: number): number => g[((i + a) % cells) * (rows + 1) + j + b]!;
    return (at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy;
  };
}

/** The dome's point at azimuth u and elevation v (0 to 1), pushed out by `push` (m), squashed onto `front`. */
function domePoint(u: number, v: number, push: number, out: Vector3): Vector3 {
  const phi = u * Math.PI * 2;
  const lo = Math.asin((SHELL_FOOT - DOME.y) / DOME.ry);
  const theta = lo + v * (Math.PI / 2 - lo);
  const k = 1 + push / DOME.rx;
  out.set(DOME.x + DOME.rx * k * Math.cos(theta) * Math.sin(phi), DOME.y + DOME.ry * Math.sin(theta) * k, DOME.z + DOME.rz * k * Math.cos(theta) * Math.cos(phi));
  out.z = Math.min(out.z, DOME.front);
  return out;
}

/**
 * The dome's inner shell as overlapping masses: a coarse noise pushes whole bulks of rock out, a finer one opens creases
 * between them (painted dark), both fading to nothing at the crown so it closes. Faces toward its centre, shaded smooth;
 * those wholly on the front plane (inside the wall) left out, and those in the opening (GROTTO.shaft) too, so the sky
 * shows through it. Returns the points round the opening.
 */
function dome(out: SolidBuilder, az: number, el: number): Vector3[] {
  const mass = noise(23, 9, 4);
  const crease = noise(29, 23, 7);
  const pts = Array.from({ length: (az + 1) * (el + 1) }, (_, k) => {
    const u = Math.floor(k / (el + 1)) / az;
    const v = (k % (el + 1)) / el;
    const fade = 1 - v * v;
    const cr = crease(u, v) ** 2;
    return { at: domePoint(u, v, (mass(u, v) * MASS + cr * CREASE) * fade, new Vector3()), cr: cr * fade, n: new Vector3() };
  });
  const pt = (i: number, j: number): (typeof pts)[number] => pts[(((i % az) + az) % az) * (el + 1) + Math.min(el, Math.max(0, j))]!;
  // Each point's normal across its neighbours (toward the centre); the crown's, where the azimuth folds to a point, straight down.
  for (let i = 0; i < az; i++) {
    for (let j = 0; j <= el; j++) {
      e.subVectors(pt(i, j + 1).at, pt(i, j - 1).at).cross(c.subVectors(pt(i + 1, j).at, pt(i - 1, j).at));
      pts[i * (el + 1) + j]!.n.copy(e.lengthSq() < 1e-12 ? e.set(0, -1, 0) : e.normalize());
    }
  }
  const s = GROTTO.shaft;
  const rim = new Set<Vector3>();
  const buried = (v: Vector3): boolean => v.z >= DOME.front;
  for (let i = 0; i < az; i++) {
    for (let j = 0; j < el; j++) {
      const p = pt(i, j);
      const q = pt(i + 1, j);
      const r = pt(i + 1, j + 1);
      const t = pt(i, j + 1);
      const cr = (p.cr + q.cr + r.cr + t.cr) / 4;
      if (((i + 0.5) / az - s.u) ** 2 / s.du ** 2 + ((j + 0.5) / el - s.v) ** 2 / s.dv ** 2 < 1) {
        for (const k of [p, q, r, t]) rim.add(k.at);
        continue;
      }
      if (!(buried(p.at) && buried(r.at) && buried(t.at))) facet(out, p.at, t.at, r.at, ROCK, cr, [p.n, t.n, r.n]);
      if (!(buried(p.at) && buried(q.at) && buried(r.at))) facet(out, p.at, r.at, q.at, ROCK, cr, [p.n, r.n, q.n]);
    }
  }
  return [...rim];
}

/**
 * The opening's lip: a ring of rough stones round it (`corners`, the shell's points round the facets left out), so the
 * hole reads as broken rock with a thickness, its outline ragged, never the shell's stepped facets.
 */
function lip(out: SolidBuilder, corners: readonly Vector3[], detail: number): void {
  const mid = corners.reduce((a, v) => a.add(v), new Vector3()).divideScalar(Math.max(1, corners.length));
  const rand = rng(53);
  const m = new Matrix4();
  const turn = new Quaternion();
  const size = new Vector3();
  const at = new Vector3();
  for (let k = 0; k < LIP_STONES; k++) {
    const a = (k / LIP_STONES) * Math.PI * 2 + rand() * 0.3;
    // The corner farthest out along this bearing sets the lip's reach there.
    let reach = 0;
    for (const v of corners) {
      const d = (v.x - mid.x) * Math.cos(a) + (v.y - mid.y) * Math.sin(a);
      reach = Math.max(reach, d);
    }
    const r = 0.07 + rand() * 0.07;
    at.set(mid.x + Math.cos(a) * reach, mid.y + Math.sin(a) * reach * 0.9, mid.z + 0.08);
    const shape = rockShape({ kind: 'boulder', x: 0, y: 0, z: 0, sx: 1, sy: 1, sz: 1, yaw: 0 }, detail, 61 + k);
    turn.setFromAxisAngle(up, rand() * 6);
    size.set(r * 1.3, r, r);
    c.copy(at);
    n.set(0, 0, 1);
    out.paint(lit(ROCK, 0)).merge(shape, m.compose(at, turn, size));
    shape.dispose();
  }
}

/** How far (x, z) has risen into the dome's foot, 0 on the open floor to 1 at the wall. */
function footOf(x: number, z: number): number {
  const u = (x - DOME.x) / DOME.rx;
  const w = (z - DOME.z) / DOME.rz;
  return Math.min(1, Math.max(0, (Math.sqrt(u * u + w * w) - 0.8) / 0.25));
}

/** The floor's height at (x, z): the terrain, rising into the dome's foot, dipping into the puddle's hollow. */
function floorY(x: number, z: number, jitter: number): number {
  const t = footOf(x, z);
  const p = GROTTO.puddle;
  const d = Math.hypot(x - p.x, (z - p.z) * 1.25) / p.r;
  const hollow = d < 1.4 ? HOLLOW * (1 - Math.min(1, d) ** 2) : 0;
  return terrainY(x, z) + FLOOR_LIFT + t * t * (0.16 + jitter * 0.08) + jitter * 0.012 * t - hollow;
}

/** The floor's facets: stone on the open floor, moss at the dome's foot. */
function floor(out: SolidBuilder, cells: number): void {
  const f = GROTTO.floor;
  const nx = cells;
  const nz = Math.round((cells * (f.z1 - f.z0)) / (f.x1 - f.x0));
  const rand = rng(31);
  const jit = new Float32Array((nx + 1) * (nz + 1)).map(() => rand());
  const at = (i: number, j: number, v: Vector3): Vector3 => {
    const x = f.x0 + ((f.x1 - f.x0) * i) / nx;
    const z = f.z0 + ((f.z1 - f.z0) * j) / nz;
    return v.set(x, floorY(x, z, jit[j * (nx + 1) + i]!), z);
  };
  const p = new Vector3();
  const q = new Vector3();
  const r = new Vector3();
  const s = new Vector3();
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      at(i, j, p);
      at(i + 1, j, q);
      at(i + 1, j + 1, r);
      at(i, j + 1, s);
      // One paint per cell, so the moss never steps between a cell's two triangles.
      const paint = footOf((p.x + r.x) / 2, (p.z + r.z) / 2) >= MOSS_FROM ? MOSS : FLOOR;
      facet(out, p, s, r, paint);
      facet(out, p, r, q, paint);
    }
  }
}

/** A faceted rock unit shape per kind, its corners nudged so no two boulders read alike. */
function rockShape(rock: Rock, detail: number, seed: number): BufferGeometry {
  const g = rock.kind === 'boulder' ? new IcosahedronGeometry(1, detail) : new ConeGeometry(1, 1, 5 + detail, 1).rotateX(Math.PI).translate(0, -0.5, 0);
  const p = g.getAttribute('position');
  const rand = rng(seed);
  const nudge = new Map<string, number>();
  const a = new Vector3();
  for (let i = 0; i < p.count; i++) {
    a.fromBufferAttribute(p, i);
    const key = `${a.x.toFixed(3)},${a.y.toFixed(3)},${a.z.toFixed(3)}`;
    let k = nudge.get(key);
    if (k === undefined) {
      k = 0.86 + rand() * 0.24;
      nudge.set(key, k);
    }
    if (rock.kind === 'boulder') a.multiplyScalar(k);
    else a.set(a.x * k, a.y, a.z * k);
    p.setXYZ(i, a.x, a.y, a.z);
  }
  // A boulder keeps its facets; a stalactite is shaded round, so its cone never shows its sides.
  if (rock.kind === 'stalactite') g.computeVertexNormals();
  const flat = g.index === null ? g : g.toNonIndexed();
  if (rock.kind === 'boulder') flat.computeVertexNormals();
  return flat;
}

/**
 * The moss's edge at the dome's foot as a strip laid just over the floor, its inner rim ragged by a smooth noise, so the
 * floor cells' stepped edge (they turn to moss at MOSS_FROM) lies hidden under it.
 */
function mossRim(out: SolidBuilder, sides: number): void {
  const ragged = noise(37, 11, 1);
  const ring = (f: number, u: number, v: Vector3): Vector3 => {
    const k = 0.8 + 0.25 * f;
    const phi = u * Math.PI * 2;
    const x = DOME.x + DOME.rx * k * Math.sin(phi);
    const z = Math.min(DOME.z + DOME.rz * k * Math.cos(phi), DOME.front);
    return v.set(x, floorY(x, z, 1) + MOSS_LIFT, z);
  };
  const rows = [0, 1, 2].map(() => Array.from({ length: sides + 1 }, () => new Vector3()));
  for (let i = 0; i <= sides; i++) {
    const u = i / sides;
    // The inner rim wanders from the floor's own moss line well out onto the open floor; the outer one covers its steps.
    ring(MOSS_FROM - RIM * (0.6 + 1.4 * ragged(u % 1, 0)), u, rows[0]![i]!);
    ring(MOSS_FROM, u, rows[1]![i]!);
    ring(MOSS_FROM + RIM, u, rows[2]![i]!);
  }
  for (let j = 0; j < 2; j++) {
    for (let i = 0; i < sides; i++) {
      const [p, q, r, t] = [rows[j]![i]!, rows[j]![i + 1]!, rows[j + 1]![i + 1]!, rows[j + 1]![i]!];
      facet(out, p, t, r, MOSS);
      facet(out, p, r, q, MOSS);
    }
  }
}

/** A lobed round of moss under each cluster of pebbles, laid just over the floor (after it, so it wins in the same draw). */
function mossPatches(out: SolidBuilder, sides: number): void {
  const rand = rng(41);
  const mid = new Vector3();
  const ring = Array.from({ length: sides }, () => new Vector3());
  for (const [px, pz] of PEBBLES) {
    mid.set(px, floorY(px, pz, 1) + MOSS_LIFT, pz);
    const [p3, p5] = [rand() * 6.3, rand() * 6.3];
    ring.forEach((v, k) => {
      const a = (k / sides) * Math.PI * 2;
      // Smooth lobes, not a random radius per corner, so the edge stays round even close to the camera.
      const reach = PEBBLE_MOSS * (1 + 0.2 * Math.sin(3 * a + p3) + 0.1 * Math.sin(5 * a + p5));
      const x = px + Math.cos(a) * reach;
      const z = pz + Math.sin(a) * reach;
      v.set(x, floorY(x, z, 1) + MOSS_LIFT, z);
    });
    for (let k = 0; k < sides; k++) facet(out, mid, ring[(k + 1) % sides]!, ring[k]!, MOSS);
  }
}

function rocks(out: SolidBuilder, low: boolean, detail: number): void {
  const m = new Matrix4();
  const turn = new Quaternion();
  const at = new Vector3();
  const size = new Vector3();
  grottoRocks(low).forEach((rock, i) => {
    const shape = rockShape(rock, detail, 101 + i);
    turn.setFromAxisAngle(up, rock.yaw);
    at.set(rock.x, rock.y, rock.z);
    if (rock.kind === 'boulder') size.set(rock.sx, rock.sy, rock.sz);
    else size.set(rock.sx, rock.sy, rock.sx);
    // A rock takes the pool's light as a face half turned to it.
    c.copy(at);
    n.set(0, 0, 0);
    out.paint(lit(ROCK, 0)).merge(shape, m.compose(at, turn, size));
    shape.dispose();
  });
}

/** The grotto's solids into two builders: the shell and floor into `back`, the rocks into `front`. Free roam only, after the terrain is set. */
export function grottoSolids(low: boolean, back: SolidBuilder, front: SolidBuilder): void {
  const d = low ? DETAIL.low : DETAIL.high;
  const opening = dome(back, d.az, d.el);
  floor(back, d.floor);
  mossRim(back, d.az);
  mossPatches(back, d.patch);
  rocks(front, low, d.rock);
  lip(front, opening, d.rock);
}
