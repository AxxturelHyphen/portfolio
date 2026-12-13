/**
 * The Estanque's mandala sundial under free roam (PORTFOLIO_SPEC.md section 3, item 5): drives the phenakistoscope disc
 * set in the face of the sundial stone (gl/dial.ts draws it, warmed with the garden), worked by the prop slot that
 * names the bed's `sundial` procedural. While that slot is focused (the visitor walks up to it, hovers or taps it, or
 * tabs to its button) the disc spins up; past the strobe's speed its turn stops and the loop plays in place
 * (gl/shaders/dial.frag.glsl).
 * When the focus leaves it eases down to the still mandala. Reduced motion and frozen time keep the still frame and
 * never turn it. The slot's button carries data-dial: 'still', 'turning' or 'loop'. No allocation per frame.
 */
import type { Clock } from '../types.ts';
import { follow } from '../core/motion.ts';
import type { StreamBedCtx } from './bed.ts';
import { SUNDIAL_DIAL } from './solids.ts';

/**
 * Easing up and down (s, exponential) and the drag that brings it to rest (speed per second), the loop's frames per
 * second at full speed, the speeds over which the strobe locks, and the turn (sectors per second) over which the
 * frames' ring smears to its most.
 */
export const DIAL = { upS: 0.6, downS: 0.8, drag: 0.08, rate: 10, lock: [0.55, 0.95], smearRate: [1.5, 5], smear: 0.55 } as const;
const FRAMES = 12;

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export interface Sundial { readonly busy: boolean; update(c: Clock): void; dispose(): void }

export function createSundial(ctx: StreamBedCtx): Sundial | null {
  const slot = ctx.scene.slots.find((s) => s.kind === 'prop' && s.ref === 'sundial');
  if (ctx.mode !== 'roam' || slot === undefined || !ctx.scene.procedural.some((p) => p.type === 'sundial')) return null;
  const id = `${ctx.scene.id}/${slot.id}`;
  const selector = `#proxies [data-slot="${id}"]`;
  let speed = 0;
  let on = false;
  // A bed built again picks the disc up where it was left.
  let turn = SUNDIAL_DIAL.x;
  let phase = SUNDIAL_DIAL.y;
  let state = 'still';
  let shown = '';
  const off = ctx.onDom(() => {
    if (state === shown) return;
    const el = document.querySelector<HTMLElement>(selector);
    if (el === null) return;
    el.dataset.dial = state;
    shown = state;
  });

  return {
    get busy() {
      return on || speed > 0;
    },
    update(c) {
      const s = ctx.machine.state;
      const still = s.reduced || c.frozen;
      on = !still && s.mode === 'garden' && s.phase === 'focus' && s.slot === id;
      // Easing down, a little steady drag ends the follower's long tail: the disc comes to rest in a few seconds.
      speed = still ? 0 : Math.max(0, follow(speed, on ? 1 : 0, on ? DIAL.upS : DIAL.downS, c.dt) - (on ? 0 : DIAL.drag * c.dt));
      const lock = smooth(DIAL.lock[0], DIAL.lock[1], speed);
      const step = speed * DIAL.rate;
      turn = (turn + step * (1 - lock) * c.dt) % FRAMES;
      phase = (phase + step * lock * c.dt) % FRAMES;
      SUNDIAL_DIAL.set(turn, phase, DIAL.smear * smooth(DIAL.smearRate[0], DIAL.smearRate[1], step * (1 - lock)), 0);
      state = speed === 0 ? 'still' : lock > 0.99 ? 'loop' : 'turning';
    },
    dispose() {
      off();
    },
  };
}
