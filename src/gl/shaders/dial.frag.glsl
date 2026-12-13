// The sundial's phenakistoscope disc (src/gl/dial.ts, world/sundial.ts), after common.glsl and lights.glsl: a paper
// disc of FRAMES sectors, each one frame of a paper-cut bloom opening and closing on its stem, slits cut in the rim and
// a rosette at the hub. uDial.x is the disc's turn and uDial.y the loop's phase, both in sectors; uDial.z smears what
// turns fast. At rest the frames stand round the disc as a still mandala. Spun up, the strobe locks: the turn stops and
// every sector plays the loop in place, the phase picking the frame (and the pose between two frames, so the loop runs
// on every display frame). The papers keep near the disc's own value, so one frame differs softly from the next. Lit as
// the stone it is set in (solid.frag.glsl): the sky's fill, the key, the lanterns and the night away from the visitor.
uniform vec4 uDial;

in vec2 vDisc;
in vec3 vWorld;
in float vDepth;
out vec4 outColor;

const float FRAMES = 12.0;
const float TAU = 6.28318531;
const float SECTOR = TAU / FRAMES;
const float RING = 0.62;   // the frames' circle, in disc radii
const float CELL = 0.2;    // a frame's half size, in disc radii
const float HUB = 0.33;
const float RIM = 0.88;
const vec3 PAPER = vec3(0.84, 0.77, 0.64);
const vec3 RIM_PAPER = vec3(0.74, 0.70, 0.61);
const vec3 ROSE = vec3(0.80, 0.57, 0.54);
const vec3 ROSE_DEEP = vec3(0.70, 0.48, 0.47);
const vec3 SAGE = vec3(0.60, 0.67, 0.53);
const vec3 MOSS = vec3(0.47, 0.55, 0.42);
const vec3 OCHRE = vec3(0.84, 0.68, 0.42);
const vec3 INK = vec3(0.24, 0.21, 0.2);
const vec3 SLIT = vec3(0.3, 0.29, 0.27);
const vec3 BLUR = vec3(0.84, 0.74, 0.64);   // the frames' ring seen turning fast: its papers run together
const float AMBIENT_GAIN = 1.6;
const float FILL = 0.6;
const vec2 KEY_WRAP = vec2(0.4, 0.15);
const float KNEE = 0.22;
const float CEIL = 0.36;

// Coverage of a shape whose signed distance is d (negative inside), antialiased over the pixel.
float cover(float d) { float w = fwidth(d); return 1.0 - smoothstep(-w, w, d); }
// An ink line `w` wide along d's zero.
float inkLine(float d, float w) { float a = fwidth(d); return 1.0 - smoothstep(w - a, w + a, abs(d)); }
// p in the frame whose x axis is turned by a.
vec2 turned(vec2 p, float a) { float c = cos(a); float s = sin(a); return vec2(c * p.x + s * p.y, c * p.y - s * p.x); }
// Distance to a petal or leaf: an ellipse `len` long and `wid` wide from the origin along +x.
float petal(vec2 p, float len, float wid) {
  vec2 r = vec2(len * 0.5, wid);
  return (length((p - vec2(r.x, 0.0)) / r) - 1.0) * min(r.x, r.y);
}
// A ring of n petals about the origin, the first along `turn`: the petal the point's angle falls to.
float corolla(vec2 p, float n, float turn, float len, float wid) {
  float sec = TAU / n;
  float a = mod(atan(p.y, p.x) - turn + sec * 0.5, sec) - sec * 0.5;
  return petal(length(p) * vec2(cos(a), sin(a)), len, wid);
}

// One frame at loop phase t (0..1) in its cell's own space (x across, y out from the hub, -1..1): a bud on its stem
// opens to a six-petalled bloom and closes again, turning one petal on over the loop, its leaves lifting as it opens.
vec3 bloom(vec2 q, float t, vec3 c) {
  float open = 0.5 - 0.5 * cos(TAU * t);
  float sway = 0.05 * sin(TAU * t);
  vec2 head = vec2(sway, 0.02 + 0.16 * open);
  float stemX = sway * (q.y + 0.95) / (head.y + 0.95);
  c = mix(c, MOSS, cover(max(abs(q.x - stemX) - 0.03, max(-0.95 - q.y, q.y - head.y))));
  vec2 base = q - vec2(stemX, -0.72);
  float lift = 0.3 + 0.35 * open;
  float leaf = min(petal(turned(base, lift), 0.42, 0.1), petal(turned(vec2(-base.x, base.y), lift), 0.42, 0.1));
  c = mix(c, SAGE, cover(leaf));
  vec2 h = q - head;
  float len = 0.3 + 0.44 * open;
  float spin = TAU * 0.25 + TAU * t / 6.0;
  float outer = corolla(h, 6.0, spin, len, len * 0.22);
  c = mix(c, ROSE, cover(outer));
  c = mix(c, INK, 0.45 * inkLine(outer, 0.012));
  c = mix(c, ROSE_DEEP, cover(corolla(h, 6.0, spin + TAU / 12.0, len * 0.55, len * 0.13)));
  return mix(c, OCHRE, cover(length(h) - 0.06 - 0.04 * open));
}

vec3 paperShoulder(vec3 c) {
  float m = max(max(c.r, c.g), max(c.b, 1e-4));
  float rolled = m < KNEE ? m : KNEE + (CEIL - KNEE) * (1.0 - exp(-(m - KNEE) / (CEIL - KNEE)));
  return c * (rolled / m);
}

// The disc's paper at p (-1..1 across it, inside the unit circle), before light.
vec3 disc(vec2 p) {
  float r = length(p);
  float g = atan(p.y, p.x) / SECTOR - uDial.x;
  vec3 c = PAPER;
  // The frames: sector k shows frame k of the loop, advanced by the phase.
  float k = floor(g);
  vec2 q = vec2((fract(g) - 0.5) * SECTOR * r, r - RING) / CELL;
  c = bloom(q, fract((k + uDial.y) / FRAMES), c);
  c = mix(c, BLUR, uDial.z * step(HUB, r) * (1.0 - step(RIM, r)));
  // The hub's rosette turns with the disc.
  c = mix(c, SAGE, cover(corolla(turned(p, uDial.x * SECTOR), FRAMES, 0.0, 0.28, 0.05)) * (1.0 - step(HUB, r)));
  c = mix(c, OCHRE, cover(r - 0.07));
  // The rim, a slit cut through it at every sector's edge (smeared with the frames).
  c = mix(c, RIM_PAPER, cover(RIM - r));
  float slit = abs(fract(g + 0.5) - 0.5) * SECTOR * r;
  c = mix(c, SLIT, cover(slit - 0.022) * cover(RIM + 0.03 - r) * (1.0 - uDial.z));
  return mix(c, INK, 0.6 * max(max(inkLine(r - HUB, 0.006), inkLine(r - RIM, 0.006)), inkLine(r - 0.99, 0.01)));
}

void main() {
  if (length(vDisc) > 1.0) discard;
  vec3 albedo = pow(disc(vDisc), vec3(2.2));
  vec3 n = vec3(0.0, 0.0, 1.0);
  vec3 ambient = skyFill(n) * AMBIENT_GAIN * (1.0 + FILL * fillAt(vDepth));
  vec3 key = keyLight(vWorld, n, mix(KEY_WRAP.x, KEY_WRAP.y, uDay.x));
  vec3 hand = handLights(vWorld, n) + lampLights(vWorld, n) + inviteLights(vWorld, n);
  outColor = vec4(paperShoulder(albedo * (ambient + key) * nightOf(vWorld) + keyLit(albedo, hand)), 1.0);
}
