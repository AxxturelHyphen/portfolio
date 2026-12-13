/**
 * The moth's plate, cut in code: a moth seen from above, body up the middle, made of old printed paper and brass. The
 * wings are cream plate paper with a hand-tinted wash (dusty rose at the edge, sage at the root), fine engraved hatching
 * and an ink outline; brass filigree veins fan from the root and end in small curls, a brass rim runs round each
 * wing, and the body and antennae are brass. A second canvas is its tangent normal map (x right, y up, as the atlas
 * normals of scripts/stages/normal.ts): the brass stands proud of the paper and the wing edge is a soft bevel, so the
 * lantern's light picks out the veins only where it falls. Drawn once, when the moth is attached.
 */

/** Canvas size (px): the plate is 0.3 by 0.2 m, so 1.5 to 1. */
const W = 480;
const H = 320;
const HALF = W / 2;

const PAPER = '#e8d8b2';
const ROSE = 'rgba(184,112,108,0.7)';
const SAGE = 'rgba(122,142,104,0.55)';
const INK = '#2a2019';
const BRASS = '#bb8f45';
const BRASS_DARK = '#5e431c';

/** Relief: how much each part stands out (0..1 of the height canvas) and the slope gain of the normal map. */
const RELIEF = { bevelBlurPx: 3, bevel: 0.55, vein: 1, rim: 0.8, body: 1, strength: 2.4 } as const;

type Pt = readonly [number, number];
/** One wing in the right half: u from the body (0) to the edge (1), v down the plate (0..1); three cubic segments. */
type Wing = readonly [Pt, ...Pt[]];

/** A moth's spread: long swept forewings with a pointed apex over small rounded hindwings. */
const FORE: Wing = [[0.05, 0.34], [0.35, 0.2], [0.7, 0.12], [0.97, 0.15], [0.95, 0.32], [0.8, 0.5], [0.64, 0.6], [0.45, 0.61], [0.2, 0.53], [0.05, 0.48]];
const HIND: Wing = [[0.05, 0.44], [0.3, 0.42], [0.6, 0.5], [0.67, 0.62], [0.72, 0.77], [0.5, 0.88], [0.32, 0.82], [0.17, 0.77], [0.08, 0.66], [0.05, 0.56]];
/** Vein roots and ends (u, v) per wing. */
const FORE_ROOT: Pt = [0.06, 0.42];
const HIND_ROOT: Pt = [0.06, 0.5];
const FORE_VEINS: readonly Pt[] = [[0.55, 0.17], [0.82, 0.15], [0.92, 0.26], [0.86, 0.39], [0.76, 0.5], [0.63, 0.58], [0.42, 0.58]];
const HIND_VEINS: readonly Pt[] = [[0.58, 0.54], [0.64, 0.68], [0.52, 0.82], [0.36, 0.8], [0.2, 0.73]];
/** The forewing's crossline (scalloped ink from the leading edge to the inner edge) and its ring (u, v, radius u). */
const CROSS: readonly [Pt, Pt] = [[0.66, 0.14], [0.5, 0.62]];
const SPOT = [0.44, 0.33, 0.032] as const;

const px = (p: Pt): [number, number] => [p[0] * HALF, p[1] * H];

function wingPath(w: Wing): Path2D {
  const path = new Path2D();
  path.moveTo(...px(w[0]));
  for (let i = 1; i + 2 < w.length; i += 3) path.bezierCurveTo(...px(w[i]!), ...px(w[i + 1]!), ...px(w[i + 2]!));
  path.closePath();
  return path;
}

/** Veins from the root: a gentle bow, and a small curl turned back at each end (the filigree). */
function veins(g: CanvasRenderingContext2D, root: Pt, ends: readonly Pt[], width: number, colour: string): void {
  g.strokeStyle = colour;
  g.lineWidth = width;
  g.lineCap = 'round';
  const [rx, ry] = px(root);
  for (const end of ends) {
    const [ex, ey] = px(end);
    g.beginPath();
    g.moveTo(rx, ry);
    g.quadraticCurveTo((rx + ex) / 2 + (ey - ry) * 0.12, (ry + ey) / 2 - (ex - rx) * 0.12, ex, ey);
    const turn = Math.atan2(ey - ry, ex - rx);
    g.arc(ex - Math.cos(turn) * 4, ey - Math.sin(turn) * 4, 4, turn, turn + Math.PI * 1.6);
    g.stroke();
  }
}

/** Plate paper with its hand tint: sage at the root, dusty rose toward the edge, a darker margin, engraved hatching. */
function paper(g: CanvasRenderingContext2D, path: Path2D, roseFrom: number): void {
  g.fillStyle = PAPER;
  g.fill(path);
  const wash = g.createLinearGradient(0, 0, HALF, 0);
  wash.addColorStop(0, SAGE);
  wash.addColorStop(0.35, 'rgba(0,0,0,0)');
  wash.addColorStop(roseFrom, 'rgba(0,0,0,0)');
  wash.addColorStop(Math.min(1, roseFrom + 0.2), ROSE);
  g.fillStyle = wash;
  g.fill(path);
  g.lineWidth = 14;
  g.strokeStyle = 'rgba(94,52,48,0.55)';
  g.stroke(path);
  g.strokeStyle = 'rgba(42,32,25,0.22)';
  g.lineWidth = 0.8;
  g.beginPath();
  for (let x = -H; x < HALF; x += 4) {
    g.moveTo(x, 0);
    g.lineTo(x + H * 0.6, H);
  }
  g.stroke();
}

