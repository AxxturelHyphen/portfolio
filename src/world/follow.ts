/**
 * The follow camera of free roam (cook/ROAM_PLAN.md section 3): a fixed yaw looking along -z at the back wall, a
 * framing per aspect, a critically damped follower on the visitor, and clamps so the frame stays inside the closed
 * garden. The end walls let the view centre on the visitor near both ends: the clamp only keeps the sky that shows over
 * an end wall near the horizon, and the frame from looking past the front corners. The orbit (world/orbit.ts) turns the
 * clamped pose about the visitor and brings it nearer or farther. Pure math on caller-owned objects: no allocation per
 * frame.
 */
import garden from '../../content/garden.json' with { type: 'json' };
import { APPROACH_FIT, FOLLOW, FOLLOW_FRAMINGS, NEAR_FRAMINGS, springStep, type FollowFraming, type NearFraming, type SpringState } from '../core/motion.ts';
import { terrainY } from '../core/terrain.ts';
import type { BedId } from '../types.ts';
import { DEG, type EnclosureData } from './layout.ts';
import { catLeash, type Leash } from './pet.leash.ts';
import type { RigPose } from './rail.ts';

/**
 * What the follow camera may show: the end wall planes (x) and their height, the back wall and front kerb lines (z) and the ground's
 * south limit for the bottom of the frame (z, a little inside the kerb so the kerb only ever shows as a sliver).
 */
export interface ViewLimits { minX: number; maxX: number; endH: number; back: number; front: number; maxZ: number }

/** What the follow camera may show inside the closed garden (cook/ROAM_ART.md section 3). */
export function viewLimitsOf(e: EnclosureData, wallZ: number): ViewLimits {
  return { minX: e.x[0], maxX: e.x[1], endH: e.endH, back: wallZ, front: e.front, maxZ: e.viewMaxZ };
}

/**
 * Sky may show over an end wall only this far below the horizon (degrees): over a near wall the sky would reach down
 * beside the visitor and read as the edge of the world, over a far one it is the same band as over the back wall.
 */
export const SIDE_SKY_DEG = 9;
const SIDE_SAMPLES = 64;
/**
 * The most of any row of the frame an end wall may fill: a near wall seen at a grazing angle is magnified stone. Portrait
 * frames are narrow, so they allow more.
 */
export const WALL_SHARE = { landscape: 0.18, portrait: 0.25 } as const;
/** The visitor keeps at least this share of the width from either edge before a near wall may grow past its share. */
const KEEP = 0.22;
const SHARE_GRID = { cols: 32, rows: 18, steps: 12, far: 20 } as const;

/** The follow framing for one aspect: camera height and back offset (m), pitch (radians), vertical fov (degrees), the
 * moon's place as a share of the screen height from the top and the camera's x offset from the visitor (m). */
export interface Framing { up: number; back: number; pitch: number; fov: number; aspect: number; moonAt: number; dx: number }

/** Below this width / height the follow camera uses its portrait framing (the rail's own threshold). */
export const PORTRAIT_ASPECT = 0.8;
/** Below this width / height the beds' phone framings shape the portrait one; a portrait tablet keeps it plain. */
const PHONE_ASPECT = 0.6;
/** Portrait puts the visitor lower than FOLLOW.at: less bare ground in front of it, more of the bed behind. */
export const PORTRAIT_AT = 0.645;

/** A framing's parameters (a NearFraming, mutable): what the walking and near framings blend in frame code. */
export interface FramingParams { up: number; downDeg: number; fov: number; moonAt: number; at: number; dx: number }

/** Writes into out the framing of p at aspect: the visitor's ground point at p.at of the screen height from the top. */
function framingOf(p: Readonly<FramingParams>, aspect: number, out: Framing): Framing {
  const below = Math.atan((2 * p.at - 1) * Math.tan((p.fov * DEG) / 2));
  out.aspect = aspect;
  out.up = p.up;
  out.back = p.up / Math.tan(p.downDeg * DEG + below);
  out.pitch = -p.downDeg * DEG;
  out.fov = p.fov;
  out.moonAt = p.moonAt;
  out.dx = p.dx;
  return out;
}

