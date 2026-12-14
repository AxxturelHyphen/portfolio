/**
 * Grotto behaviour (spec §16, ARCH 2.6 BedModule): the easter egg. A toy copy of the Coupé waits behind a dandelion
 * seed-ball on the grotto floor, a small stone arch (world/grotto.ts GROTTO.arch) stands down the lane. One real
 * <button data-gruta-target> ring over the ball (click, tap, Enter or Space) makes the car back up, lunge and push the
 * ball; the ball rolls (gruta.kick.ts) through the arch: a silent-film intertitle ("Goal!"), the moth circles and the
 * counter on the arch goes up (localStorage, try/catch). Now and then the kick goes wide: the ball rolls past the post,
 * the card says so and the counter stays. A press while a push plays makes the car hop, so no input goes unanswered.
 * The ring is a painted marker shown on hover, on focus and until the first goal; the counter shows from the first goal.
 * The car can also be dragged (mouse or touch) from the ring or a handle over the car, both in #proxies, so the canvas
 * never sees that drag and nothing steers or orbits: the car follows the pointer along the lane on a spring (straight
 * there under reduced motion), pushes the ball on contact, and a release lets it coast on at the gesture's speed; a
 * tap pushes like the ring. Then the ball fades out where it stopped and a new one grows at the ring while the car
 * reverses home. The car and the ball are two quads of the bed's own actors (no extra draw).
 * Nothing here is modal and nothing listens outside its own nodes, so opening or closing a project is never blocked.
 * The nodes are in the document only while the grotto is entered (its update runs only then). Every DOM write happens
 * in stage 'dom'. No allocation per frame.
 */
import type { BedBehaviour, Clock, QuadParams, ScreenPt, State } from '../../types.ts';
import type { StreamBedCtx } from '../bed.ts';
import { GROTTO } from '../grotto.ts';
import { QUAD_FLAG, packPhase } from '../quadflags.ts';
import { LANE, T, createKick } from './gruta.kick.ts';
import './gruta.css';

const STORE_KEY = 'jardin.gruta.goals';

/** The ring's size on screen: the ball's size times this, held between the bounds (px), and its element's base size. */
const RING = { k: 2.2, min: 56, max: 112, base: 64 } as const;
/** The counter's foot never rises above this (px from the top): its tag stays below the top tags and the round's tag. */
const SCORE_TOP = 100;
const HOP_M = 0.06;
/** The car's handle on screen (px), and how far the wheels sink into the floor's grit (m) so the car sits. */
const GRIP = { min: 56, max: 160, sink: 0.012 } as const;
/**
 * The toy car's card turn: square enough to the lens to read as a car, its nose (the sprite's left) leading left and a
 * little away, along the lane's sideways share; the car only ever moves a few centimetres, so the slide never shows.
 */
