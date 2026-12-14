import { AlwaysDepth, Box3, DoubleSide, GLSL3, LessEqualDepth, Mesh, NoBlending, NormalBlending, RawShaderMaterial, Vector2, Vector3, Vector4 } from 'three';
import type { DepthModes, Frustum, Texture } from 'three';
import type { CutoutBatch, CutoutUniforms, Gfx } from '../types.ts';
import { createCutoutGeometry } from './instances.ts';
import { SHADOW_LAYER, sharedUniforms } from './lights.ts';
import common from './shaders/common.glsl?raw';
import lights from './shaders/lights.glsl?raw';
import vertexBody from './shaders/cutout.vert.glsl?raw';
import fragmentBody from './shaders/cutout.frag.glsl?raw';

export { sharedUniforms } from './lights.ts';

/** Drop shadow onto the paper behind (uv offset per unit lift, mip bias, strength); the depth haze is the shared uHaze. */
const SHADOW = { offset: 0.02, softness: 2.5, strength: 0.7 } as const;
const VERTEX = common + vertexBody;
/** The paper edge gain every cutout reads (uThick): 1 shows the card's cut edge under free roam, 0 turns it off. */
const paperEdge = { value: 1 };
/**
 * The drawn line every cutout reads (uBoil): x turns the pencil contour and the boiling edge on, y lets the edge boil
 * on twelves. Under reduced motion the line is drawn and holds still.
 */
const lineBoil = { value: new Vector2(1, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1) };

/** Paper thickness and the drawn line on or off for every cutout (off on the low tier). The actors never show thickness. */
export function setPaperEdge(on: boolean): void {
  paperEdge.value = on ? 1 : 0;
  lineBoil.value.x = paperEdge.value;
}
const FRAGMENT = common + lights + fragmentBody;

/**
 * Every live cutout batch, its ground box (instances.ts) and the state it keeps outside the lantern's shadow pass
 * (shadow.ts), which draws only the batches within reach of the flame, depth tested, depth writing and opaque (opaque
 * also draws a two sided material once, not back then front).
 */
interface Live { mesh: Mesh; material: RawShaderMaterial; bounds: Float32Array; func: DepthModes; write: boolean; shown: boolean }
const live: Live[] = [];
/** Switches every cutout batch into the shadow pass's state round the flame at (x, z) within `reach` metres, and back. No allocation. */
export function setShadowPass(pass: boolean, x = 0, z = 0, reach = 0): void {
  for (let i = 0; i < live.length; i++) {
    const k = live[i]!;
    const m = k.material;
    const b = k.bounds;
    if (pass) {
      k.func = m.depthFunc;
      k.write = m.depthWrite;
      k.shown = k.mesh.visible;
    }
    k.mesh.visible = k.shown && (!pass || (b[0]! < x + reach && b[2]! > x - reach && b[1]! < z + reach && b[3]! > z - reach));
    m.depthFunc = pass ? LessEqualDepth : k.func;
    m.depthWrite = pass || k.write;
    m.blending = pass ? NoBlending : NormalBlending;
    m.transparent = !pass;
  }
}
/**
 * The low tier's frame cull: a batch whose ground box, grown by `pad` (m: the longest ground decal of its tallest card)
 * and raised from `y[0]` to `y[1]` (m: the tallest card standing or hung), lies wholly outside the view draws nothing.
 */
const CULL = { pad: 1.5, y: [-1, 9] } as const;
const box = new Box3();
/**
 * Hides, for the main pass, every cutout batch outside `frustum` (null shows them back as they were). The low tier only:
 * it changes no pixel, only the draw count, and never the paint order of what is drawn. No allocation.
 */
export function setFrustumPass(frustum: Frustum | null): void {
  for (let i = 0; i < live.length; i++) {
    const k = live[i]!;
    if (frustum === null) {
      k.mesh.visible = k.shown;
      continue;
    }
    const b = k.bounds;
    k.shown = k.mesh.visible;
    box.min.set(b[0]! - CULL.pad, CULL.y[0], b[1]! - CULL.pad);
    box.max.set(b[2]! + CULL.pad, CULL.y[1], b[3]! + CULL.pad);
    k.mesh.visible = k.shown && frustum.intersectsBox(box);
  }
}
/**
 * The one lit cutout material. Premultiplied output; instance order and renderOrder are paint order: the depth test
 * always passes, and the depth written (only when the scene target has a depth buffer, free roam) serves the actors
 * drawn after every cutout (createActorBatch). Fragments under uDepthCut alpha are discarded so soft edges write none.
 * Two sided: the back of a turned cutout shows plain paper. The returned uniforms are the frozen CutoutUniforms;
 * the material also reads the rest of the shared light set (lights.ts) by reference.
 */