/**
 * One bed's composition of the walking framing at its anchor: the camera's x offset from the visitor (m), its distance
 * (times the framing's) and extra pitch down (degrees); the visitor keeps its height on screen.
 */
export interface BedFraming { readonly dx: number; readonly dist: number; readonly tilt: number }

/**
 * Each bed's walking framing, blended between anchors as the visitor walks (shapeAt below), chosen by the composition
 * rule of tests/unit/world/compose.spec.ts: on a phone the default view holds the bed's subject whole, every sign,
 * slot, prop and creature either whole or wholly out of frame, no plant under the plan corner and the figure at least
 * 13 percent of the height (La Puerta's gates stand too near the west end wall to pull back for); on landscape only the Salida moves, so the coral tree's crown
 * stands whole under the top tags. The grotto has its own camera. While the cat is tied to the visitor (world/pet.leash.ts)
 * the follower drops the x offset: the cat trails a step or two behind and to one side (pet.follow.ts), which a phone
 * frame holds only with the visitor in the middle, so its button is always on screen.
 */
export const BED_FRAMINGS: Readonly<Record<'phone' | 'landscape', Partial<Record<BedId, BedFraming>>>> = {
  phone: {
    puerta: { dx: 0, dist: 1, tilt: 0 },
    rosaleda: { dx: 0.85, dist: 1.12, tilt: -13 },
    estanque: { dx: 0.9, dist: 1, tilt: 3 },
    semillero: { dx: -0.2, dist: 1.08, tilt: -12 },
    salida: { dx: -0.4, dist: 1, tilt: -2 },
  },
  landscape: {
    semillero: { dx: 0, dist: 1, tilt: 0 },
    salida: { dx: 0, dist: 1.15, tilt: -7 },
  },
};

/**
 * A phone's row of top tags reaches this far down (px, 58 measured, plus a gap); the moon's disc is this wide (degrees,
 * radius, halo edge included) and keeps this much sky (degrees) over the back wall when it hangs under the tags.
 */
export const PHONE_SKY = { tagsPx: 66, moonDeg: 1.45, gapDeg: 0.3 } as const;

/** Each bed's framing at its anchor, by x: phone and landscape. */
const bedsAlong = (side: Partial<Record<BedId, BedFraming>>): [number, BedFraming][] =>
  (Object.entries(side) as [BedId, BedFraming][]).map(([b, f]): [number, BedFraming] => [garden.anchors[b], f]).sort((a, b) => a[0] - b[0]);
const ALONG = { phone: bedsAlong(BED_FRAMINGS.phone), landscape: bedsAlong(BED_FRAMINGS.landscape) } as const;

/**
 * Shapes the parameters in out for a visitor at x (only the x offset when `offsetOnly`): the bed framings either side,
 * blended linearly between their anchors (held past the first and last), so a walk eases from one bed's composition
 * into the next and a small move changes it a little.
 */
function shapeAt(x: number, along: readonly [number, BedFraming][], out: FramingParams, offsetOnly: boolean): void {
  let i = 0;
  while (i < along.length - 2 && x > along[i + 1]![0]) i++;
  const lo = along[i]!;
  const hi = along[i + 1] ?? lo;
  const x0 = lo[0];
  const a = lo[1];
  const x1 = hi[0];
  const b = hi[1];
  const t = x1 > x0 ? Math.min(1, Math.max(0, (x - x0) / (x1 - x0))) : 0;
  out.dx = a.dx + (b.dx - a.dx) * t;
  if (offsetOnly) return;
  // The eye keeps its line to the visitor's ground point (so the visitor its place on screen), `dist` times as long.
  const below = Math.atan((2 * out.at - 1) * Math.tan((out.fov * DEG) / 2));
  const reach = (out.up / Math.sin(out.downDeg * DEG + below)) * (a.dist + (b.dist - a.dist) * t);
  out.downDeg += a.tilt + (b.tilt - a.tilt) * t;
  out.up = reach * Math.sin(out.downDeg * DEG + below);
}

/**
 * Landscape: FOLLOW_FRAMINGS[name] (FOLLOW.framing by default); portrait: the phone framing. The back offset puts the
 * visitor's ground point at FOLLOW.at (PORTRAIT_AT on portrait) of the screen height from the top.
 */
