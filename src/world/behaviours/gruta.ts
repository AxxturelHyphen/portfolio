/**
 * Grotto behaviour (spec §16, ARCH 2.6 BedModule): the easter egg. A toy copy of the Coupé waits behind a dandelion
 * seed-ball on the grotto floor, a small stone arch (world/grotto.ts GROTTO.arch) stands down the lane. One real
 * <button data-gruta-target> ring over the ball (click, tap, Enter or Space) makes the car back up, lunge and push the
 * ball; the ball rolls (2D circle contact along the lane, then friction) through the arch: a silent-film intertitle
 * ("Goal!"), the moth circles and the counter on the arch goes up (localStorage, try/catch). A press while a push plays
 * makes the car hop, so no input goes unanswered. The car can also be dragged (mouse or touch) by a handle over it in
 * #proxies, so the canvas never sees that drag and nothing steers or orbits: the car follows the pointer along the lane
 * on a spring (straight there under reduced motion), pushes the ball on contact, and a release lets it coast on at the
 * gesture's speed; a tap on it pushes like the ring. Then the ball fades out where it stopped and a new one grows at the
 * ring while the car reverses home. The car and the ball are two quads of the bed's own actors (no extra draw).
 * Nothing here is modal and nothing listens outside its own nodes, so opening or closing a project is never blocked.
 * The nodes are in the document only while the grotto is entered (its update runs only then). Every DOM write happens
 * in stage 'dom'. No allocation per frame.
 */
import type { BedBehaviour, Clock, QuadParams, ScreenPt, State } from '../../types.ts';
import { EASE_OUT, clamp01 } from '../../core/motion.ts';
import type { StreamBedCtx } from '../bed.ts';
import { GROTTO } from '../grotto.ts';
import { QUAD_FLAG, packPhase } from '../quadflags.ts';
import './gruta.css';

const STORE_KEY = 'jardin.gruta.goals';

