import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import type { BedId } from '../../../src/types.ts';
import { blendFraming, followPose, lowerMoon, moonElevation, paramsFor, PHONE_SKY, viewLimitsOf, type Framing, type FramingParams } from '../../../src/world/follow.ts';
import { ITEM_DEFAULTS, type BedScene3, type Placement3 } from '../../../src/world/layout.ts';
import { builtIn } from '../../../src/world/mode.ts';
import { pathZ } from '../../../src/world/roam.ts';
import { COVER_PLANTS } from '../../../src/world/cover.ts';
import { buildGround, DRESS_KIND, DRESS_STRIDE } from '../../../src/world/ground.ts';
import { BOARD } from '../../../src/world/signboard.ts';
import { FIGURE } from '../../../src/world/doll.ts';
import type { BossDef } from '../../../src/world/boss.ts';
import { createPose, MOTIONS } from '../../../src/world/boss.motions.ts';
import { blankPose, cameraOf } from './view.ts';
import { traceLayout } from './rig.trace.ts';

// What a bed's default view shows on a screen (the composition rule of world/follow.ts BED_FRAMINGS): each important
// thing of the garden as its box on screen, and whether it stands whole in the frame, wholly out of it, or cut.

const DEG = Math.PI / 180;
const MOON_R = PHONE_SKY.moonDeg;
const read = <T>(path: string): T => JSON.parse(readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8')) as T;
const PATH_BEDS: readonly BedId[] = ['puerta', 'rosaleda', 'estanque', 'semillero', 'salida'];
export const BEDS: readonly BedId[] = PATH_BEDS;

type Sprite = { size: [number, number]; pivot: [number, number] };
const sprites = new Map<string, Sprite>();
for (const m of [...BEDS, 'shared', 'roam']) {
  for (const [id, s] of Object.entries(read<{ sprites: Record<string, Sprite> }>(`public/atlas/${m}.json`).sprites)) sprites.set(id, s);
}
const scene = (b: BedId): BedScene3 => {
  const s = read<BedScene3>(`content/beds/${b}.json`);
  return { ...s, layers: s.layers.map((l) => ({ ...l, items: l.items.map((it) => ({ ...ITEM_DEFAULTS, ...it }) as Placement3) })) };
};
export const SCENES = Object.fromEntries((['puerta', 'rosaleda', 'estanque', 'semillero', 'gruta', 'salida'] as BedId[]).map((b) => [b, scene(b)])) as Record<BedId, BedScene3>;
const BOSSES: Partial<Record<BedId, BossDef>> = {
  semillero: read<BossDef>('content/bosses/stag-beetle.json'),
  salida: read<BossDef>('content/bosses/moth-queen.json'),
};

/** A thing's corners in the world, and what it is. */
export interface Thing { what: string; bed: BedId; corners: Vector3[]; kind: 'subject' | 'sign' | 'important' | 'plant' }

/** The bed's subject: the gates, the hero rose in its pot, the peacock, the stag beetle, the moth. */
const SUBJECT: Record<BedId, readonly string[]> = {
  puerta: ['pu/pier-l', 'pu/pier-r', 'pu/leaf-l', 'pu/leaf-r'], rosaleda: ['ro/hero-a', 'sh/pot-a'], estanque: ['es/peacock'], semillero: ['boss'], gruta: [], salida: ['boss'],
};

/** Upright lawn pieces at least this tall (m) are plants the plan corner must not sit on; lower ones, and the flat leaves lying on the grass, are the ground's cover. */
const LAWN_PLANT_M = 0.3;
/** Figures on the ground that read as characters, not planting. */
const FIGURES = new Set(['es/child', 'es/cat-black', 'es/armillary']);
/** The props and creatures (solid props with a ground box, the v/ kit, figures) and the hero cards; the planting and the wall's dressing are not weighed. */
const importantItem = (it: Placement3): boolean => it.block !== undefined || it.sprite.startsWith('v/') || FIGURES.has(it.sprite) || it.size === 'hero';

function quad(x: number, y: number, z: number, w: number, h: number, px: number, py: number, yaw: number, lean: number): Vector3[] {
  const out: Vector3[] = [];
  for (const [cx, cy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
    const lx = (cx - px) * w;
    const ly = (cy - py) * h;
    out.push(new Vector3(x + lx * Math.cos(yaw), y + ly * Math.cos(lean), z - lx * Math.sin(yaw) - ly * Math.sin(lean)));
  }
  return out;
}

function itemCorners(it: Placement3): Vector3[] | null {
  const r = sprites.get(it.sprite);
  if (r === undefined) return null;
  const aspect = r.size[0] / r.size[1];
  const h = (it.h ?? (it.w !== undefined ? it.w / aspect : r.size[1])) * it.scale;
  return quad(it.x, it.y, it.z, h * aspect, h, r.pivot[0], r.pivot[1], -it.hinge * DEG, it.lean * DEG);
}

/** A boss's parts through its idle loop (world/boss.ts solve), sampled over a few seconds of its breath. */
function bossCorners(d: BossDef): Vector3[] {
  const motion = MOTIONS[d.motion]!;
  const pose = createPose(motion.roles);
  const root = sprites.get(d.parts[0]!.sprite)!;
  const metres = d.scale / root.size[1];
  const out: Vector3[] = [];
  for (let t = 0; t < 4; t += 0.4) {
    motion.idle(pose, t);
    const at = new Map<string, [number, number, number, number, number]>();
    for (const p of d.parts) {
      const r = sprites.get(p.sprite)!;
      const own = pose.parts[p.role];
      const up = p.parent === null ? undefined : at.get(p.parent);
      const base = up?.[2] ?? 0;
      const angle = base + (p.rest + (own?.angle ?? 0)) * DEG;
      const sx = own?.sx ?? 1;
      const sy = own?.sy ?? 1;
      const ox = p.offset[0] * (up?.[3] ?? 1);
      const oy = p.offset[1] * (up?.[4] ?? 1);
      const u = up === undefined ? pose.dx : up[0] + Math.cos(base) * ox - Math.sin(base) * oy;
      const v = up === undefined ? pose.dy : up[1] + Math.sin(base) * ox + Math.cos(base) * oy;
      at.set(p.role, [u, v, angle, sx, sy]);
      const w = r.size[0] * metres * sx;
      const h = r.size[1] * metres * sy;
      for (const [cx, cy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
        const lx = (cx - p.pivot[0]) * w;
        const ly = (cy - (1 - p.pivot[1])) * h;
        out.push(new Vector3(d.at[0] + u + lx * Math.cos(angle) - ly * Math.sin(angle), d.at[1] + v + lx * Math.sin(angle) + ly * Math.cos(angle), d.at[2]));
      }
    }
  }
  return out;
}

/** Every thing the composition weighs: subjects, signs, slots, the beds' one-of-a-kind cards, and the plants (for the plan corner). */
let cached: Thing[] | null = null;
export function thingsOf(): Thing[] {
  if (cached !== null) return cached;
  const out: Thing[] = [];
  cached = out;
  for (const b of BEDS) {
    const s = SCENES[b];
    const items = s.layers.flatMap((l) => l.items).filter((it) => builtIn(it, 'roam') && it.flat !== true && it.wing !== true);
    const subject: Vector3[] = [];
    for (const it of items) {
      const c = itemCorners(it);
      if (c === null || it.sprite === 'sh/board') continue;
      if (SUBJECT[b].includes(it.sprite)) subject.push(...c);
      else out.push({ what: `${b} ${it.sprite} x${it.x}`, bed: b, corners: c, kind: importantItem(it) ? 'important' : 'plant' });
    }
    const boss = BOSSES[b];
    if (boss !== undefined) subject.push(...bossCorners(boss));
    out.push({ what: `${b} subject`, bed: b, corners: subject, kind: 'subject' });
    for (const sl of s.slots) {
      if (sl.only === 'rail') continue;
      out.push({ what: `${b} slot ${sl.id}`, bed: b, corners: quad(sl.x, sl.y - sl.hit[1] / 2, sl.z, sl.hit[0], sl.hit[1], 0.5, 0, 0, 0), kind: 'important' });
    }
  }
  const lawn = buildGround(traceLayout.ground, traceLayout.order.map((b) => SCENES[b]), 'high', 'roam');
  for (let i = 0; i < lawn.dressCount; i++) {
    const [x, z, kind, , h] = lawn.dress.subarray(i * DRESS_STRIDE, i * DRESS_STRIDE + 5) as unknown as number[];
    if (kind! < DRESS_KIND.cover || h! < LAWN_PLANT_M || COVER_PLANTS[kind! - DRESS_KIND.cover]?.flat === true) continue;
    out.push({ what: `lawn plant x${x!.toFixed(1)} z${z!.toFixed(1)}`, bed: 'puerta', corners: quad(x!, 0, z!, h!, h!, 0.5, 0, 0, 0), kind: 'plant' });
  }
  for (const p of signsOf()) {
    const x0 = p.x + p.dir * BOARD.arm.from;
    const x1 = p.x + p.dir * (BOARD.lantern.at + BOARD.lantern.w / 2);
    out.push({ what: `${p.bed} sign ${p.dir < 0 ? 'back' : 'on'}`, bed: p.bed, corners: quad(Math.min(x0, x1), 0, p.z, Math.abs(x1 - x0), BOARD.post.h, 0, 0, 0, 0), kind: 'sign' });
  }
  return out;
}

/** The signposts as garden/place.ts signPostsOf stands them: each board, pointing away from its bed's rail stop; the last bed's way to the CV mirrors its way back. */
function signsOf(): { bed: BedId; x: number; z: number; dir: -1 | 1 }[] {
  const out: { bed: BedId; x: number; z: number; dir: -1 | 1 }[] = [];
  for (const b of BEDS) {
    const stop = traceLayout.rail.keys.find((k) => k.bed === b)?.x ?? traceLayout.anchors[b];
    const boards = SCENES[b].layers.flatMap((l) => l.items).filter((it) => it.sprite === 'sh/board');
    for (const it of boards) {
      const dir = it.x < stop ? -1 : 1;
      if (b === 'puerta' && dir < 0) continue;
      out.push({ bed: b, x: it.x, z: it.z, dir });
    }
    const back = out.find((p) => p.bed === b && p.dir < 0);
    if (b === 'salida' && back !== undefined && !out.some((p) => p.bed === b && p.dir > 0)) out.push({ ...back, dir: 1, x: 2 * stop - back.x });
  }
  return out;
}

const blank = (): FramingParams => ({ up: 0, downDeg: 0, fov: 0, moonAt: 0, at: 0, dx: 0 });
const limits = viewLimitsOf(traceLayout.ground.enclosure, traceLayout.ground.wall.z);

/** The default view of a bed: the visitor at its stand point on the path, the walking framing there. */
export function defaultView(b: BedId, w: number, h: number) {
  const x = traceLayout.anchors[b];
  const z = pathZ(traceLayout.ground.path.points, x);
  const walk = paramsFor(w / h, false, blank(), x);
  const f = blendFraming(w / h, 0, walk, paramsFor(w / h, true, blank(), x), blank(), {} as Framing);
  const pose = followPose(x, z, f, limits, blankPose());
  lowerMoon(f, pose, limits, w, h);
  const cam = cameraOf(pose, w / h);
  const sy = (y: number): number => ((1 - new Vector3(x, y, z).project(cam).y) / 2) * h;
  return { pose, f, cam, visitor: [x, z] as const, figure: (sy(0) - sy(FIGURE.topM * FIGURE.portraitK)) / h, moonClear: moonClear(f, pose) };
}

/** Degrees the moon's disc keeps over the back wall's top (garden/place.ts holds it at the framing's elevation). */
function moonClear(f: Framing, p: { y: number; z: number }): number {
  const wall = traceLayout.ground.wall;
  return moonElevation(f) - MOON_R - Math.atan2(wall.h - p.y, p.z - wall.z) / DEG;
}

/** A thing's box on screen (px) and its state: whole in, wholly out (or behind), or cut by an edge (`margin` px inside). */
export interface Seen { thing: Thing; x0: number; x1: number; y0: number; y1: number; state: 'in' | 'out' | 'cut' }

export function seenIn(b: BedId, w: number, h: number, margin = 2): Seen[] {
  const { cam } = defaultView(b, w, h);
  const v = new Vector3();
  return thingsOf().map((thing) => {
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    let behind = false;
    for (const c of thing.corners) {
      v.copy(c).applyMatrix4(cam.matrixWorldInverse);
      if (v.z > -0.1) behind = true;
      v.applyMatrix4(cam.projectionMatrix);
      const sx = ((v.x + 1) / 2) * w;
      const sy = ((1 - v.y) / 2) * h;
      x0 = Math.min(x0, sx);
      x1 = Math.max(x1, sx);
      y0 = Math.min(y0, sy);
      y1 = Math.max(y1, sy);
    }
    const out = behind || x1 <= 0 || x0 >= w || y1 <= 0 || y0 >= h;
    const whole = !behind && x0 >= margin && x1 <= w - margin && y0 >= margin && y1 <= h - margin;
    return { thing, x0, x1, y0, y1, state: whole ? 'in' : out ? 'out' : 'cut' };
  });
}