export function framingFor(aspect: number, out: Framing, name = FOLLOW.framing): Framing {
  const portrait = aspect < PORTRAIT_ASPECT;
  return framingOf({ ...(portrait ? FOLLOW_FRAMINGS.phone : FOLLOW_FRAMINGS[name]), at: portrait ? PORTRAIT_AT : FOLLOW.at, dx: 0 }, aspect, out);
}

/**
 * The parameters of the walking (near false) or near framing for an aspect; with the visitor's x, the walking one takes
 * the beds' framings there, and the near one keeps their x offset (the approach slides from it).
 */
export function paramsFor(aspect: number, near: boolean, out: FramingParams, x = NaN): FramingParams {
  const portrait = aspect < PORTRAIT_ASPECT;
  const f: NearFraming | FollowFraming = near ? (portrait ? NEAR_FRAMINGS.phone : NEAR_FRAMINGS.landscape) : portrait ? FOLLOW_FRAMINGS.phone : FOLLOW_FRAMINGS[FOLLOW.framing];
  out.up = f.up;
  out.downDeg = f.downDeg;
  out.fov = f.fov;
  out.moonAt = f.moonAt;
  out.at = 'at' in f ? f.at : portrait ? PORTRAIT_AT : FOLLOW.at;
  out.dx = 0;
  const along = aspect < PHONE_ASPECT ? ALONG.phone : portrait ? null : ALONG.landscape;
  if (along !== null && !Number.isNaN(x)) shapeAt(x, along, out, near);
  return out;
}

/**
 * Writes into out the framing k of the way from walking to near. `mix` holds the blended parameters (caller-owned,
 * so frame code allocates nothing).
 */
export function blendFraming(aspect: number, k: number, walk: Readonly<FramingParams>, near: Readonly<FramingParams>, mix: FramingParams, out: Framing): Framing {
  mix.up = walk.up + (near.up - walk.up) * k;
  mix.downDeg = walk.downDeg + (near.downDeg - walk.downDeg) * k;
  mix.fov = walk.fov + (near.fov - walk.fov) * k;
  mix.moonAt = walk.moonAt + (near.moonAt - walk.moonAt) * k;
  mix.at = walk.at + (near.at - walk.at) * k;
  mix.dx = walk.dx + (near.dx - walk.dx) * k;
  return framingOf(mix, aspect, out);
}

/** Elevation of the moon (degrees) that hangs it at the framing's moonAt of the screen height, over the wall. */
export function moonElevation(f: Framing): number {
  return (f.pitch + Math.atan((1 - 2 * f.moonAt) * Math.tan((f.fov * DEG) / 2))) / DEG;
}

/**
 * How far the camera keeps from an end wall plane (m) so that no ray on the side edge of the frame passes over the
 * wall steeper than SIDE_SKY_DEG below the horizon.
 */
export function sideReach(f: Framing, endH: number): number {
  const t = Math.tan((f.fov * DEG) / 2);
  const cp = Math.cos(f.pitch);
  const sp = Math.sin(f.pitch);
  const lateral = f.aspect * t;
  const steep = Math.tan(SIDE_SKY_DEG * DEG);
  let reach = 0;
  for (let i = 0; i <= SIDE_SAMPLES; i++) {
    const s = -1 + (2 * i) / SIDE_SAMPLES;
    const dy = s * t * cp + sp;
    const dz = s * t * sp - cp;
    if (-dy <= steep * Math.hypot(lateral, dz)) continue;
    reach = Math.max(reach, ((f.up - endH) * lateral) / -dy);
  }
  return reach;
}