/** Metres along the lane from the ball's rest point (the arch at `arch`); sizes of the toy car and the ball. */
const LANE = {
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
const T = { wind: 0.22, hold: 1.1, fade: 0.35, back: 0.75, title: 1.9, hop: 0.28, pop: 0.45 } as const;

/** The ring's size on screen: the ball's size times this, held between the bounds (px), and its element's base size. */
const RING = { k: 2.2, min: 56, max: 112, base: 64 } as const;
/** The counter's foot never rises above this (px from the top): its tag stays below the top tags and the round's tag. */
const SCORE_TOP = 100;
const HOP_M = 0.06;
/** The dragged car: spring stiffness (1/s²), its top speed held and let go (m/s), how far back of rest it goes (m), handle px. */
const DRAG = { k: 90, vMax: 3, back: 0.25, min: 56, max: 160 } as const;
/**
 * The toy car's card turn: square enough to the lens to read as a car, its nose (the sprite's left) leading left and a
 * little away, along the lane's sideways share; the car only ever moves a few centimetres, so the slide never shows.
 */
const CAR_FACING = -0.3;

type Phase = 'rest' | 'wind' | 'play' | 'hold' | 'back' | 'drag';

function readGoals(): number {
  try {
    const n = Number(window.localStorage.getItem(STORE_KEY) ?? '0');
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  } catch {
    return 0;
  }
}

function writeGoals(n: number): void {
  try {
    window.localStorage.setItem(STORE_KEY, String(n));
  } catch {
    // storage blocked or full: the counter lives on in memory for this visit
  }
}

export default function gruta(ctx: StreamBedCtx): BedBehaviour {
  const found = document.getElementById('proxies');
  if (found === null) return {};
  const root: HTMLElement = found;
  const { machine, rig, moth, actors, sprites } = ctx;
  const say = (key: string): string => ctx.content.strings[machine.state.lang][key] ?? '[FILL]';

  // The lane on the ground: forward f (toward the arch) and the ball's rest point p0.
  const { arch } = GROTTO;
  const fx = Math.cos(arch.yaw);
  const fz = -Math.sin(arch.yaw);
  const p0x = arch.x - fx * LANE.arch;
  const p0z = arch.z - fz * LANE.arch;

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string): HTMLElementTagNameMap[K] => {
    const e = document.createElement(tag);
    e.className = cls;
    return e;
  };
  const wrap = el('div', 'gr');
  wrap.dataset['gruta'] = '';
  const target = el('button', 'gr-ring');
  target.type = 'button';
  target.dataset['grutaTarget'] = '';
  const score = el('output', 'gr-score');
  score.dataset['grutaScore'] = '';
  score.setAttribute('aria-live', 'polite');
  const title = el('div', 'gr-card');
  title.dataset['grutaTitle'] = '';
  title.setAttribute('aria-hidden', 'true');
  const word = el('p', 'gr-word');
  const tally = el('p', 'gr-tally');
  title.append(word, tally);
  const grip = el('div', 'gr-car');
  grip.dataset['grutaCar'] = '';
  grip.setAttribute('aria-hidden', 'true'); // the ring is the accessible control; the grip is the pointer's extra
  wrap.append(grip, target, score, title);
  const gripMover = ctx.createMover(grip);
  const ringMover = ctx.createMover(target);
  const scoreMover = ctx.createMover(score);

  // Quads: the toy car (pivot at its wheels) and the seed head of the ball, square to the lens.
  const carRect = sprites['gr/car'];
  const ballRect = sprites['gr/ball'];
  const quad = (flags: number): QuadParams => ({ x: 0, y: 0, z: 0, rot: 0, w: 0, h: 0, px: 0.5, py: 0.5, uv: [0, 0, 0, 0], sway: 0,
    phase: packPhase(0, flags), lift: 0, facing: CAR_FACING, tint: [1, 1, 1, 1] });
  const qCar = quad(QUAD_FLAG.fade);
  const qBall = quad(QUAD_FLAG.noLean | QUAD_FLAG.noShadow | QUAD_FLAG.fade);
  if (carRect !== undefined) {
    qCar.uv = carRect.uv;
    qCar.w = LANE.carW;
    qCar.h = (LANE.carW * carRect.size[1]) / carRect.size[0];
    qCar.px = carRect.pivot[0];
    qCar.py = carRect.pivot[1];
  }
  if (ballRect !== undefined) {
    // The sprite is the seed head on its stem: keep the head, the band 12 to 53 percent down from its top.
    const [u0, v0, u1, v1] = ballRect.uv;
    qBall.uv = [u0, v1 - (v1 - v0) * 0.53, u1, v1 - (v1 - v0) * 0.12];
    qBall.facing = 0;
  }

  let goals = readGoals();
  let phase: Phase = 'rest';
  let phaseS = 0;
  const car = { s: LANE.carRest as number, v: 0, hit: false, from: 0 };
  const ball = { s: 0, v: 0, k: 1 };
  let scored = false;
  /** After a drag the car coasts and brakes instead of driving; the grab's start, the lane's screen px per metre. */
  let coast = false;
  const grab = { id: -1, x: 0, y: 0, s: 0, to: 0, dx: 0, dy: 0 };
  let hopS = 0;
  let titleS = 0;
  let popS = 0;
  let enteredFrame = -1;
  const shown = { title: false, busy: false, pop: false, off: false, goals: -1 };
  const ptRing: ScreenPt = { x: 0, y: 0, scale: 0, visible: false };
  const ptScore: ScreenPt = { x: 0, y: 0, scale: 0, visible: false };
  const ptAhead: ScreenPt = { x: 0, y: 0, scale: 0, visible: false };
  const ptCar: ScreenPt = { x: 0, y: 0, scale: 0, visible: false };

  function label(): void {
    target.setAttribute('aria-label', say('gruta.push'));
    score.setAttribute('aria-label', say('gruta.score'));
    word.textContent = say('gruta.goal');
    shown.goals = -1;
  }
  label();

  function rest(): void {
    phase = 'rest';
    car.s = LANE.carRest;
    car.v = 0;
    ball.s = 0;
    ball.v = 0;
    ball.k = 1;
    hopS = 0;
    coast = false;
    write();
  }

  const press = (): void => {
    if (phase !== 'rest') {
      if (!machine.state.reduced) hopS = T.hop;
      return;
    }
    phase = machine.state.reduced ? 'play' : 'wind';
    phaseS = 0;
    car.hit = false;
    scored = false;
  };
  target.addEventListener('click', press);

  const onGrab = (e: PointerEvent): void => {
    if (phase !== 'rest' || grab.id !== -1) {
      press();
      return;
    }
    grab.dx = ptAhead.x - ptRing.x;
    grab.dy = ptAhead.y - ptRing.y;
    if (grab.dx * grab.dx + grab.dy * grab.dy < 1) return; // the lane points at the lens: no way to read a drag
    grip.setPointerCapture(e.pointerId);
    grab.id = e.pointerId;
    grab.x = e.clientX;
    grab.y = e.clientY;
    grab.s = grab.to = car.s;
    phase = 'drag';
    car.v = 0;
    car.hit = false;
    scored = false;
  };
  const onDrag = (e: PointerEvent): void => {
    if (e.pointerId !== grab.id) return;
    const t = grab.s + ((e.clientX - grab.x) * grab.dx + (e.clientY - grab.y) * grab.dy) / (grab.dx * grab.dx + grab.dy * grab.dy);
    grab.to = Math.min(LANE.arch - LANE.carW / 2, Math.max(LANE.carRest - DRAG.back, t));
  };
  const onDrop = (e: PointerEvent): void => {
    if (e.pointerId !== grab.id) return;
    grab.id = -1;
    if (phase !== 'drag') return;
    if (grab.to === grab.s) {
      phase = 'rest';
      press();
      return;
    }
    phase = 'play';
    phaseS = 0;
    coast = true;
  };
  grip.addEventListener('pointerdown', onGrab);
  grip.addEventListener('pointermove', onDrag);
  grip.addEventListener('pointerup', onDrop);
  grip.addEventListener('pointercancel', onDrop);
  grip.addEventListener('lostpointercapture', onDrop);

  function goal(): void {
    scored = true;
    goals++;
    writeGoals(goals);
    titleS = T.title;
    popS = T.pop;
    moth.celebrate();
  }

  function step(dt: number): void {
    phaseS += dt;
    if (hopS > 0) hopS = Math.max(0, hopS - dt);
    if (titleS > 0) titleS = Math.max(0, titleS - dt);
    if (popS > 0) popS = Math.max(0, popS - dt);
    if (phase === 'wind') {
      car.s = LANE.carRest - LANE.windBack * EASE_OUT(clamp01(phaseS / T.wind));
      if (phaseS >= T.wind) {
        phase = 'play';
        phaseS = 0;
      }
    } else if (phase === 'play' || phase === 'drag') {
      if (phase === 'drag') {
        // The car's weight: a critically damped spring toward the pointer, or straight there under reduced motion.
        const h = Math.min(dt, 0.05);
        const was = car.s;
        if (machine.state.reduced) car.s = grab.to;
        else car.s += (car.v += (DRAG.k * (grab.to - car.s) - 2 * Math.sqrt(DRAG.k) * car.v) * h) * h;
        car.v = Math.min(DRAG.vMax, Math.max(-DRAG.vMax, h > 0 ? (car.s - was) / h : 0));
      } else {
        car.v = car.hit || coast ? Math.max(0, car.v - PUSH.carBrake * dt) : Math.min(PUSH.carV, car.v + PUSH.carAcc * dt);
        car.s += car.v * dt;
      }
      // Circle contact along the lane: the car's nose meets the ball and hands it its speed with a bounce.
      const gap = ball.s - car.s - LANE.carW / 2 - LANE.ballR;
      if (gap <= 0) {
        ball.s = car.s + LANE.carW / 2 + LANE.ballR;
        if (car.v > ball.v) ball.v = car.v * (1 + PUSH.restitution);
        car.hit = true;
      }
      const before = ball.s;
      ball.v = Math.max(0, ball.v - PUSH.drag * dt);
      ball.s += ball.v * dt;
      if (!scored && before < LANE.arch && ball.s >= LANE.arch) goal();
      if (phase === 'play' && (car.hit || coast) && car.v === 0 && ball.v === 0) {
        // A drag that never touched the ball just drives the car home.
        phase = car.hit ? 'hold' : 'back';
        phaseS = 0;
        car.from = car.s;
      }
    } else if (phase === 'hold') {
      ball.k = clamp01((T.hold - phaseS) / T.fade);
      if (phaseS >= T.hold) {
        phase = 'back';
        phaseS = 0;
        car.from = car.s;
        ball.s = 0;
      }
    } else if (phase === 'back') {
      const k = clamp01(phaseS / T.back);
      const e = k * k * (3 - 2 * k);
      car.s = car.from + (LANE.carRest - car.from) * e;
      // The new ball grows with a little overshoot once the car has cleared its spot.
      // (A drag that never touched the ball left it in place, whole.)
      const g = clamp01((k - 0.35) / 0.65);
      if (car.hit) ball.k = g * (1 + 0.18 * Math.sin(Math.PI * g));
      if (k >= 1) rest();
    }
  }

  function write(): void {
    let n = 0;
    if (carRect !== undefined) {
      const hop = hopS > 0 ? HOP_M * Math.sin((Math.PI * hopS) / T.hop) : 0;
      qCar.x = p0x + fx * car.s;
      qCar.y = hop;
      qCar.z = p0z + fz * car.s;
      actors.set(n++, qCar);
    }
    if (ballRect !== undefined) {
      const r = LANE.ballR * ball.k;
      qBall.x = p0x + fx * ball.s;
      qBall.z = p0z + fz * ball.s;
      qBall.y = r;
      qBall.w = qBall.h = r * 2.1;
      // The head turns with the lane's sideways share (anticlockwise as it rolls left).
      qBall.rot = (-fx * ball.s) / LANE.ballR;
      actors.set(n++, qBall);
    }
    actors.count = n;
    actors.commit(0, n);
  }
  write();

  /** Stage 'dom': mount or unmount on entering or leaving, then the ring, the counter and the card, only on change. */
  function paint(c: Clock): void {
    const entered = enteredFrame === c.frame;
    if (entered !== wrap.isConnected) {
      if (entered) root.append(wrap);
      else wrap.remove();
      ringMover.reset();
      scoreMover.reset();
      gripMover.reset();
    }
    if (!entered) return;
    const px = Math.min(RING.max, Math.max(RING.min, ptRing.scale * LANE.ballR * 2 * RING.k));
    ringMover.move(Math.round(ptRing.x), Math.round(ptRing.y), px / RING.base);
    scoreMover.move(Math.round(ptScore.x), Math.round(Math.max(SCORE_TOP, ptScore.y)), 1);
    gripMover.move(Math.round(ptCar.x), Math.round(ptCar.y), Math.min(DRAG.max, Math.max(DRAG.min, ptCar.scale * LANE.carW)) / RING.base);
    const off = !ptRing.visible;
    const busy = phase !== 'rest';
    const show = titleS > 0;
    const pop = popS > 0;
    if (off !== shown.off) {
      target.toggleAttribute('data-off', (shown.off = off));
      grip.toggleAttribute('data-off', off);
    }
    if (busy !== shown.busy) target.toggleAttribute('data-busy', (shown.busy = busy));
    if (show !== shown.title) title.toggleAttribute('data-on', (shown.title = show));
    if (pop !== shown.pop) score.toggleAttribute('data-pop', (shown.pop = pop));
    if (shown.goals !== goals) {
      shown.goals = goals;
      score.textContent = String(goals);
      tally.textContent = `${say('gruta.score')} ${goals}`;
    }
  }
  const offDom = ctx.onDom(paint);

  return {
    /** Keeps the loop awake (the mobile idle pause) until the push, the card and the pop have played out. */
    get busy() {
      return phase !== 'rest' || hopS > 0 || titleS > 0 || popS > 0;
    },
    update(c: Clock) {
      // Coming back in finds the game at rest, whatever was playing when the visitor left.
      if (enteredFrame !== c.frame - 1 && phase !== 'rest') rest();
      enteredFrame = c.frame;
      const moving = phase !== 'rest' || hopS > 0;
      step(c.dt);
      if (moving) write();
      rig.project(p0x, LANE.ballR, p0z, ptRing);
      rig.project(arch.x, 0.72, arch.z, ptScore);
      rig.project(p0x + fx, LANE.ballR, p0z + fz, ptAhead);
      rig.project(p0x + fx * car.s, qCar.h * 0.5, p0z + fz * car.s, ptCar);
    },
    onState(s: State, prev: State) {
      if (s.lang !== prev.lang) label();
    },
    dispose() {
      offDom();
      target.removeEventListener('click', press);
      grip.removeEventListener('pointerdown', onGrab);
      grip.removeEventListener('pointermove', onDrag);
      grip.removeEventListener('pointerup', onDrop);
      grip.removeEventListener('pointercancel', onDrop);
      grip.removeEventListener('lostpointercapture', onDrop);
      wrap.remove();
      actors.count = 0;
    },
  };
}
