/**
 * The moth (ARCH 2.8, spec §16). Canvas only: no DOM node, no hit area, so it never blocks input.
 * On the rail it is flight and wing logic (pos and wing are what a writer reads); flight and wings move every frame.
 * Under free roam (roam()) it guides the visitor's lantern toward the grotto and visits the flowers (moth.roam.ts),
 * flutters on an erratic path (moth.flutter.ts) and is drawn as two hinged wing cards (moth.draw.ts) cut from its
 * own plate (moth.plate.ts).
 */
import type { Clock, InstanceWriter, LightRig, Machine, Moth, ScreenPt, SlotView, SpriteRect, State } from '../types.ts';
import { INTRO, MOTH, clamp01, follow } from '../core/motion.ts';
import type { GardenRig } from './camera.ts';
import { createMothDraw } from './moth.draw.ts';
import { flutterAt, restWings } from './moth.flutter.ts';
import { createMothRoam, type MothRoam, type MothScene } from './moth.roam.ts';

type MothMode = Moth['mode'];

/** Flight geometry (fractions of the view height, radians). */
const PATH = {
  leadX: -0.6,
  leadY: 0.8,
  fleeX: -0.75,
  fleeY: 0.6,
  circleR: 0.08,
  circleRadPerS: 3.2,
  stillEps: 1e-3,
  landLift: 0.02,
} as const;

/** Creature timings not in core/motion.ts yet (requested there). */
const TIMING = { circleS: 2 } as const;

/** The roll into a turn under free roam: radians per m/s of sideways speed, the most it rolls, its follow time (s). */
const BANK = { perMS: 0.35, max: 0.5, tauS: 0.15 } as const;

/** Free roam: how fast the path's wander and the wings ease from one phase to the next (s), so no phase change jumps. */
const EASE_S = 0.5;

export interface GardenMoth extends Moth {
  /** World x, y, z and wing openness 0..1. */
  readonly pos: Float32Array;
  /** 0 hidden (before the intro reaches it), 1 shown. */
  readonly alpha: number;
  /** Free roam: the moth guides the lantern at `flame` toward `home` (the grotto's mouth, world x, y, z). */
  roam(flame: Float32Array, home: Float32Array): void;
  /** Free roam: the batch and the moth plate to draw the wings with. */
  attach(writer: InstanceWriter, rect: SpriteRect): void;
}