/** The widest share of a frame row that an end wall at lateral distance l (m) fills, camera at z. */
export function wallShare(f: Framing, l: number, z: number, lim: ViewLimits): number {
  const t = Math.tan((f.fov * DEG) / 2);
  const cp = Math.cos(f.pitch);
  const sp = Math.sin(f.pitch);
  let most = 0;
  for (let j = 0; j <= SHARE_GRID.rows; j++) {
    const s = -1 + (2 * j) / SHARE_GRID.rows;
    const dy = s * t * cp + sp;
    const dz = s * t * sp - cp;
    let hits = 0;
    for (let i = 0; i < SHARE_GRID.cols; i++) {
      const dx = -f.aspect * t * (1 - (i + 0.5) / SHARE_GRID.cols);
      const tw = l / -dx;
      const y = f.up + dy * tw;
      const wz = z + dz * tw;
      if ((dy >= 0 || tw < f.up / -dy) && y <= lim.endH && wz >= lim.back && wz <= lim.front) hits++;
    }
    most = Math.max(most, hits / (2 * SHARE_GRID.cols));
  }
  return most;
}

/** The nearest lateral distance (m) to an end wall at which it fills no more than WALL_SHARE of any row. */
function shareReach(f: Framing, z: number, lim: ViewLimits, from: number): number {
  const limit = f.aspect >= PORTRAIT_ASPECT ? WALL_SHARE.landscape : WALL_SHARE.portrait;
  if (wallShare(f, from, z, lim) <= limit) return from;
  let lo = from;
  let hi: number = SHARE_GRID.far;
  for (let k = 0; k < SHARE_GRID.steps; k++) {
    const mid = (lo + hi) / 2;
    if (wallShare(f, mid, z, lim) <= limit) hi = mid;
    else lo = mid;
  }
  return hi;
}

/**
 * The follow pose for a target point on the ground, clamped inside the view limits. The camera centres on lookX (the
 * target's own x by default) only as far as the target keeps to the middle band of the width. Writes into out.
 */
export function followPose(px: number, pz: number, f: Framing, lim: ViewLimits, out: RigPose, lookX = px): RigPose {
  const t = Math.tan((f.fov * DEG) / 2);
  const cp = Math.cos(f.pitch);
  const sp = Math.sin(f.pitch);
  const by = -t * cp + sp;
  const bz = -t * sp - cp;
  let z = pz + f.back;
  if (by < 0) z = Math.min(z, lim.maxZ - (f.up / -by) * bz);
  // South of the kerb line, the bottom corner rays (the widest per metre forward) must cross it between the end walls.
  const front = z > lim.front ? (f.aspect * t * (z - lim.front)) / -bz : 0;
  const hard = Math.max(sideReach(f, lim.endH), front);
  const soft = shareReach(f, z, lim, hard);
  // The wall share gives way before the visitor leaves the middle KEEP band of the width; the outside never does.
  const keep = (1 - 2 * KEEP) * (z - pz) * cp * f.aspect * t + (1 - 2 * KEEP) * -f.up * sp * f.aspect * t;
  const lo = Math.max(lim.minX + hard, Math.min(lim.minX + soft, px + keep));
  const hi = Math.min(lim.maxX - hard, Math.max(lim.maxX - soft, px - keep));
  const want = Math.min(px + keep, Math.max(px - keep, lookX + f.dx));
  out.x = lo > hi ? (lim.minX + lim.maxX) / 2 : Math.min(hi, Math.max(lo, want));
  out.y = f.up;
  out.z = z;
  out.pitch = f.pitch;
  out.yaw = 0;
  out.fov = f.fov;
  return out;
}

/** An orbited camera keeps this far (m) inside the end wall planes. */
const WALL_GAP = 0.6;

/**
 * Turns the follow pose by yaw (radians) about the visitor's ground point (px, pz), so the visitor keeps its place on
 * screen, and keeps the camera inside the end walls. Writes into pose.
 */
export function orbitPose(pose: RigPose, px: number, pz: number, yaw: number, lim: ViewLimits): RigPose {
  if (yaw === 0) return pose;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const ox = pose.x - px;
  const oz = pose.z - pz;
  pose.x = Math.min(lim.maxX - WALL_GAP, Math.max(lim.minX + WALL_GAP, px + ox * c - oz * s));
  pose.z = pz + ox * s + oz * c;
  pose.yaw = yaw;
  return pose;
}

/** What the follower reads of the orbit each step: yaw (radians) and zoom (distance divisor). */
export interface OrbitView { readonly yaw: number; readonly zoom: number }

const REST: OrbitView = { yaw: 0, zoom: 1 };

