import { AdditiveBlending, CylinderGeometry, FrontSide, GLSL3, Mesh, Quaternion, RawShaderMaterial, Vector3 } from 'three';
import { GROTTO } from '../world/grotto.ts';
import { sharedUniforms } from './lights.ts';
import common from './shaders/common.glsl?raw';
import vertexShader from './shaders/shaft.vert.glsl?raw';
import fragmentBody from './shaders/shaft.frag.glsl?raw';

/**
 * The grotto's shaft in the air (GROTTO.shaft): an open cone from the opening in the back of the dome to its pool on the
 * floor, thin dusty light added over what lies behind it, depth tested so the cards in front of it cover it. The rock
 * takes the same shaft's light (solid.frag.glsl). One draw, and only while the light is the grotto's: shaftOn hides it
 * everywhere else. Made before Gfx.warm() (visible, so its program compiles there).
 */
const uShaft = { value: 0 };
let mesh: Mesh | null = null;

export function grottoShaft(order: number): Mesh {
  const s = GROTTO.shaft;
  const top = new Vector3(...s.top);
  const foot = new Vector3(s.foot[0], s.foot[1], s.foot[2]);
  const axis = foot.clone().sub(top);
  // Unit t along the cone (0 at the opening, 1 on the floor) rides in its uv's v.
  const g = new CylinderGeometry(s.r[0], s.r[1], axis.length(), 20, 1, true)
    .applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, -1, 0), axis.clone().normalize()))
    .translate((top.x + foot.x) / 2, (top.y + foot.y) / 2, (top.z + foot.z) / 2);
  const material = new RawShaderMaterial({
    name: 'shaft',
    glslVersion: GLSL3,
    vertexShader: common + vertexShader,
    fragmentShader: common + fragmentBody,
    uniforms: { uViewProj: sharedUniforms.uViewProj, uCamPos: sharedUniforms.uCamPos, uShaft },
    transparent: true,
    blending: AdditiveBlending,
    side: FrontSide,
    depthTest: true,
    depthWrite: false,
  });
  mesh = new Mesh(g, material);
  mesh.matrixAutoUpdate = false;
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  return mesh;
}

/** How far the light is the grotto's (0 to 1): the shaft shows that much, and draws not at all at 0. */
export function shaftOn(k: number): void {
  uShaft.value = k;
  if (mesh !== null) mesh.visible = k > 1e-3;
}
