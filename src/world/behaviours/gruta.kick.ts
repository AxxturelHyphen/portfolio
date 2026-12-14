/**
 * The grotto game's play (behaviours/gruta.ts draws it): the car's wind-up and lunge, the drag on a spring, the circle
 * contact that hands the ball its speed, the ball's roll, and whether a kick goes in. About one kick in four goes wide
 * (seeded per kick, never the first and never two in a row): the ball rolls off the lane past the arch's post and the
 * score stays. The test hook `data-kick="hit"` or `"miss"` on the game's root decides instead. No allocation per frame.
 */
import { EASE_OUT, clamp01 } from '../../core/motion.ts';

/** Metres along the lane from the ball's rest point (the arch at `arch`); sizes of the toy car and the ball. */
export const LANE = {
  arch: 1.25,
  carW: 0.62,
  ballR: 0.12,
  /** The car's centre behind the ball at rest, and how far it backs up before the lunge. */
  carRest: -0.44,
  windBack: 0.12,
} as const;

/** Push physics (m, s): the car's top speed and acceleration, its braking after the hit, the ball's bounce and rolling drag. */
const PUSH = { carV: 1.4, carAcc: 12, carBrake: 6, restitution: 0.45, drag: 1.25 } as const;

/** Seconds: the wind-up, the hold where the ball stopped, its fade, the car's way home, the intertitle, a hop, the pop. */
export const T = { wind: 0.22, hold: 1.1, fade: 0.35, back: 0.75, title: 1.9, hop: 0.28, pop: 0.45 } as const;

/** The dragged car: spring stiffness (1/s²), its top speed (m/s), how far back of rest it goes (m). */
const DRAG = { k: 90, vMax: 3, back: 0.25 } as const;

/** A wide kick's sideways metres per metre rolled (gruta.ts picks the side), clear of the arch's post; the odds before the no-repeat rule. */
const WIDE = { aim: 0.5, odds: 1 / 3 } as const;

export type Phase = 'rest' | 'wind' | 'play' | 'hold' | 'back' | 'drag';