export interface Follower {
  /** The camera pose the rig mixes in place of the rail walk (same object every frame). */
  readonly pose: Readonly<RigPose>;
  /** The framing in use: walking, near or between (same object; changes on resize and with the approach). */
  readonly framing: Readonly<Framing>;
  resize(w: number, h: number): void;
  /**
   * Follows the visitor at (x, z), rising with the ground under it (core/terrain.ts: slabs and the raised bank); snap
   * lands at once (first frame, frozen time, reduced motion). k (0..1) blends the walking framing toward the near one,
   * sliding the camera k of `shift` metres along x (world/fit.ts chooses both).
   */
  step(x: number, z: number, dt: number, snap: boolean, k?: number, shift?: number): void;
}

const blankParams = (): FramingParams => ({ up: 0, downDeg: 0, fov: 0, moonAt: 0, at: 0, dx: 0 });

/**
 * On a phone's layout (narrower than APPROACH_FIT.narrowPx, w x h px) lowers the framing's moon under the row of top
 * tags (PHONE_SKY), as far as it still hangs whole over the back wall seen from the pose (a short screen may leave it
 * touching the tags).
 */
export function lowerMoon(f: Framing, p: Readonly<RigPose>, lim: ViewLimits, w: number, h: number): void {
  if (w >= APPROACH_FIT.narrowPx) return;
  const t = Math.tan((f.fov * DEG) / 2);
  const floor = PHONE_SKY.tagsPx / Math.max(1, h) + Math.tan(PHONE_SKY.moonDeg * DEG) / (2 * t);
  const wall = Math.atan2(lim.endH - p.y, p.z - lim.back) + (PHONE_SKY.moonDeg + PHONE_SKY.gapDeg) * DEG;
  f.moonAt = Math.max(f.moonAt, Math.min(floor, (1 - Math.tan(wall - f.pitch) / t) / 2));
}

export function createFollower(lim: ViewLimits, orbit: OrbitView = REST, leash: Leash = catLeash): Follower {
  const framing: Framing = { up: 0, back: 0, pitch: 0, fov: 0, aspect: 16 / 9, moonAt: 0, dx: 0 };
  const pose: RigPose = { x: 0, y: 0, z: 0, pitch: 0, yaw: 0, fov: 0 };
  const fx: SpringState = { x: 0, v: 0 };
  const fz: SpringState = { x: 0, v: 0 };
  /** The share of the bed's x offset kept: 1 free, 0 while the cat is tied. */
  const offset: SpringState = { x: 1, v: 0 };
  const walk = blankParams();
  const near = blankParams();
  const mix = blankParams();
  const omega = 1 / FOLLOW.tauS;
  let first = true;
  let kNow = 0;
  let viewW = 16;
  let viewH = 9;

  /** The framing k of the way to near for the visitor at x. */
  function reframe(x: number, k: number): void {
    const aspect = viewW / viewH;
    paramsFor(aspect, false, walk, x);
    paramsFor(aspect, true, near, x);
    blendFraming(aspect, k, walk, near, mix, framing);
    framing.dx *= offset.x;
  }

  reframe(0, 0);

  return {
    pose,
    framing,
    resize(w, h) {
      viewW = Math.max(1, w);
      viewH = Math.max(1, h);
      reframe(fx.x, kNow);
    },
    step(x, z, dt, snap, k = 0, shift = 0) {
      if (first || snap) {
        fx.x = x;
        fz.x = z;
        fx.v = 0;
        fz.v = 0;
        offset.x = leash.on ? 0 : 1;
        offset.v = 0;
        first = false;
      } else {
        springStep(fx, x, omega, dt);
        springStep(fz, z, omega, dt);
        springStep(offset, leash.on ? 0 : 1, omega, dt);
      }
      kNow = k;
      reframe(fx.x, k);
      framing.up /= orbit.zoom;
      framing.back /= orbit.zoom;
      followPose(fx.x, fz.x, framing, lim, pose, fx.x + shift * k);
      pose.y += terrainY(fx.x, fz.x);
      lowerMoon(framing, pose, lim, viewW, viewH);
      orbitPose(pose, fx.x, fz.x, orbit.yaw, lim);
    },
  };
}
