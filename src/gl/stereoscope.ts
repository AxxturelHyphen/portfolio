import { DataTexture, FrontSide, GLSL3, LessEqualDepth, Mesh, NoBlending, PlaneGeometry, RawShaderMaterial, Texture } from 'three';
import { terrainY } from '../core/terrain.ts';
import type { BedScene3 } from '../world/layout.ts';
import { RENDER_ORDER } from '../world/order.ts';
import { sharedUniforms } from './lights.ts';
import common from './shaders/common.glsl?raw';
import lights from './shaders/lights.glsl?raw';
import vertexShader from './shaders/dial.vert.glsl?raw';
import fragmentBody from './shaders/stereoscope.frag.glsl?raw';

/**
 * The stereoscope portrait in the Puerta ivy (PORTFOLIO_SPEC.md: a stereoscope pair that wiggles into depth): one
 * opaque quad where the bed's `stereoscope` procedural puts it (x and z its foot, y its centre above the ground, w by h),
 * a paper card mount round a hand-tinted print, painted after the bed cards and depth tested like the sundial's disc. The print's alpha is its depth, which the shader parallaxes in a slow
 * two-step wiggle (still under reduced motion). Added before Gfx.warm() so its program compiles there, with a blank
 * print; load() fetches the photograph later, so it never joins the first load, then marks the page
 * (data-portrait: 'wiggle' or 'still'). Null when the bed has none.
 */
export function stereoscope(scene: BedScene3): { mesh: Mesh; load(): Promise<void> } | null {
  const at = scene.procedural.find((p) => p.type === 'stereoscope');
  if (at === undefined) return null;
  const blank = new DataTexture(new Uint8Array([204, 191, 163, 128]), 1, 1);
  blank.needsUpdate = true;
  const uPrint: { value: Texture } = { value: blank };
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const material = new RawShaderMaterial({
    name: 'stereoscope',
    glslVersion: GLSL3,
    vertexShader: common + vertexShader,
    fragmentShader: common + lights + fragmentBody,
    uniforms: { ...sharedUniforms, uPrint, uWiggle: { value: still ? 0 : 1 }, uSize: { value: [at.w, at.h] } },
    transparent: true,
    blending: NoBlending,
    side: FrontSide,
    depthFunc: LessEqualDepth,
    depthWrite: true,
    forceSinglePass: true,
  });
  const mesh = new Mesh(new PlaneGeometry(at.w, at.h).translate(at.x, terrainY(at.x, at.z) + at.y, at.z), material);
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = RENDER_ORDER.front + 41;
  return {
    mesh,
    async load() {
      const res = await fetch(new URL('portrait/guija.avif', document.baseURI).href);
      if (!res.ok) throw new Error(`portrait: HTTP ${res.status}`);
      // Decoded off the main thread, as it is stored: the alpha is depth, never premultiplied into the colour.
      const print = new Texture(await createImageBitmap(await res.blob(), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
      print.flipY = false;
      print.needsUpdate = true;
      uPrint.value = print;
      blank.dispose();
      document.documentElement.dataset.portrait = still ? 'still' : 'wiggle';
    },
  };
}
