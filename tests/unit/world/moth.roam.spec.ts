import { expect, test } from '@playwright/test';
import type { Clock, SlotView } from '../../../src/types.ts';
import { FLUTTER, flutterAt } from '../../../src/world/moth.flutter.ts';
import { MOTH_ROAM, createMothRoam, type MothScene } from '../../../src/world/moth.roam.ts';

// Free roam's moth, a silent guide: it keeps a lazy pace ahead of the lantern toward the grotto and never toward the
// lens, visits a project flower that comes near and lands on it once the lantern holds still, flits before the ivy at
// the grotto's mouth and keeps off while a project is open. Reduced motion rests it on a flower; frozen time decides
// from distance alone.

const home = new Float32Array([33.5, 1.4, -5.8]);
const flower: SlotView = { id: 'semillero/a', kind: 'project', world: [24, 1.1, -2], hit: [1, 1], alt: 'a' };
const clock = (t: number, dt: number, frozen = false): Clock => ({ now: t * 1000, t, dt, frame: Math.round(t * 60), frozen });
const scene = (over: Partial<MothScene> = {}): MothScene => ({ reduced: false, open: false, yaw: 0, inGrotto: false, slots: [flower], ...over });

function run(flame: Float32Array, seconds: number, s: MothScene = scene()) {
  const roam = createMothRoam(flame, home);
  const modes: string[] = [];
  const dt = 1 / 60;
  for (let t = 0; t < seconds; t += dt) {
    roam.step(clock(t, dt), s);
    if (modes.at(-1) !== roam.mode) modes.push(roam.mode);
  }
  return { roam, modes };
}

test('moth roam: far from flowers and the ivy it follows ahead of the lantern, toward the grotto, never toward the lens', () => {
  const flame = new Float32Array([10, 1, 0]);
  const { roam, modes } = run(flame, 2);
  expect(modes).toEqual(['follow']);
  expect(roam.target[0]! - flame[0]!, 'it leads east, toward the grotto').toBeGreaterThan(0.5);
  expect(roam.target[2]! - flame[2]!, 'never between the lens (+z) and the visitor').toBeLessThan(0);
  expect(roam.target[1]!).toBeGreaterThan(flame[1]!);
  // the grotto straight behind the lens: the lead still points into the view
  const behind = createMothRoam(flame, new Float32Array([10, 1, 20]));
  behind.step(clock(0, 1 / 60), scene({ slots: [] }));
  expect(behind.target[2]! - flame[2]!).toBeLessThan(0);
});

test('moth roam: a near flower draws it over the bloom, and it lands once the lantern holds still', () => {
  const flame = new Float32Array([23, 1, -1]);
  const { roam, modes } = run(flame, MOTH_ROAM.stillS + 0.5);
  expect(modes).toEqual(['follow', 'land']);
  expect(Math.hypot(roam.target[0]! - flower.world[0], roam.target[2]! - flower.world[2])).toBeLessThan(0.2);
  expect(roam.target[1]).toBeCloseTo(flower.world[1] + flower.hit[1] / 2 + MOTH_ROAM.landM, 4);
});

test('moth roam: at the ivy it rests before the curtain; an open project sends it off; a goal circles the flame', () => {
  expect(run(new Float32Array([33.4, 0.8, -4.7]), 1).modes).toEqual(['rest']);
  expect(run(new Float32Array([10, 1, 0]), 1, scene({ open: true })).modes).toEqual(['flee']);
  const flame = new Float32Array([10, 1, 0]);
  const roam = createMothRoam(flame, home);
  roam.celebrate();
  roam.step(clock(0, 1 / 60), scene());
  expect(roam.mode).toBe('circle');
});

test('moth roam: reduced motion rests it on the nearest flower of the bed with its wings opening slowly', () => {
  const { roam, modes } = run(new Float32Array([10, 1, 0]), 1, scene({ reduced: true }));
  expect(modes).toEqual(['land']);
  expect(roam.target[0]).toBeCloseTo(flower.world[0], 0);
  const out = new Float32Array(4);
  let lo = 1;
  let hi = 0;
  for (let t = 0; t < FLUTTER.rest[2]; t += 0.05) {
    flutterAt(t, 1.6, true, out);
    expect(Array.from(out.subarray(0, 3))).toEqual([0, 0, 0]);
    lo = Math.min(lo, out[3]!);
    hi = Math.max(hi, out[3]!);
  }
  expect(hi - lo).toBeGreaterThan(0.4);
  expect(lo).toBeGreaterThan(0.3);
});

test('moth roam: frozen time decides from distance alone, whatever the frame times', () => {
  const flame = new Float32Array([23, 1, -1]);
  const a = createMothRoam(flame, home);
  const b = createMothRoam(flame, home);
  a.step(clock(12.5, 0.05, true), scene());
  for (const dt of [0.016, 0.033, 0.05]) b.step(clock(12.5, dt, true), scene());
  expect(a.mode).toBe('land');
  expect(Array.from(b.target)).toEqual(Array.from(a.target));
});

test('moth flutter: the wings beat through their whole range every frame and the path stays near its line', () => {
  const out = new Float32Array(4);
  let lo = 1;
  let hi = 0;
  let jump = 0;
  let last = -1;
  for (let t = 0; t < 3; t += 1 / 120) {
    flutterAt(t, 1, false, out);
    lo = Math.min(lo, out[3]!);
    hi = Math.max(hi, out[3]!);
    if (last >= 0) jump = Math.max(jump, Math.abs(out[3]! - last));
    last = out[3]!;
    expect(Math.hypot(out[0]!, out[1]!, out[2]!)).toBeLessThan(0.5);
  }
  expect(lo).toBeLessThan(0.1);
  expect(hi).toBeGreaterThan(0.95);
  expect(jump, 'no stepped poses: the wing moves a little every 120th of a second').toBeLessThan(0.5);
});
