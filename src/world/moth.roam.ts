/**
 * The moth under free roam, a silent guide (spec 16). It keeps a lazy pace ahead of the visitor's lantern, always a
 * little toward the grotto's mouth and never between the lens and the visitor, so following it leads to the ivy. Near
 * a project flower it leaves the lantern to hover over the bloom, and when the lantern holds still it lands there and
 * slowly opens its wings. At the ivy it flits before the curtain. While a project is open it keeps off, up and aside;
 * a goal in the grotto sends it circling the flame. Reduced motion rests it on the nearest flower of the bed (else at
 * the ivy). Frozen time decides from distances alone, as if the lantern had held still, so a still is exact.
 */
import type { Clock, Moth, SlotView } from '../types.ts';

export const MOTH_ROAM = {
  /** While it follows: the lead ahead of the flame toward the grotto, the step to the camera's right, the rise (m). */
  leadM: 0.8,
  sideM: 0.35,
  riseM: 0.35,
  /** The least share of the lead that points into the view, so it never hangs between the lens and the visitor. */
  intoView: 0.3,
  /** The ivy draws it home within nearM of the flame and lets go past farM (m, on the ground). */
  nearM: 2.6,
  farM: 3.6,
  /** Home hovers this far out from the curtain toward the walk (m). */
  homeOut: 0.4,
  /** A project flower draws it within visitM of the flame and lets go past leaveM (m, on the ground). */
  visitM: 2.2,
  leaveM: 2.8,
  /** Over the flower while it visits, on it once landed (m), a step toward the lens so the bloom never hides it. */
  hoverM: 0.22,
  landM: 0.05,
  towardLensM: 0.1,
  /** The lantern holds still (stays within stillM of where it stopped, whatever its swing) this long before the moth lands (s). */
  stillS: 1.5,
  stillM: 0.5,
  /** While a project is open: to the camera's right and up from the flame (m). */
  fleeM: [1.4, 1.1],
  /** The goal's circle round the flame: time (s), radius (m), squash in depth, angular speed (rad/s), height (m). */
  circleS: 4.5,
  circleR: 0.34,
  circleDepth: 0.7,
  circleRadPerS: 3.6,
  circleRise: 0.06,
  /** Path wander (see moth.flutter.ts) and follow time constants (s) per phase: the lag that makes it lazy. */
  wander: { follow: 0.9, visit: 0.5, land: 0, home: 1.6, flee: 0.8, circle: 0.35 },
  tauS: { follow: 0.9, visit: 0.45, land: 0.35, home: 0.7, flee: 0.4, circle: 0.18 },
} as const;

type Phase = keyof typeof MOTH_ROAM.wander;

/** The public mode for each phase (types.ts Moth['mode']). */
const MODE: Readonly<Record<Phase, Moth['mode']>> = { follow: 'follow', visit: 'follow', land: 'land', home: 'rest', flee: 'flee', circle: 'circle' };

/** What the moth reads each frame besides the clock. */
export interface MothScene {
  reduced: boolean;
  /** A project is open (or opening). */
  open: boolean;
  /** The camera's yaw (radians, positive toward +x): the view runs along (sin, -cos). */
  yaw: number;
  /** The visitor is inside the grotto: no lead and no home at the curtain. */
  inGrotto: boolean;
  /** The active bed's slots: its project flowers are where it visits and lands. */
  slots: readonly SlotView[];
}

export interface MothRoam {
  /** Where the flight centre heads this frame (world x, y, z). */
  readonly target: Float32Array;
  readonly mode: Moth['mode'];
  readonly wander: number;
  readonly tauS: number;
  /** A goal in the grotto: circle the flame now, wherever the moth is. */
  celebrate(): void;
  step(c: Clock, s: MothScene): void;
}

