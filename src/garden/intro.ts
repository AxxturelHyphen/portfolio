import type { Texture } from 'three';
import { loadTexture, uploadTexture } from '../gl/ktx2.ts';
import type { GlGfx } from '../gl/renderer.ts';
import { fetchManifest } from '../world/bed.ts';

/**
 * The kaleidoscope intro page (cook/ART.md section 3.1): the `intro` atlas page is fetched, transcoded and uploaded
 * at boot, then handed to the film pass every frame of the intro with the intro channel. Until it is uploaded the
 * film shows the plain intro ground (never black). Once the intro has played the page is released.
 */
export interface IntroDrive {
  /** Stage 'world': `playing` while the phase is intro or the channel is below 1. No allocation. */
  frame(intro: number, playing: boolean): void;
}

/** The motifs in the order kaleido.glsl reads them. */
const MOTIFS = ['in/hub', 'in/rose', 'in/leaf', 'in/plume', 'in/swallow'] as const;

export function createIntroDrive(gfx: GlGfx, variant: 'hi' | 'lo'): IntroDrive {
  let page: Texture | null = null;
  let done = false;
  const abort = new AbortController();
  void (async () => {
    const m = await fetchManifest('intro', abort.signal);
    if (MOTIFS.some((id) => m.sprites[id] === undefined)) return;
    const name = m.pages[0]?.color[variant];
    if (name === undefined) return;
    // Only the first colour page: the kaleidoscope reads no normals and no other page.
    const first = await loadTexture(gfx, name, 'color', abort.signal);
    if (done) {
      first.dispose();
      return;
    }
    uploadTexture(gfx, first);
    gfx.setIntroMotifs(MOTIFS.map((id) => m.sprites[id]?.uv ?? [0, 0, 0, 0]));
    page = first;
  })().catch(() => {
    page = null;
  });

  return {
    frame(intro, playing) {
      if (playing) {
        gfx.setIntro(page, intro);
        return;
      }
      if (done) return;
      done = true;
      abort.abort();
      gfx.setIntro(null, 1);
      page?.dispose();
      page = null;
    },
  };
}
