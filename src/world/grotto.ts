import type { Annex } from './annex.ts';
import { rng } from './groundplan.ts';

/**
 * The grotto of free roam as a real rock chamber behind the back wall (gl/grotto.ts builds it). The back wall has a gap
 * at the grotto's mouth (garden.json enclosure.low), framed by rock jambs under a rock lintel; behind it a faceted rock
 * dome stands on a rock floor that runs on from the lawn, low at the back with a few stalactites, and the visitor walks
 * in through the mouth (annex.ts) with the lantern. Pure data: units are metres in world coordinates.
 */

/** The dome's ellipsoid: centre and semi-axes; its faces south of `front` are dropped (they are buried in the wall). */
export const DOME = { x: 33.5, y: -0.3, z: -8.6, rx: 3.8, ry: 3.4, rz: 4.8, front: -6.3 } as const;

export const GROTTO = {
  /** The gap in the back wall (garden.json enclosure.low). */
  mouth: [32.5, 34.5],
  /** The wall line and its thickness (world/enclosure.ts THICK): the jambs and the lintel straddle it. */
  wallZ: -6,
  thick: 0.45,
  /** The rock floor's rectangle: from the wall's face north past the dome's widest masses (gl/grotto.ts MASS). */
  floor: { x0: 28.4, x1: 38.6, z0: -14.6, z1: -6 },
  /** Where an assisted walk or a deep link sets the visitor down in the grotto. */
  stand: [32.6, -9.9],
  /** The puddle in its hollow of the floor (the bed's flat pool card lies in it): centre and radius. */
  puddle: { x: 31.55, z: -8.3, r: 0.42 },
  /** The visitor is in the grotto north of `enter` and stays in it until south of `leave` (z). */
  enter: -6.8,
  leave: -6.2,
  /**
   * The goal of the grotto's game (behaviours/gruta.ts): a knee-high gate of two standing stones the seed-ball rolls
   * between, in front of the Coupé under the chalked "click the ring", its gap turned to the mouth. Its centre, the
   * lane's heading (radians: the ball rolls along cos, -sin in x, z; here away from the lens, a little left) and the
   * half gap between its posts.
   * The lane runs in depth, mid chamber, so the whole game stays in a phone's narrow view from the mouth or the stand.
   */
  arch: { x: 33.2, z: -11.2, yaw: 1.75, half: 0.26 },
  /**
   * The chamber's one light, whatever the hour: an opening high in the back of the dome (its azimuth and elevation u, v
   * on the dome's grid, as gl/grotto.ts lays the shell, and its half size there) lets a slanted shaft down onto the floor
   * before the Coupé: from `top` (the opening, out in the shell's rock) to `foot` on the floor, its radius there and at
   * the foot (m). solid.frag.glsl SHAFT mirrors top, foot and r.
   */
  shaft: { u: 0.5, v: 0.5, du: 0.034, dv: 0.09, top: [33.5, 2.45, -12.2], foot: [33.15, 0, -10.75], r: [0.3, 1.0] },
} as const;

/** The arch's posts' centres (x, z), either side of the lane, each a post's radius outside the gap. */
const POST_R = 0.11;
const ARCH_POSTS = [-1, 1].map((side) => {
  const a = GROTTO.arch;
  const k = side * (a.half + POST_R);
  return [a.x + Math.sin(a.yaw) * k, a.z + Math.cos(a.yaw) * k] as const;
});

/** The doorway through the mouth and the chamber the body may stand in (annex.ts): corridor, then chamber. */
export const GROTTO_ANNEX: Annex = {
  rooms: new Float32Array([32.95, -7.7, 34.05, -4.5, 30.6, -11, 36.4, -6.75]),
  door: { x: 33.5, z: -6.2, band: 0.2 },
  porchZ: -5,
  innerZ: -7.4,
};

/**
 * Solid things on the grotto floor the visitor walks round, as prop boxes x0, z0, x1, z1 (occluders.ts propBlocks
 * layout): the flytrap's root and the arch's posts.
 */