export function createMoth(rig: GardenRig): GardenMoth {
  const pos = new Float32Array(4);
  const target = new Float32Array(3);
  const lastLight = new Float32Array(3);
  const centre = new Float32Array(3);
  const pt: ScreenPt = { x: 0, y: 0, scale: 0, visible: false };
  const cur: ScreenPt = { x: 0, y: 0, scale: 0, visible: false };
  let mode: MothMode = 'intro';
  let alpha = 0;
  let placed = false;
  let stillS = 0;
  let celebrateS = 0;
  let angle = 0;
  let flight: MothRoam | null = null;
  const scene: MothScene = { reduced: false, open: false, yaw: 0, inGrotto: false, slots: [] };
  let wander = 0;
  let rest = 0;
  const draw = createMothDraw();
  const flutter = new Float32Array(4);
  let bank = 0;
  let lastX = 0;

  function nearestProject(slots: readonly SlotView[], x: number, y: number): SlotView | null {
    let best: SlotView | null = null;
    let bestD = Infinity;
    for (let i = 0; i < slots.length; i++) {
      const v = slots[i]!;
      if (v.kind !== 'project') continue;
      const d = (v.world[0] - x) * (v.world[0] - x) + (v.world[1] - y) * (v.world[1] - y);
      if (d < bestD) {
        bestD = d;
        best = v;
      }
    }
    return best;
  }

  function choose(s: State, ch: Machine['ch'], light: LightRig, slots: readonly SlotView[], viewH: number): MothMode {
    const lx = light.cursor[0]!;
    const ly = light.cursor[1]!;
    const lz = light.cursor[2]!;
    if (celebrateS > 0) {
      target[0] = centre[0]! + Math.cos(angle) * PATH.circleR * viewH;
      target[1] = centre[1]! + Math.sin(angle) * PATH.circleR * viewH;
      target[2] = centre[2]!;
      return 'circle';
    }
    if (s.phase === 'intro') {
      target[0] = lx;
      target[1] = ly;
      target[2] = lz;
      return 'intro';
    }
    const land = nearestProject(slots, lx, ly);
    if (s.reduced) {
      target[0] = land === null ? lx : land.world[0];
      target[1] = land === null ? ly : land.world[1] + PATH.landLift * viewH;
      target[2] = land === null ? lz : land.world[2];
      return 'rest';
    }
    if (ch.open.value > 0.001 || ch.open.target > 0) {
      target[0] = rig.pose.x + PATH.fleeX * viewH * (rig.width / rig.height);
      target[1] = rig.pose.y + PATH.fleeY * viewH;
      target[2] = lz;
      return 'flee';
    }
    if (land !== null && stillS >= MOTH.landAfterS && (s.phase === 'bed' || s.phase === 'focus')) {
      target[0] = land.world[0];
      target[1] = land.world[1] + PATH.landLift * viewH;
      target[2] = land.world[2];
      return 'land';
    }
    target[0] = lx + PATH.leadX * MOTH.lead * viewH;
    target[1] = ly + PATH.leadY * MOTH.lead * viewH;
    target[2] = lz;
    return 'follow';
  }

  /** Keeps the moth outside MOTH.avoidPx of the light on screen (lazy distance, never on the pointer). */
  function avoidPointer(light: LightRig): void {
    rig.project(light.cursor[0]!, light.cursor[1]!, light.cursor[2]!, pt);
    rig.project(pos[0]!, pos[1]!, pos[2]!, cur);
    const dx = cur.x - pt.x;
    const dy = cur.y - pt.y;
    const d = Math.hypot(dx, dy);
    if (d >= MOTH.avoidPx || cur.scale <= 0) return;
    const push = (MOTH.avoidPx - d) / cur.scale;
    const ux = d > 1e-3 ? dx / d : PATH.leadX;
    const uy = d > 1e-3 ? dy / d : -PATH.leadY;
    pos[0] = pos[0]! + ux * push;
    pos[1] = pos[1]! - uy * push;
  }

  /** Rail wings, every frame: a beat in flight, a slow open and close at rest. */
  function stepWings(c: Clock): void {
    flutterAt(c.t, 0, mode === 'land' || mode === 'rest', flutter);
    pos[3] = flutter[3]!;
  }

  /** Free roam: phase, flight centre, flutter and bank, then the wing cards. */
  function roamStep(c: Clock, s: State, open: boolean, slots: readonly SlotView[], f: MothRoam): void {
    scene.reduced = s.reduced;
    scene.open = open;
    scene.yaw = rig.pose.yaw;
    scene.inGrotto = s.bed === 'gruta';
    scene.slots = slots;
    f.step(c, scene);
    mode = f.mode;
    const t = f.target;
    const first = !placed;
    const snap = first || c.frozen || s.reduced;
    const resting = mode === 'land' || s.reduced ? 1 : 0;
    wander = snap ? f.wander : follow(wander, f.wander, EASE_S, c.dt);
    rest = snap ? resting : follow(rest, resting, EASE_S, c.dt);
    if (snap) {
      pos[0] = t[0]!;
      pos[1] = t[1]!;
      pos[2] = t[2]!;
      placed = true;
    } else {
      pos[0] = follow(pos[0]!, t[0]!, f.tauS, c.dt);
      pos[1] = follow(pos[1]!, t[1]!, f.tauS, c.dt);
      pos[2] = follow(pos[2]!, t[2]!, f.tauS, c.dt);
    }
    flutterAt(c.t, wander, s.reduced, flutter);
    const wing = flutter[3]! + (restWings(c.t) - flutter[3]!) * rest;
    const x = pos[0]! + flutter[0]!;
    const still = first || c.frozen || s.reduced || c.dt <= 0;
    const lean = still ? 0 : Math.max(-BANK.max, Math.min(BANK.max, (-(x - lastX) / c.dt) * BANK.perMS));
    bank = still ? 0 : follow(bank, lean, BANK.tauS, c.dt);
    lastX = x;
    pos[3] = wing;
    draw.write(x, pos[1]! + flutter[1]!, pos[2]! + flutter[2]!, wing, bank, alpha);
  }

  return {
    pos,
    get mode() { return mode; },
    get alpha() { return alpha; },
    roam(flame, home) {
      flight = createMothRoam(flame, home);
    },
    attach(writer, rect) {
      draw.attach(writer, rect);
    },
    celebrate() {
      flight?.celebrate();
      celebrateS = TIMING.circleS;
      centre[0] = pos[0]!;
      centre[1] = pos[1]!;
      centre[2] = pos[2]!;
    },
    update(c, s, ch, light, slots) {
      const dt = c.dt;
      const viewH = rig.viewHeightAt(light.cursor[2]!);
      const lx = light.cursor[0]!;
      const ly = light.cursor[1]!;
      const still = Math.abs(lx - lastLight[0]!) + Math.abs(ly - lastLight[1]!) < PATH.stillEps * viewH;
      /** Frozen time (`?t`, the test API): timers and the circling angle come from c.t, never from accumulated dt. */
      stillS = !still ? 0 : c.frozen ? Math.max(stillS + dt, MOTH.landAfterS) : stillS + dt;
      lastLight[0] = lx;
      lastLight[1] = ly;
      celebrateS = c.frozen ? 0 : Math.max(0, celebrateS - dt);
      angle = c.frozen ? PATH.circleRadPerS * c.t : angle + PATH.circleRadPerS * dt;
      const introAt = INTRO.moth[0] / INTRO.totalS;
      alpha = s.phase === 'intro' ? clamp01((ch.intro.value - introAt) / (1 - introAt)) : 1;
      if (flight !== null) {
        roamStep(c, s, ch.open.value > 0.001 || ch.open.target > 0, slots, flight);
        return;
      }

      mode = choose(s, ch, light, slots, viewH);

      if (!placed || c.frozen) {
        pos[0] = target[0]!;
        pos[1] = target[1]!;
        pos[2] = target[2]!;
        placed = true;
      } else {
        pos[0] = follow(pos[0]!, target[0]!, MOTH.tauS, dt);
        pos[1] = follow(pos[1]!, target[1]!, MOTH.tauS, dt);
        pos[2] = follow(pos[2]!, target[2]!, MOTH.tauS, dt);
      }
      if (mode === 'follow' || mode === 'land') avoidPointer(light);
      stepWings(c);
    },
  };
}
