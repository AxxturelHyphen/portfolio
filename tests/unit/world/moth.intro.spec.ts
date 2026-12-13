import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { Channel, ChannelName, Clock, InstanceWriter, Machine, State } from '../../../src/types.ts';
import { INTRO } from '../../../src/core/motion.ts';
import { createRig } from '../../../src/world/camera.ts';
import { createLight } from '../../../src/world/light.ts';
import { createMoth } from '../../../src/world/moth.ts';
import type { WorldLayout } from '../../../src/world/layout.ts';

// Spec 16: under free roam the moth is the intro's last beat, flying out of the kaleidoscope's centre to the lantern.
// A skipped intro or reduced motion has it start by the lantern at once.

const content = JSON.parse(readFileSync(new URL('../../../content/garden.json', import.meta.url), 'utf8')) as WorldLayout;
const DEG = Math.PI / 180;
const layout: WorldLayout = { ...content, overview: { ...content.overview, pitch: content.overview.pitch * DEG } };

function channel(v: number, velocity: number): Channel {
  return { value: v, target: 1, velocity, settled: false, to() {}, snap() {}, hold() {}, tick: () => false };
}
const still = (v: number): Channel => ({ ...channel(v, 0), target: v, settled: true });

/** Plays the intro at `rate` (channel per second) and returns, per frame, the drawn moth's distance to its roam place. */
function play(rate: number, reduced: boolean): { gap: number[]; alpha: number[] } {
  const rig = createRig(layout);
  rig.resize(1920, 1080);
  const light = createLight();
  light.resize(1920, 1080);
  const moth = createMoth(rig);
  moth.roam(new Float32Array([0, 1, 2]), new Float32Array([8, 0, -4]));
  const drawn = new Float32Array(4);
  const writer: InstanceWriter = { capacity: 2, count: 0, set(i, p) { if (i === 0) drawn.set([p.x, p.y, p.z, p.tint[3]!]); }, commit() {} };
  moth.attach(writer, { page: 0, uv: [0, 0, 1, 1], size: [0.3, 0.2], pivot: [0.5, 0.5], pad: 0, sources: [] });
  const clock = { now: 0, dt: 0.02, t: 0, frame: 0, frozen: false };
  const gap: number[] = [];
  const alpha: number[] = [];
  for (let v = 0; v <= 1.2; v += rate * clock.dt) {
    const intro = Math.min(1, v);
    const s = { phase: intro < 1 ? 'intro' : 'overview', mode: 'garden', intent: { k: 'overview' }, bed: null, slot: null, project: null,
      fromX: 20, lang: 'en', gen: 0, gardenReady: true, panelReady: true, reduced } as State;
    const ch = { intro: channel(intro, intro < 1 ? rate : 0), dolly: still(0), leg: still(0), focus: still(0), open: still(0), mode: still(0) } as Record<ChannelName, Channel> as Machine['ch'];
    clock.t += clock.dt;
    clock.frame++;
    rig.update(clock as Clock, s, ch);
    light.update(clock as Clock, s, ch, rig);
    moth.update(clock as Clock, s, ch, light, []);
    gap.push(Math.hypot(drawn[0]! - moth.pos[0]!, drawn[1]! - moth.pos[1]!, drawn[2]! - moth.pos[2]!));
    alpha.push(drawn[3]!);
  }
  return { gap, alpha };
}

test('roam intro: the moth flies out of the kaleidoscope and settles by the lantern, inside the intro', () => {
  const { gap, alpha } = play(1 / INTRO.totalS, false);
  const flight = gap.filter((g) => g > 0.5);
  expect(flight.length).toBeGreaterThan(5);
  expect(Math.max(...gap)).toBeGreaterThan(1);
  // Settled when the intro ends (frames past 1.0 of the channel) and shown in full.
  const after = gap.slice(Math.ceil(gap.length * (1 / 1.2)) + 1);
  for (const g of after) expect(g).toBeLessThan(0.3);
  expect(alpha[alpha.length - 1]).toBe(1);
});

test('roam intro: a skipped intro or reduced motion starts the moth by the lantern', () => {
  for (const { gap } of [play(1 / INTRO.skipS, false), play(1 / INTRO.totalS, true)]) {
    for (const g of gap) expect(g).toBeLessThan(0.3);
  }
});
