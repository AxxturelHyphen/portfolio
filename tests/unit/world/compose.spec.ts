import { expect, test } from '@playwright/test';

import { BED_FRAMINGS, createFollower, paramsFor, PHONE_SKY, viewLimitsOf, type FramingParams } from '../../../src/world/follow.ts';
import { BEDS, defaultView, seenIn, type Seen } from './compose.ts';
import { traceLayout } from './rig.trace.ts';

// The beds' framings (world/follow.ts BED_FRAMINGS): a bed's default view on a phone holds its subject whole and cuts
// nothing weighed (signs, slots, props, creatures, hero cards: each whole in the frame or wholly out), keeps the plan
// corner off the plants and hangs the moon whole between the top tags and the wall; on desktop only the Salida moves,
// so its coral tree stands whole under the tags. A walk eases from one bed's framing into the next.

/** Tall phones, the ones the table is set for; shorter ones (375 x 667) keep the moon over the wall but may cut a prop. */
const PHONES = [[390, 844], [360, 800], [412, 915]] as const;
/** The bottom of a phone's row of top tags (px, measured) and the plan corner (px, ui/styles/plan.css). */
const TAGS_PX = 58;
const CORNER = { w: 128, h: 90 } as const;
/** La Puerta's gates are 4.7 m wide, 3.5 m off the west end wall: pulling back to hold them whole on a phone shows past
 * that wall or pushes the visitor out of its middle band (enclosure.spec.ts), so the phone holds the doorway and the
 * visitor and lets the outer posts go. */
const SUBJECT_CUT_OK = new Set(['puerta']);
/** The figure keeps the portrait floor of phone.spec.ts where a bed pulls the camera back to hold its subject. */
const FIGURE_MIN = 0.13;

const DEG = Math.PI / 180;
const under = (s: Seen, h: number): number =>
  (Math.max(0, Math.min(s.x1, CORNER.w) - Math.max(s.x0, 0)) * Math.max(0, Math.min(s.y1, h) - Math.max(s.y0, h - CORNER.h)))
  / Math.max(1, (s.x1 - s.x0) * (s.y1 - s.y0));

test('on a phone each bed\'s default view holds its subject whole and cuts nothing weighed, clear of the plan corner', () => {
  const faults: string[] = [];
  for (const [w, h] of PHONES) {
    for (const b of BEDS) {
      const seen = seenIn(b, w, h);
      for (const s of seen) {
        const mine = s.thing.kind === 'subject' && s.thing.bed === b;
        if (mine && s.state !== 'in' && !SUBJECT_CUT_OK.has(b)) faults.push(`${w}x${h} ${b}: its subject is ${s.state}`);
        if (!mine && s.thing.kind !== 'plant' && s.state === 'cut') faults.push(`${w}x${h} ${b}: ${s.thing.what} cut by the frame`);
        if (s.thing.kind !== 'sign' && s.state !== 'out' && under(s, h) > 0.2) faults.push(`${w}x${h} ${b}: ${s.thing.what} under the plan corner`);
      }
      const v = defaultView(b, w, h);
      expect(v.figure, `${w}x${h} ${b}: the figure's share of the height`).toBeGreaterThanOrEqual(FIGURE_MIN);
    }
  }
  expect(faults, faults.join('\n')).toEqual([]);
});

test('on a phone the moon hangs whole over the wall and under the row of top tags at every default view', () => {
  for (const [w, h] of [...PHONES, [375, 667], [320, 568]] as const) {
    for (const b of BEDS) {
      const v = defaultView(b, w, h);
      expect(v.moonClear, `${w}x${h} ${b}: degrees of sky under the moon`).toBeGreaterThan(0.2);
      if (h < 700) continue;
      const rPx = (h / 2) * (Math.tan(PHONE_SKY.moonDeg * DEG) / Math.tan((v.f.fov * DEG) / 2));
      expect(v.f.moonAt * h - rPx, `${w}x${h} ${b}: the moon's top under the tags`).toBeGreaterThan(TAGS_PX);
    }
  }
});

test('on desktop only the Salida moves: its coral tree stands whole under the tag row and nothing weighed is cut', () => {
  const [w, h] = [1920, 1080];
  const seen = seenIn('salida', w, h);
  const tree = seen.find((s) => s.thing.what.includes('sa/trunk'))!;
  expect(tree.state).toBe('in');
  expect(tree.y0, 'the crown under the tags (59 px)').toBeGreaterThan(64);
  expect(seen.filter((s) => s.thing.kind !== 'plant' && s.state === 'cut').map((s) => s.thing.what)).toEqual([]);
  const blank = (): FramingParams => ({ up: 0, downDeg: 0, fov: 0, moonAt: 0, at: 0, dx: 0 });
  for (const b of BEDS.filter((x) => traceLayout.anchors[x] <= traceLayout.anchors.semillero)) {
    expect(paramsFor(w / h, false, blank(), traceLayout.anchors[b]), b).toEqual(paramsFor(w / h, false, blank()));
  }
  expect(Object.keys(BED_FRAMINGS.landscape).sort()).toEqual(['salida', 'semillero']);
});

test('the framing eases as the visitor walks: a 5 cm step never jumps the camera, at either aspect', () => {
  const limits = viewLimitsOf(traceLayout.ground.enclosure, traceLayout.ground.wall.z);
  for (const [w, h] of [[390, 844], [1920, 1080]] as const) {
    const f = createFollower(limits);
    f.resize(w, h);
    let last = { x: NaN, y: NaN, z: NaN, pitch: NaN };
    let most = 0;
    for (let x = -2.5; x <= 45.5; x += 0.05) {
      f.step(x, 0, 1 / 60, true);
      if (!Number.isNaN(last.x)) most = Math.max(most, Math.hypot(f.pose.x - last.x, f.pose.y - last.y, f.pose.z - last.z), Math.abs(f.pose.pitch - last.pitch) / DEG / 2);
      last = { x: f.pose.x, y: f.pose.y, z: f.pose.z, pitch: f.pose.pitch };
    }
    expect(most, `${w}x${h}: the largest change per 5 cm (m, or degrees of pitch / 2)`).toBeLessThan(0.12);
  }
});