export const GROTTO_BLOCKS = new Float32Array([34.85, -9.3, 35.17, -8.9, ...ARCH_POSTS.flatMap(([x, z]) => [x - POST_R, z - POST_R, x + POST_R, z + POST_R])]);

/** True while the visitor at (x, z) is in the grotto; `was` keeps it in until it walks back out past the mouth. */
export function inGrotto(x: number, z: number, was: boolean): boolean {
  const [x0, x1] = GROTTO.mouth;
  if (x < x0 - 1.5 || x > x1 + 1.5) return false;
  return z < (was ? GROTTO.leave : GROTTO.enter);
}

/** The dome's inner surface height over (x, z), or 0 outside its footprint. */
export function ceilingY(x: number, z: number): number {
  const u = (x - DOME.x) / DOME.rx;
  const w = (z - DOME.z) / DOME.rz;
  const q = 1 - u * u - w * w;
  return q <= 0 ? 0 : DOME.y + DOME.ry * Math.sqrt(q);
}

/** A rock: an ellipsoid boulder or a downward cone (stalactite), centre (or root), semi-axes (or radius and length), yaw. */
export interface Rock { kind: 'boulder' | 'stalactite'; x: number; y: number; z: number; sx: number; sy: number; sz: number; yaw: number }

/** The jamb stacks either side of the mouth and the lintel over it, straddling the wall (y is each boulder's centre). */
function mouthRocks(out: Rock[]): void {
  const z = GROTTO.wallZ - GROTTO.thick / 2;
  const [x0, x1] = GROTTO.mouth;
  const stack: readonly (readonly [number, number, number])[] = [[0.45, 0.42, 0.5], [1.25, 0.4, 0.45], [1.95, 0.38, 0.4], [2.55, 0.36, 0.36]];
  for (const [side, x] of [[-1, x0 + 0.05], [1, x1 - 0.05]] as const) {
    for (const [y, sx, sy] of stack) out.push({ kind: 'boulder', x: x - side * 0.02, y, z, sx, sy, sz: 0.42, yaw: side * 0.4 + y });
  }
  out.push({ kind: 'boulder', x: x0 + 0.35, y: 3.0, z, sx: 0.55, sy: 0.42, sz: 0.44, yaw: 0.3 });
  out.push({ kind: 'boulder', x: (x0 + x1) / 2, y: 3.1, z, sx: 0.5, sy: 0.45, sz: 0.46, yaw: 1.2 });
  out.push({ kind: 'boulder', x: x1 - 0.35, y: 2.98, z, sx: 0.55, sy: 0.43, sz: 0.44, yaw: 2.1 });
  // The wall's cut ends under the coping, buried in a rock either side that rises a little over the wall top.
  out.push({ kind: 'boulder', x: x0 - 0.05, y: 3.08, z, sx: 0.36, sy: 0.34, sz: 0.4, yaw: 0.8 });
  out.push({ kind: 'boulder', x: x1 + 0.05, y: 3.05, z, sx: 0.36, sy: 0.32, sz: 0.4, yaw: 2.6 });
}

/** Pebble clusters on the floor (x, z, pebbles), each on a patch of moss (gl/grotto.ts), clear of the game's lane. */
export const PEBBLES: readonly (readonly [number, number, number])[] = [[31.05, -7.55, 9], [35.95, -11.25, 8], [30.95, -10.45, 7], [36.25, -7.95, 5]];