export function createKick(reduced: () => boolean, force: () => string | undefined, goal: () => void) {
  const k = {
    phase: 'rest' as Phase,
    phaseS: 0,
    car: { s: LANE.carRest as number, v: 0, hit: false, from: 0 },
    /** `w`: sideways metres per metre rolled (0 on a kick that goes in). */
    ball: { s: 0, v: 0, k: 1, w: 0 },
    scored: false,
    /** The last kick went wide; shown until the next kick. */
    wide: false,
    kicks: 0,
    /** After a drag the car coasts and brakes instead of driving. */
    coast: false,
    to: 0,
    hopS: 0,
    titleS: 0,
    popS: 0,
    rest(): void {
      k.phase = 'rest';
      k.car.s = LANE.carRest;
      k.car.v = k.ball.s = k.ball.v = k.ball.w = k.hopS = 0;
      k.ball.k = 1;
      k.coast = false;
    },
    press(): void {
      if (k.phase !== 'rest') {
        if (!reduced()) k.hopS = T.hop;
        return;
      }
      start(reduced() ? 'play' : 'wind');
    },
    grab(): void {
      start('drag');
      k.car.v = 0;
      k.to = k.car.s;
    },
    /** The pointer's place along the lane, held to the car's reach. */
    drag(s: number): void {
      k.to = Math.min(LANE.arch - LANE.carW / 2, Math.max(LANE.carRest - DRAG.back, s));
    },
    /** A release: a drag that went nowhere is a tap (the click presses); else the car coasts on at the gesture's speed. */
    drop(): boolean {
      if (k.phase !== 'drag') return false;
      const moved = k.to !== k.car.from;
      k.phase = moved ? 'play' : 'rest';
      k.phaseS = 0;
      k.coast = moved;
      return moved;
    },
    step,
  };

  function start(p: Phase): void {
    k.phase = p;
    k.phaseS = 0;
    k.car.hit = k.scored = false;
    k.car.from = k.car.s;
  }

  /** At first contact: in or wide, by the hook, else by a hash of the kick's number. */
  function aim(): void {
    const f = force();
    const n = ++k.kicks;
    const r = (Math.sin(n * 12.9898) * 43758.5453) % 1;
    const wide = f === 'miss' || (f !== 'hit' && n > 1 && !k.wide && Math.abs(r) < WIDE.odds);
    k.ball.w = wide ? WIDE.aim : 0;
    k.wide = wide;
  }

  function step(dt: number): void {
    k.phaseS += dt;
    if (k.hopS > 0) k.hopS = Math.max(0, k.hopS - dt);
    if (k.titleS > 0) k.titleS = Math.max(0, k.titleS - dt);
    if (k.popS > 0) k.popS = Math.max(0, k.popS - dt);
    const { car, ball } = k;
    if (k.phase === 'wind') {
      car.s = LANE.carRest - LANE.windBack * EASE_OUT(clamp01(k.phaseS / T.wind));
      if (k.phaseS >= T.wind) {
        k.phase = 'play';
        k.phaseS = 0;
      }
    } else if (k.phase === 'play' || k.phase === 'drag') {
      if (k.phase === 'drag') {
        // The car's weight: a critically damped spring toward the pointer, or straight there under reduced motion.
        const h = Math.min(dt, 0.05);
        const was = car.s;
        if (reduced()) car.s = k.to;
        else car.s += (car.v += (DRAG.k * (k.to - car.s) - 2 * Math.sqrt(DRAG.k) * car.v) * h) * h;
        car.v = Math.min(DRAG.vMax, Math.max(-DRAG.vMax, h > 0 ? (car.s - was) / h : 0));
      } else {
        car.v = car.hit || k.coast ? Math.max(0, car.v - PUSH.carBrake * dt) : Math.min(PUSH.carV, car.v + PUSH.carAcc * dt);
        car.s += car.v * dt;
      }
      // Circle contact along the lane: the car's nose meets the ball and hands it its speed with a bounce.
      if (ball.s - car.s - LANE.carW / 2 - LANE.ballR <= 0) {
        ball.s = car.s + LANE.carW / 2 + LANE.ballR;
        if (car.v > ball.v) ball.v = car.v * (1 + PUSH.restitution);
        if (!car.hit) aim();
        car.hit = true;
      }
      const before = ball.s;
      ball.v = Math.max(0, ball.v - PUSH.drag * dt);
      ball.s += ball.v * dt;
      if (!k.scored && before < LANE.arch && ball.s >= LANE.arch) {
        k.scored = true;
        k.titleS = T.title;
        if (!k.wide) {
          k.popS = T.pop;
          goal();
        }
      }
      if (k.phase === 'play' && (car.hit || k.coast) && car.v === 0 && ball.v === 0) {
        // A drag that never touched the ball just drives the car home.
        k.phase = car.hit ? 'hold' : 'back';
        k.phaseS = 0;
        car.from = car.s;
      }
    } else if (k.phase === 'hold') {
      ball.k = clamp01((T.hold - k.phaseS) / T.fade);
      if (k.phaseS >= T.hold) {
        k.phase = 'back';
        k.phaseS = 0;
        car.from = car.s;
        ball.s = ball.w = 0;
      }
    } else if (k.phase === 'back') {
      const e = clamp01(k.phaseS / T.back);
      car.s = car.from + (LANE.carRest - car.from) * e * e * (3 - 2 * e);
      // The new ball grows with a little overshoot once the car has cleared its spot.
      // (A drag that never touched the ball left it in place, whole.)
      const g = clamp01((e - 0.35) / 0.65);
      if (car.hit) ball.k = g * (1 + 0.18 * Math.sin(Math.PI * g));
      if (e >= 1) k.rest();
    }
  }

  return k;
}
