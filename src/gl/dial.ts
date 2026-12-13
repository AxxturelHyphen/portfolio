import { FrontSide, GLSL3, LessEqualDepth, Mesh, NoBlending, PlaneGeometry, RawShaderMaterial } from 'three';
import { terrainY } from '../core/terrain.ts';
import type { BedScene3 } from '../world/layout.ts';
import { SUNDIAL, SUNDIAL_DIAL } from '../world/solids.ts';
import { sharedUniforms } from './lights.ts';
import common from './shaders/common.glsl?raw';
import lights from './shaders/lights.glsl?raw';
import vertexShader from './shaders/dial.vert.glsl?raw';
import fragmentBody from './shaders/dial.frag.glsl?raw';

/**
 * The sundial's phenakistoscope disc (PORTFOLIO_SPEC.md: one quad and a shader that picks the frame from the turn), on
 * the front face of the sundial stone (world/solids.ts SUNDIAL) where the bed's `sundial` procedural puts it: x and z
 * the stone's foot, y the disc's centre above the ground, w its diameter. Facing +z, opaque and depth tested like the
 * stone (gl/solid.material.ts), drawn at `order`. Made before Gfx.warm() so its program compiles there with the fixed
 * set; the Estanque's behaviour only writes its uDial (SUNDIAL_DIAL, world/sundial.ts). Null when the bed has none.
 */
export function sundialDisc(scene: BedScene3, order: number): Mesh | null {
  const at = scene.procedural.find((p) => p.type === 'sundial');
  if (at === undefined) return null;
  const material = new RawShaderMaterial({
    name: 'dial',
    glslVersion: GLSL3,
    vertexShader: common + vertexShader,
    fragmentShader: common + lights + fragmentBody,
    uniforms: { ...sharedUniforms, uDial: { value: SUNDIAL_DIAL } },
    transparent: true,
    blending: NoBlending,
    side: FrontSide,
    depthTest: true,
    depthFunc: LessEqualDepth,
    depthWrite: true,
    forceSinglePass: true,
  });
  const face = at.z + SUNDIAL.pillar[1] / 2 + SUNDIAL.disc.lift;
  const mesh = new Mesh(new PlaneGeometry(at.w, at.w).translate(at.x, terrainY(at.x, at.z) + at.y, face), material);
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = order;
  return mesh;
}