/** A boulder or two and a spill of pebbles in each cluster (the low tier half the pebbles), and pebbles round the puddle. */
function floorRocks(out: Rock[], low: boolean, seed: number): void {
  const rand = rng(seed);
  const stone = (x: number, z: number, s: number): void => {
    out.push({ kind: 'boulder', x, y: s * 0.3, z, sx: s, sy: s * 0.75, sz: s * 0.9, yaw: rand() * 6 });
  };
  for (const [x, z, count] of PEBBLES) {
    stone(x, z, 0.2 + rand() * 0.14);
    stone(x + 0.3 - rand() * 0.6, z + 0.25 - rand() * 0.5, 0.1 + rand() * 0.08);
    for (let i = 0; i < (low ? count >> 1 : count); i++) {
      const a = rand() * Math.PI * 2;
      const d = 0.22 + rand() * 0.3;
      stone(x + Math.cos(a) * d, z + Math.sin(a) * d, 0.035 + rand() * 0.05);
    }
  }
  const p = GROTTO.puddle;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + rand() * 0.4;
    const s = 0.05 + rand() * 0.05;
    out.push({ kind: 'boulder', x: p.x + Math.cos(a) * (p.r + s * 0.4), y: s * 0.3, z: p.z + Math.sin(a) * (p.r * 0.8 + s * 0.4), sx: s, sy: s * 0.7, sz: s, yaw: rand() * 6 });
  }
  // Scree fallen from the walls, strewn round the open floor short of the dome's foot, clear of the game's goal.
  const a = GROTTO.arch;
  for (let i = 0; i < (low ? SCREE >> 2 : SCREE); i++) {
    const phi = Math.PI * (0.35 + 1.3 * rand());
    const k = 0.6 + 0.2 * rand();
    const s = 0.03 + rand() * 0.06;
    const x = DOME.x + DOME.rx * k * Math.sin(phi);
    const z = DOME.z + DOME.rz * k * Math.cos(phi);
    if (Math.hypot(x - a.x, z - a.z) > 1) stone(x, z, s);
  }
}
const SCREE = 28;

/**
 * The game's goal: two standing stones of two pieces each either side of the lane. No lintel: seen from the mouth a
 * stone across them read as a black slab on legs.
 */
function archRocks(out: Rock[]): void {
  ARCH_POSTS.forEach(([x, z], i) => {
    const yaw = GROTTO.arch.yaw + i;
    out.push({ kind: 'boulder', x, y: 0.12, z, sx: POST_R + 0.03, sy: 0.15, sz: POST_R + 0.02, yaw });
    out.push({ kind: 'boulder', x, y: 0.38, z, sx: POST_R, sy: 0.15, sz: POST_R * 0.9, yaw: yaw + 2 });
  });
}

/**
 * Stalactites: root (x, z), the length that shows under the dome and the radius there, from a few long ones cutting in
 * from the top of the frame to slivers, clear of the visitor's head over the chamber and of the opening (their roots
 * would show through it). The low tier keeps the first half.
 */
const STALACTITES: readonly (readonly [number, number, number, number])[] = [
  [32, -7.4, 1.2, 0.2], [35.1, -7.6, 1.1, 0.18], [34.6, -8, 0.75, 0.13], [31.2, -11, 0.55, 0.12], [33, -10.6, 0.55, 0.1],
  [36, -10.8, 0.4, 0.1], [34.9, -12.2, 0.45, 0.1], [32.4, -8, 0.5, 0.09], [34.2, -10.9, 0.35, 0.07], [30.8, -8.4, 0.4, 0.08],
  [36.3, -8.6, 0.3, 0.06], [33.9, -9.6, 0.2, 0.05],
];
/**
 * Each stalactite runs on this far up behind the shell, so its root never floats under a mass pushed out over it, but
 * never past `ROOF` (m), under the wall's coping, where the garden would see it over the wall.
 */
const ROOTED = 0.8;
const ROOF = 3.0;

/** Every rock of the grotto; the low tier keeps fewer pebbles and stalactites. */
export function grottoRocks(low: boolean): Rock[] {
  const out: Rock[] = [];
  mouthRocks(out);
  floorRocks(out, low, 7);
  const rand = rng(11);
  for (const [x, z, len, r] of STALACTITES.slice(0, low ? 7 : STALACTITES.length)) {
    const y = ceilingY(x, z);
    const top = Math.min(y + ROOTED, ROOF);
    out.push({ kind: 'stalactite', x, y: top, z, sx: (r * (top - y + len)) / len, sy: top - y + len, sz: 0, yaw: rand() * 6 });
  }
  archRocks(out);
  return out;
}