export function createCutoutMaterial(color: Texture, normal: Texture): { material: RawShaderMaterial; uniforms: CutoutUniforms } {
  const uniforms: CutoutUniforms = {
    uViewProj: sharedUniforms.uViewProj,
    uTime: sharedUniforms.uTime,
    uWind: sharedUniforms.uWind,
    uCursor: sharedUniforms.uCursor,
    uCursorColor: sharedUniforms.uCursorColor,
    uGather: sharedUniforms.uGather,
    uMoonDir: sharedUniforms.uMoonDir,
    uMoonColor: sharedUniforms.uMoonColor,
    uSkyTop: sharedUniforms.uSkyTop,
    uSkyHorizon: sharedUniforms.uSkyHorizon,
    uColor: { value: color },
    uNormal: { value: normal },
    uReveal: { value: 1 },
    uShadow: { value: new Vector3(SHADOW.offset, SHADOW.softness, SHADOW.strength) },
    uDepthFade: sharedUniforms.uHaze,
  };
  const material = new RawShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: { ...sharedUniforms, ...uniforms, uThick: paperEdge, uBoil: lineBoil },
    transparent: true,
    premultipliedAlpha: true,
    blending: NormalBlending,
    side: DoubleSide,
    depthTest: true,
    depthFunc: AlwaysDepth,
    depthWrite: true,
  });
  return { material, uniforms };
}

/**
 * One draw call: a bed page (or the actors) as instanced quads, each with its ground decal drawn just before it.
 * The caller adds `mesh` to the scene and sets `mesh.renderOrder` to the layer's paint order. Textures are not owned
 * here: the atlas owner disposes them.
 */
export function createCutoutBatch(_gfx: Gfx, color: Texture, normal: Texture, capacity: number): CutoutBatch {
  const { geometry, writer, bounds } = createCutoutGeometry(capacity);
  const { material, uniforms } = createCutoutMaterial(color, normal);
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.layers.enable(SHADOW_LAYER);
  const entry: Live = { mesh, material, bounds, func: AlwaysDepth, write: true, shown: true };
  live.push(entry);
  return {
    mesh,
    writer,
    uniforms,
    dispose(): void {
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
      const at = live.indexOf(entry);
      if (at >= 0) live.splice(at, 1);
    },
  };
}

/** Paint order of the actor batches: after every cutout, the near dressing and the fireflies. */
const ACTOR_ORDER = 2e5;

/**
 * A batch of moving actors (the carried lantern): drawn after every cutout with a depth test against the depth they
 * wrote, so an actor passes behind what stands nearer the lens and in front of the rest. Same program as the cutouts.
 * With `light` (free roam, where the hand light sits on the visitor and the carried lantern is lamp 0) the batch reads
 * its own copies of the lamp list, the lamp colour and the hand light, refreshed just before its draw with no
 * allocation: the lamp colour at the `glow` share (the hung lantern's own glow), every lamp's strength divided by it so
 * the light on the figure is unchanged, lamp 0 further at the `carriedLight` share, so the one who carries it is lit
 * level with the plants beside them, and the hand light's reach shrunk to nothing, so the inner edges of a figure,
 * which all face its own chest, take no pale paper rim. `rim` is the batch's extra moon rim (uActorRim): the visitor
 * reads as the protagonist against the night.
 */
export function createActorBatch(gfx: Gfx, color: Texture, normal: Texture, capacity: number,
  light?: { carriedLight: number; glow: number; rim: number }): CutoutBatch {
  const batch = createCutoutBatch(gfx, color, normal, capacity);
  const material = batch.mesh.material as RawShaderMaterial;
  material.depthFunc = LessEqualDepth;
  material.depthWrite = false;
  material.uniforms['uThick'] = { value: 0 };
  batch.mesh.renderOrder = ACTOR_ORDER;
  if (light !== undefined) {
    const lamps = sharedUniforms.uLamp.value;
    const ownLamps = lamps.map(() => new Vector4());
    const ownColor = new Vector3();
    const ownCursor = new Vector4();
    material.uniforms['uLamp'] = { value: ownLamps };
    material.uniforms['uLampColor'] = { value: ownColor };
    material.uniforms['uCursor'] = { value: ownCursor };
    material.uniforms['uActorRim'] = { value: light.rim };
    batch.mesh.onBeforeRender = () => {
      for (let i = 0; i < ownLamps.length; i++) ownLamps[i]!.copy(lamps[i]!).setW(lamps[i]!.w / light.glow);
      ownLamps[0]!.w *= light.carriedLight;
      ownColor.copy(sharedUniforms.uLampColor.value).multiplyScalar(light.glow * lamps[0]!.w);
      ownCursor.copy(sharedUniforms.uCursor.value).setW(0);
    };
  }
  return batch;
}