export function createMothRoam(flame: Float32Array, home: Float32Array): MothRoam {
  const target = new Float32Array(3);
  let phase: Phase = 'follow';
  let circleS = 0;
  let stillS = 0;
  let angle = 0;
  let stopX = flame[0]!;
  let stopZ = flame[2]!;

  /** The project flower nearest the flame on the ground, and its distance. */
  let flower: SlotView | null = null;
  function nearestFlower(slots: readonly SlotView[]): number {
    flower = null;
    let best = Infinity;
    for (const v of slots) {
      if (v.kind !== 'project') continue;
      const d = Math.hypot(v.world[0] - flame[0]!, v.world[2] - flame[2]!);
      if (d < best) {
        best = d;
        flower = v;
      }
    }
    return best;
  }

  function decide(s: MothScene): Phase {
    if (s.open) return 'flee';
    if (circleS > 0) return 'circle';
    const fromHome = Math.hypot(flame[0]! - home[0]!, flame[2]! - home[2]!);
    if (!s.inGrotto && fromHome < (phase === 'home' ? MOTH_ROAM.farM : MOTH_ROAM.nearM)) return 'home';
    const d = nearestFlower(s.slots);
    const visiting = phase === 'visit' || phase === 'land';
    if (d < (visiting ? MOTH_ROAM.leaveM : MOTH_ROAM.visitM)) return stillS >= MOTH_ROAM.stillS ? 'land' : 'visit';
    return 'follow';
  }

  function aim(s: MothScene): void {
    const fx = Math.sin(s.yaw);
    const fz = -Math.cos(s.yaw);
    if (phase === 'home') {
      target[0] = home[0]!;
      target[1] = home[1]!;
      target[2] = home[2]! + MOTH_ROAM.homeOut;
    } else if ((phase === 'visit' || phase === 'land') && flower !== null) {
      const back = MOTH_ROAM.towardLensM;
      target[0] = flower.world[0] - fx * back;
      /** On top of the flower's hit box (centred on the slot), above its tag. */
      target[1] = flower.world[1] + flower.hit[1] / 2 + (phase === 'land' ? MOTH_ROAM.landM : MOTH_ROAM.hoverM);
      target[2] = flower.world[2] - fz * back;
    } else if (phase === 'circle') {
      target[0] = flame[0]! + Math.cos(angle) * MOTH_ROAM.circleR;
      target[1] = flame[1]! + MOTH_ROAM.circleRise + 0.5 * MOTH_ROAM.circleRise * Math.sin(angle * 1.7);
      target[2] = flame[2]! + Math.sin(angle) * MOTH_ROAM.circleR * MOTH_ROAM.circleDepth;
    } else if (phase === 'flee') {
      target[0] = flame[0]! - fz * MOTH_ROAM.fleeM[0];
      target[1] = flame[1]! + MOTH_ROAM.fleeM[1];
      target[2] = flame[2]! + fx * MOTH_ROAM.fleeM[0];
    } else {
      /** Toward the mouth, with the part pointing at the lens lifted to intoView: continuous, so it never flips side. */
      const gx = home[0]! - flame[0]!;
      const gz = home[2]! - flame[2]!;
      const g = s.inGrotto ? 0 : Math.hypot(gx, gz);
      let lx = g > 1e-3 ? gx / g : fx;
      let lz = g > 1e-3 ? gz / g : fz;
      const into = MOTH_ROAM.intoView - (lx * fx + lz * fz);
      if (into > 0) {
        lx += into * fx;
        lz += into * fz;
      }
      target[0] = flame[0]! + lx * MOTH_ROAM.leadM - fz * MOTH_ROAM.sideM;
      target[1] = flame[1]! + MOTH_ROAM.riseM;
      target[2] = flame[2]! + lz * MOTH_ROAM.leadM + fx * MOTH_ROAM.sideM;
    }
  }

  return {
    target,
    get mode() { return MODE[phase]; },
    get wander() { return MOTH_ROAM.wander[phase]; },
    get tauS() { return MOTH_ROAM.tauS[phase]; },
    celebrate() {
      circleS = MOTH_ROAM.circleS;
    },
    step(c, s) {
      const moved = Math.hypot(flame[0]! - stopX, flame[2]! - stopZ) > MOTH_ROAM.stillM;
      if (moved) {
        stopX = flame[0]!;
        stopZ = flame[2]!;
      }
      if (c.frozen || s.reduced) {
        phase = 'follow';
        stillS = Infinity;
        circleS = 0;
        angle = MOTH_ROAM.circleRadPerS * c.t;
      } else {
        stillS = moved ? 0 : stillS + c.dt;
        circleS = Math.max(0, circleS - c.dt);
        angle += MOTH_ROAM.circleRadPerS * c.dt;
      }
      phase = decide(s);
      if (s.reduced && phase !== 'flee') phase = nearestFlower(s.slots) < Infinity ? 'land' : 'home';
      aim(s);
    },
  };
}
