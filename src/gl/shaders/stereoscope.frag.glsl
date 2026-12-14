// The stereoscope portrait (src/gl/stereoscope.ts), after common.glsl and lights.glsl: a buff paper mount with an inked,
// round-cornered window, and in it the hand-tinted print. The print's alpha is its depth (0.5 paper, 1 nearest): the
// window looks into it from one eye, then the other, gliding between the two and resting on each (uWiggle 0 holds the
// middle view). Lit as the dial is (dial.frag.glsl): the sky's fill, the key, the lanterns and the night.
uniform sampler2D uPrint;
uniform float uWiggle;
uniform float uTime;
uniform vec2 uSize;   // the card, metres

in vec2 vDisc;
in vec3 vWorld;
in float vDepth;
out vec4 outColor;

const vec2 WINDOW = vec2(0.42, 0.504);   // metres, the print's own aspect
const float TOP = 0.035;
const float CORNER = 0.03;
const float SHIFT = 0.03;                // the wiggle's reach, in print widths per unit depth
const float PERIOD = 2.6;                // seconds, both views
const vec3 CARD = vec3(0.76, 0.68, 0.53);
const vec3 CARD_EDGE = vec3(0.6, 0.52, 0.4);
const vec3 INK = vec3(0.24, 0.21, 0.2);
const float AMBIENT_GAIN = 1.6;
const float FILL = 0.6;
const vec2 KEY_WRAP = vec2(0.4, 0.15);
const float KNEE = 0.22;
const float CEIL = 0.36;

float boxDist(vec2 p, vec2 half_, float r) {
  vec2 q = abs(p) - half_ + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

vec3 paperShoulder(vec3 c) {
  float m = max(max(c.r, c.g), max(c.b, 1e-4));
  float rolled = m < KNEE ? m : KNEE + (CEIL - KNEE) * (1.0 - exp(-(m - KNEE) / (CEIL - KNEE)));
  return c * (rolled / m);
}

vec3 card(vec2 p) {
  vec2 centre = vec2(0.5 * uSize.x, uSize.y - TOP - 0.5 * WINDOW.y);
  float d = boxDist(p - centre, 0.5 * WINDOW, CORNER);
  vec2 edge = min(p, uSize - p);
  vec3 c = mix(CARD_EDGE, CARD, smoothstep(0.0, 0.05, min(edge.x, edge.y)));
  float aa = fwidth(d);
  vec2 uv = (p - centre) / WINDOW + 0.5;
  float view = uWiggle * (2.0 * smoothstep(-0.4, 0.4, sin(uTime * 6.28318531 / PERIOD)) - 1.0);
  float depth = texture(uPrint, uv).a * 2.0 - 1.0;
  vec3 print = texture(uPrint, uv + vec2(view * SHIFT * (depth - 0.4), 0.0)).rgb;
  c = mix(c, print, 1.0 - smoothstep(-aa, aa, d));
  float rule = abs(d - 0.006);
  return mix(c, INK, 0.7 * (1.0 - smoothstep(0.0015, 0.0015 + fwidth(rule), rule)));
}

void main() {
  vec3 albedo = pow(card((vDisc * 0.5 + 0.5) * uSize), vec3(2.2));
  vec3 n = vec3(0.0, 0.0, 1.0);
  vec3 ambient = skyFill(n) * AMBIENT_GAIN * (1.0 + FILL * fillAt(vDepth));
  vec3 key = keyLight(vWorld, n, mix(KEY_WRAP.x, KEY_WRAP.y, uDay.x));
  vec3 hand = handLights(vWorld, n) + lampLights(vWorld, n) + inviteLights(vWorld, n);
  outColor = vec4(paperShoulder(albedo * (ambient + key) * nightOf(vWorld) + keyLit(albedo, hand)), 1.0);
}