const CAR_FACING = -0.3;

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

  // The lane on the ground: forward f (toward the arch), the ball's rest point p0; a wide ball drifts along (-fz, fx),
  // the side away from the deep-link stand, so the visitor's doll never hides it.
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
  const kick = createKick(() => machine.state.reduced, () => wrap.dataset['kick'], () => {
    goals++;
    writeGoals(goals);
    moth.celebrate();
  });
  const { car, ball } = kick;
  /** The pointer held on the ring or the car: its id, its start, the lane's screen px per metre; a drag swallows its click. */
  const grab = { id: -1, x: 0, y: 0, s: 0, dx: 0, dy: 0, dragged: false };
  let enteredFrame = -1;
  const shown = { title: false, busy: false, pop: false, off: false, goals: -1, wide: false };
  const ptRing: ScreenPt = { x: 0, y: 0, scale: 0, visible: false };
  const ptScore: ScreenPt = { x: 0, y: 0, scale: 0, visible: false };
  const ptAhead: ScreenPt = { x: 0, y: 0, scale: 0, visible: false };
  const ptCar: ScreenPt = { x: 0, y: 0, scale: 0, visible: false };

  function label(): void {
    target.setAttribute('aria-label', say('gruta.push'));
    score.setAttribute('aria-label', say('gruta.score'));
    shown.goals = -1;
  }
  label();

  const press = (e: MouseEvent): void => {
    // A keyboard click (detail 0) always presses; a pointer's click after a drag is the drag's own end.
    if (e.detail === 0 || !grab.dragged) kick.press();
  };

  const onGrab = (e: PointerEvent): void => {
    grab.dragged = false;
    if (kick.phase !== 'rest' || grab.id !== -1 || e.button !== 0 || !(e.target instanceof HTMLElement)) return;
    grab.dx = ptAhead.x - ptRing.x;
    grab.dy = ptAhead.y - ptRing.y;
    if (grab.dx * grab.dx + grab.dy * grab.dy < 1) return; // the lane points at the lens: no way to read a drag
    e.target.setPointerCapture(e.pointerId);
    grab.id = e.pointerId;
    grab.x = e.clientX;
    grab.y = e.clientY;
    kick.grab();
    grab.s = car.s;
  };
  const onDrag = (e: PointerEvent): void => {
    if (e.pointerId !== grab.id) return;
    kick.drag(grab.s + ((e.clientX - grab.x) * grab.dx + (e.clientY - grab.y) * grab.dy) / (grab.dx * grab.dx + grab.dy * grab.dy));
  };
  const onDrop = (e: PointerEvent): void => {
    if (e.pointerId !== grab.id) return;
    grab.id = -1;
    grab.dragged = kick.drop();
  };
  // Only the ring and the handle take pointers (the root and the tags let them through), so the root hears both.
  const ac = new AbortController();
  const opts = { signal: ac.signal };
  wrap.addEventListener('click', press, opts);
  wrap.addEventListener('pointerdown', onGrab, opts);
  wrap.addEventListener('pointermove', onDrag, opts);
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) wrap.addEventListener(end, onDrop, opts);

  function write(): void {
    let n = 0;
    if (carRect !== undefined) {
      const hop = kick.hopS > 0 ? HOP_M * Math.sin((Math.PI * kick.hopS) / T.hop) : 0;
      qCar.x = p0x + fx * car.s;
      qCar.y = hop - GRIP.sink;
      qCar.z = p0z + fz * car.s;
      actors.set(n++, qCar);
    }
    if (ballRect !== undefined) {
      const r = LANE.ballR * ball.k;
      const side = ball.w * ball.s;
      qBall.x = p0x + fx * ball.s - fz * side;
      qBall.z = p0z + fz * ball.s + fx * side;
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
    gripMover.move(Math.round(ptCar.x), Math.round(ptCar.y), Math.min(GRIP.max, Math.max(GRIP.min, ptCar.scale * LANE.carW)) / RING.base);
    const off = !ptRing.visible;
    const busy = kick.phase !== 'rest';
    const show = kick.titleS > 0;
    const pop = kick.popS > 0;
    if (off !== shown.off) {
      target.toggleAttribute('data-off', (shown.off = off));
      grip.toggleAttribute('data-off', off);
    }
    if (busy !== shown.busy) target.toggleAttribute('data-busy', (shown.busy = busy));
    if (show !== shown.title) title.toggleAttribute('data-on', (shown.title = show));
    if (pop !== shown.pop) score.toggleAttribute('data-pop', (shown.pop = pop));
    if (shown.goals !== goals || shown.wide !== kick.wide) {
      shown.goals = goals;
      shown.wide = kick.wide;
      score.textContent = String(goals);
      tally.textContent = `${say('gruta.score')} ${goals}`;
      word.textContent = say(kick.wide ? 'gruta.wide' : 'gruta.goal');
      wrap.toggleAttribute('data-scored', goals > 0);
    }
  }
  const offDom = ctx.onDom(paint);

  return {
    /** Keeps the loop awake (the mobile idle pause) until the push, the card and the pop have played out. */
    get busy() {
      return kick.phase !== 'rest' || kick.hopS > 0 || kick.titleS > 0 || kick.popS > 0;
    },
    update(c: Clock) {
      // Coming back in finds the game at rest, whatever was playing when the visitor left.
      if (enteredFrame !== c.frame - 1 && kick.phase !== 'rest') {
        kick.rest();
        write();
      }
      enteredFrame = c.frame;
      const moving = kick.phase !== 'rest' || kick.hopS > 0;
      kick.step(c.dt);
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
      ac.abort();
      wrap.remove();
      actors.count = 0;
    },
  };
}
