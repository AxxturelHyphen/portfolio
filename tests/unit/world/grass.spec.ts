import { expect, test } from '@playwright/test';
import { TERRAIN } from '../../../src/core/terrain.ts';
import type { BedId } from '../../../src/types.ts';
import { grassInto } from '../../../src/gl/grass.ts';
import { SolidBuilder } from '../../../src/gl/masonry.ts';
import { THICK } from '../../../src/world/enclosure.ts';
import { grassTufts, PATH_CLEAR, TUFT, TUFT_SPREAD } from '../../../src/world/grass.ts';
import { clearOf, pathDistance, pathZAt } from '../../../src/world/groundplan.ts';
import type { BedScene3 } from '../../../src/world/layout.ts';
import { propBlocks } from '../../../src/world/occluders.ts';
import { traceLayout } from './rig.trace.ts';
import puerta from '../../../content/beds/puerta.json' with { type: 'json' };
import rosaleda from '../../../content/beds/rosaleda.json' with { type: 'json' };
import estanque from '../../../content/beds/estanque.json' with { type: 'json' };
import semillero from '../../../content/beds/semillero.json' with { type: 'json' };
import gruta from '../../../content/beds/gruta.json' with { type: 'json' };
import salida from '../../../content/beds/salida.json' with { type: 'json' };

// The lawn's nap of grass (world/grass.ts, gl/grass.ts): no tuft on the path or its stones, in the pond or on its rim,
// in a solid prop or outside the walls; the low tier keeps about a third of the high tier's tufts, and the high tier's
// blades stay inside the triangle budget; the nap is worn thin beside the path and gathers at its lip, the beds' front
// and the walls' feet, and the open lawn's tufts come in clumps of mixed shapes rather than on a grid.

const ground = traceLayout.ground;
const scenes = { puerta, rosaleda, estanque, semillero, gruta, salida } as unknown as Record<BedId, BedScene3>;
const props = propBlocks(scenes);
const RIM_OUTER = 0.2;

test('grass stands only on the lawn, a third of it on the low tier, inside the triangle budget', () => {
  const high = grassTufts(ground, props, 'high');
  const low = grassTufts(ground, props, 'low');
  const e = ground.enclosure;
  const p = ground.pond;
  for (let t = 0; t < high.length; t += TUFT) {
    const x = high[t]!;
    const z = high[t + 1]!;
    expect(pathDistance(ground.path.points, x, z)).toBeGreaterThan(PATH_CLEAR.clear);
    expect(Math.hypot((x - p.x) / (p.rx + RIM_OUTER + TUFT_SPREAD), (z - p.z) / (p.rz + RIM_OUTER + TUFT_SPREAD))).toBeGreaterThan(1);
    expect(x - TUFT_SPREAD).toBeGreaterThan(e.x[0]);
    expect(x + TUFT_SPREAD).toBeLessThan(e.x[1]);
    expect(z - TUFT_SPREAD).toBeGreaterThan(ground.wall.z);
    expect(z + TUFT_SPREAD).toBeLessThan(e.front - THICK);
    for (let i = 0; i < props.length; i += 4) {
      expect(x > props[i]! && x < props[i + 2]! && z > props[i + 1]! && z < props[i + 3]!).toBe(false);
    }
  }
  const tufts = high.length / TUFT;
  expect(tufts).toBeGreaterThan(1500);
  expect(low.length / TUFT / tufts).toBeGreaterThan(0.25);
  expect(low.length / TUFT / tufts).toBeLessThan(0.42);
  const b = new SolidBuilder();
  grassInto(b, high);
  const triangles = b.geometry().getIndex()!.count / 3;
  expect(triangles).toBeGreaterThan(14_000);
  expect(triangles).toBeLessThan(32_000);
});

test('the nap is worn thin by the path and gathers at its lip, the beds\' front and the walls\' feet', () => {
  const high = grassTufts(ground, props, 'high');
  const [bedFront] = TERRAIN.bankFront;
  const e = ground.enclosure;
  const pd = (x: number, z: number): number => pathDistance(ground.path.points, x, z);
  const south = (x: number, z: number): boolean => z > pathZAt(ground.path.points, x);
  const bands: Record<string, (x: number, z: number) => boolean> = {
    worn: (x, z) => south(x, z) && pd(x, z) > PATH_CLEAR.clear && pd(x, z) < 1.05,
    lip: (x, z) => south(x, z) && pd(x, z) > 1.2 && pd(x, z) < 1.5,
    open: (x, z) => south(x, z) && pd(x, z) > 2.6 && pd(x, z) < 3.5 && z < 5.5,
    front: (x, z) => z > bedFront && z < bedFront + 0.4 && pd(x, z) > 1.6,
    wall: (x, z) => z - ground.wall.z > 0.35 && z - ground.wall.z < 0.8 && x > e.x[0] + 1 && x < e.x[1] - 1,
  };
  // Tufts per square metre of each band's clear ground, its area sampled every 10 cm.
  const density = (inBand: (x: number, z: number) => boolean): number => {
    let n = 0;
    for (let t = 0; t < high.length; t += TUFT) if (inBand(high[t]!, high[t + 1]!)) n++;
    let area = 0;
    for (let x = e.x[0]; x < e.x[1]; x += 0.1) for (let z = ground.wall.z; z < e.front; z += 0.1) if (clearOf(ground, x, z) && inBand(x, z)) area += 0.01;
    return n / area;
  };
  const d = Object.fromEntries(Object.entries(bands).map(([k, f]) => [k, density(f)]));
  expect(d['lip']!).toBeGreaterThan(d['worn']! * 1.5);
  expect(d['lip']!).toBeGreaterThan(d['open']! * 1.5);
  expect(d['front']!).toBeGreaterThan(d['open']! * 1.5);
  expect(d['wall']!).toBeGreaterThan(d['open']! * 1.5);
});

test('the open lawn\'s tufts come in clumps of mixed shapes, never on a grid', () => {
  const high = grassTufts(ground, props, 'high');
  const bins = new Map<string, number>();
  const shapes = [0, 0, 0, 0];
  for (let t = 0; t < high.length; t += TUFT) {
    const x = high[t]!;
    const z = high[t + 1]!;
    shapes[high[t + 3]!]!++;
    if (z < pathZAt(ground.path.points, x) || pathDistance(ground.path.points, x, z) < 2.3 || z > 5.5) continue;
    const key = `${Math.floor(x / 0.5)},${Math.floor(z / 0.5)}`;
    bins.set(key, (bins.get(key) ?? 0) + 1);
  }
  // Index of dispersion over 0.5 m cells (empty cells of the band counted): 1 for scattered points, under 1 for a grid.
  const counts = [...bins.values()];
  let cells = 0;
  for (let x = ground.enclosure.x[0] + 0.5; x < ground.enclosure.x[1] - 0.5; x += 0.5) {
    const z0 = pathZAt(ground.path.points, x);
    if (!Number.isFinite(z0)) continue;
    for (let z = z0 + 2.3; z < 5.5; z += 0.5) if (clearOf(ground, x, z)) cells++;
  }
  const mean = counts.reduce((a, b) => a + b, 0) / cells;
  const variance = counts.reduce((a, c) => a + (c - mean) ** 2, 0) / cells + ((cells - counts.length) * mean * mean) / cells;
  expect(variance / mean).toBeGreaterThan(1.3);
  for (const n of shapes) expect(n).toBeGreaterThan(high.length / TUFT / 20);
});
