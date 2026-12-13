/**
 * Free roam's moth and the grotto's ivy. Finds the grotto's mouth (the prop whose reference leads to it), sends the moth
 * to guide the visitor toward it, gives it an actor batch on its own plate painted in code (world/moth.plate.ts) once
 * the garden is in, and parts the ivy curtain (uPart) as the visitor walks up to it. Reduced motion leaves the curtain
 * closed.
 */
import { CanvasTexture, SRGBColorSpace } from 'three';
import { clamp01, follow } from '../core/motion.ts';
import { createActorBatch, sharedUniforms } from '../gl/cutout.material.ts';
import type { BedId, Clock, CutoutBatch, Gfx, SpriteRect } from '../types.ts';
import { SCENES } from '../world/garden.ts';
import type { GardenMoth } from '../world/moth.ts';
import { MOTH_QUADS } from '../world/moth.draw.ts';
import { paintMothPlate } from '../world/moth.plate.ts';

/** The curtain: half its width (metres), how far it parts, the distances it starts and ends parting over, ease (s). */
export const IVY_PART = { halfWidthM: 0.8, partM: 0.14, nearM: 1.4, farM: 3.4, tauS: 0.35 } as const;

/** The whole plate is the moth: 0.3 by 0.2 m, pivot at the body. */
const PLATE: SpriteRect = { page: 0, uv: [0, 0, 1, 1], size: [0.3, 0.2], pivot: [0.5, 0.5], pad: 0, sources: ['code:moth.plate'] };

export interface MothDrive {
  /** The garden is in: the moth gets its plate and its batch (once). */
  attach(): void;
  /** Stage 'camera', after the lantern: the curtain's parting and the moth's paint order against the visitor. */
  frame(c: Clock, reduced: boolean): void;
}

/** World x, y, z of the prop that leads into the grotto, or null when no bed has one. */
function grottoMouth(): Float32Array | null {
  for (const id of Object.keys(SCENES) as BedId[]) {
    const slot = SCENES[id].slots.find((s) => s.ref === 'gruta');
    if (slot !== undefined) return new Float32Array([slot.x, slot.y, slot.z]);
  }
  return null;
}

/** `visitor` is the visitor's ground point [x, z], `flame` the carried lantern's flame [x, y, z]. */
export function createMothDrive(gfx: Gfx, moth: GardenMoth, flame: Float32Array, visitor: Float32Array): MothDrive | null {
  const mouth = grottoMouth();
  if (mouth === null) return null;
  moth.roam(flame, mouth);
  const part = sharedUniforms.uPart.value;
  part.set(mouth[0]!, mouth[2]!, IVY_PART.halfWidthM, 0);
  let batch: CutoutBatch | null = null;
  let order = 0;

  return {
    attach() {
      if (batch !== null) return;
      const plate = paintMothPlate();
      const color = new CanvasTexture(plate.color);
      const normal = new CanvasTexture(plate.normal);
      color.colorSpace = SRGBColorSpace;
      /** Rows top first, as the atlas pages (gl/ktx2.ts). */
      color.flipY = normal.flipY = false;
      batch = createActorBatch(gfx, color, normal, MOTH_QUADS);
      order = batch.mesh.renderOrder;
      gfx.scene.add(batch.mesh);
      moth.attach(batch.writer, PLATE);
    },
    frame(c, reduced) {
      const d = Math.hypot(visitor[0]! - mouth[0]!, visitor[1]! - mouth[2]!);
      const goal = reduced ? 0 : IVY_PART.partM * (1 - clamp01((d - IVY_PART.nearM) / (IVY_PART.farM - IVY_PART.nearM)));
      part.w = c.frozen || reduced ? goal : follow(part.w, goal, IVY_PART.tauS, c.dt);
      /** Behind the flame the moth paints before the visitor's batch, so the figure and lantern cover it. */
      if (batch !== null) batch.mesh.renderOrder = moth.pos[2]! < flame[2]! ? order - 1 : order + 1;
    },
  };
}