/** The right half of the plate (the left is its mirror): hindwing, then the forewing over it. `art` false draws the height. */
function half(g: CanvasRenderingContext2D, art: boolean): void {
  for (const [w, root, ends] of [[HIND, HIND_ROOT, HIND_VEINS], [FORE, FORE_ROOT, FORE_VEINS]] as const) {
    const path = wingPath(w);
    g.save();
    g.clip(path);
    if (art) {
      paper(g, path, w === FORE ? 0.62 : 0.3);
      if (w === FORE) {
        const [a, b] = [px(CROSS[0]), px(CROSS[1])];
        g.strokeStyle = INK;
        g.lineWidth = 1.6;
        g.beginPath();
        for (let k = 0; k <= 30; k++) {
          const t = k / 30;
          const wave = Math.abs(Math.sin(t * Math.PI * 7)) * 4;
          g.lineTo(a[0] + (b[0] - a[0]) * t + wave, a[1] + (b[1] - a[1]) * t);
        }
        g.stroke();
        g.beginPath();
        g.arc(SPOT[0] * HALF, SPOT[1] * H, SPOT[2] * HALF, 0, Math.PI * 2);
        g.lineWidth = 2;
        g.stroke();
      }
      veins(g, root, ends, 3.2, BRASS_DARK);
      veins(g, root, ends, 2, BRASS);
      g.lineWidth = 8;
      g.strokeStyle = BRASS;
      g.stroke(path);
      g.lineWidth = 2.6;
      g.strokeStyle = INK;
      g.stroke(path);
    } else {
      g.strokeStyle = `rgba(255,255,255,${RELIEF.rim})`;
      g.lineWidth = 8;
      g.stroke(path);
      veins(g, root, ends, 2.6, `rgba(255,255,255,${RELIEF.vein})`);
    }
    g.restore();
  }
}

/** The body down the middle (ringed abdomen, furred thorax, head) and the two feathered antennae. */
function body(g: CanvasRenderingContext2D, fill: string, line: string): void {
  g.fillStyle = fill;
  g.strokeStyle = line;
  g.lineWidth = 1.6;
  g.lineCap = 'round';
  for (const [cy, rx, ry] of [[0.6, 14, 0.2], [0.38, 19, 0.1], [0.255, 11, 0.035]] as const) {
    g.beginPath();
    g.ellipse(HALF, cy * H, rx, ry * H, 0, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }
  g.beginPath();
  for (let i = 1; i < 6; i++) {
    const y = (0.44 + i * 0.055) * H;
    const r = 14 * Math.sqrt(Math.max(0, 1 - ((y - 0.6 * H) / (0.2 * H)) ** 2));
    g.moveTo(HALF - r, y);
    g.quadraticCurveTo(HALF, y + 4, HALF + r, y);
  }
  for (let k = 0; k < 18; k++) {
    const a = (k / 18) * Math.PI * 2;
    const x = HALF + Math.cos(a) * 17;
    const y = 0.38 * H + Math.sin(a) * 0.09 * H;
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * 5, y + Math.sin(a) * 5);
  }
  for (const s of [-1, 1]) {
    const [x0, y0, cx, cy, x1, y1] = [HALF + s * 5, 0.23 * H, HALF + s * 22, 0.08 * H, HALF + s * 62, 0.05 * H];
    g.moveTo(x0, y0);
    g.quadraticCurveTo(cx, cy, x1, y1);
    for (let k = 1; k < 12; k++) {
      const t = k / 12;
      const x = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * cx + t * t * x1;
      const y = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * cy + t * t * y1;
      const len = 8 * (1 - t) + 2;
      g.moveTo(x, y);
      g.lineTo(x + s * len * 0.5, y - len);
      g.moveTo(x, y);
      g.lineTo(x + s * len, y + len * 0.2);
    }
  }
  g.stroke();
}

/** Draws `draw` twice: the right half as is, the left mirrored about the body. */
function mirrored(g: CanvasRenderingContext2D, draw: () => void): void {
  for (const s of [1, -1]) {
    g.save();
    g.translate(HALF, 0);
    g.scale(s, 1);
    draw();
    g.restore();
  }
}

/** The colour plate (straight alpha) and its normal map, both W by H. */
export function paintMothPlate(): { color: HTMLCanvasElement; normal: HTMLCanvasElement } {
  const canvas = (): [HTMLCanvasElement, CanvasRenderingContext2D] => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    return [c, c.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D];
  };
  const [color, g] = canvas();
  mirrored(g, () => half(g, true));
  body(g, BRASS, BRASS_DARK);

  const [, h] = canvas();
  h.filter = `blur(${RELIEF.bevelBlurPx}px)`;
  h.fillStyle = `rgba(255,255,255,${RELIEF.bevel})`;
  mirrored(h, () => {
    h.fill(wingPath(FORE));
    h.fill(wingPath(HIND));
  });
  h.filter = 'blur(0.6px)';
  mirrored(h, () => half(h, false));
  body(h, `rgba(255,255,255,${RELIEF.body})`, 'rgba(255,255,255,0.6)');

  const hd = h.getImageData(0, 0, W, H).data;
  const at = (x: number, y: number): number => hd[(Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))) * 4 + 3]! / 255;
  const [normal, n] = canvas();
  const out = n.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const nx = (at(x - 1, y) - at(x + 1, y)) * 0.5 * RELIEF.strength;
      const ny = (at(x, y + 1) - at(x, y - 1)) * 0.5 * RELIEF.strength;
      const len = Math.hypot(nx, ny, 1);
      out.data.set([(nx / len) * 127.5 + 127.5, (ny / len) * 127.5 + 127.5, 255 / len, 255], (y * W + x) * 4);
    }
  }
  n.putImageData(out, 0, 0);
  return { color, normal };
}
