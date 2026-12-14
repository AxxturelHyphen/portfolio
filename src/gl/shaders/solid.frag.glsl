// Solid built things (src/gl/solid.material.ts), after common.glsl and lights.glsl: the stone tile laid on every face at
// its real scale in world space, so blocks that meet run on over the same stones, tinted and lit as the stone cutouts
// are (cutout.frag.glsl): the dusk ambient, the moon key and rim, the lanterns with the carried one's shadow, the night
// away from the visitor, the haze, the layer air and the paper floor. Opaque; the ground stones' and props' draw also
// sits on the shadow layer, so they cast the carried lantern's shadow too (gl/shadow.ts: depth only here). Each piece carries its paint (vTint, vLook,
// vGlow): which of the TILES it is laid with, at what scale, its top faces' lift, the grotto rock's marks and a light of
// its own (a lantern's warm glass, under the paper's shoulder).
uniform sampler2D uColor[TILES];
uniform sampler2D uNormal[TILES];
uniform float uTileM[TILES];   // metres per tile at its real scale
uniform vec4 uRect[TILES];     // the tile's uv rect on its atlas page
uniform vec4 uTile;            // y: normal map gain, z: the tile's uv inset (its outer texels fade)
uniform vec3 uCamPos;
uniform vec4 uHaze;        // haze rgb, density per metre past ROAM_HAZE_START
uniform float uShadowPass; // 1 while the ground stones and props draw the lantern's shadow map: depth only

in vec3 vWorld;
in vec3 vNormal;
in vec3 vDepth;
flat in vec3 vTint;
flat in vec4 vLook;
flat in vec3 vGlow;
out vec4 outColor;

// A sampler array takes constant indices only: one branch per slot (the gradients are explicit, so any branch is safe).
vec3 tileColor(int s, vec2 uv, vec2 dx, vec2 dy) {
  if (s == 0) return textureGrad(uColor[0], uv, dx, dy).rgb;
  if (s == 1) return textureGrad(uColor[1], uv, dx, dy).rgb;
  if (s == 2) return textureGrad(uColor[2], uv, dx, dy).rgb;
  if (s == 3) return textureGrad(uColor[3], uv, dx, dy).rgb;
  if (s == 4) return textureGrad(uColor[4], uv, dx, dy).rgb;
  if (s == 5) return textureGrad(uColor[5], uv, dx, dy).rgb;
  return textureGrad(uColor[6], uv, dx, dy).rgb;
}
vec2 tileNormal(int s, vec2 uv, vec2 dx, vec2 dy) {
  if (s == 0) return textureGrad(uNormal[0], uv, dx, dy).xy;
  if (s == 1) return textureGrad(uNormal[1], uv, dx, dy).xy;
  if (s == 2) return textureGrad(uNormal[2], uv, dx, dy).xy;
  if (s == 3) return textureGrad(uNormal[3], uv, dx, dy).xy;
  if (s == 4) return textureGrad(uNormal[4], uv, dx, dy).xy;
  if (s == 5) return textureGrad(uNormal[5], uv, dx, dy).xy;
  return textureGrad(uNormal[6], uv, dx, dy).xy;
}
// Every tile is alone on its page: its last mip is its mean.
vec3 tileMean(int s) {
  if (s == 0) return textureLod(uColor[0], vec2(0.5), 10.0).rgb;
  if (s == 1) return textureLod(uColor[1], vec2(0.5), 10.0).rgb;
  if (s == 2) return textureLod(uColor[2], vec2(0.5), 10.0).rgb;
  if (s == 3) return textureLod(uColor[3], vec2(0.5), 10.0).rgb;
  if (s == 4) return textureLod(uColor[4], vec2(0.5), 10.0).rgb;
  if (s == 5) return textureLod(uColor[5], vec2(0.5), 10.0).rgb;
  return textureLod(uColor[6], vec2(0.5), 10.0).rgb;
}

const float ROAM_HAZE_START = 7.0;
const float AMBIENT_GAIN = 1.6;
const vec2 KEY_WRAP = vec2(0.4, 0.15);   // the key's wrap past the terminator: soft moonlight, a firmer sun that models the stone
const float FILL = 0.6;
const float KNEE = 0.22;
const float CEIL = 0.36;
const vec2 FOOT_SHADE = vec2(0.14, 0.4);
const vec2 FOCUS_BACK = vec2(0.35, 1.6);
const float ROAM_FLOOR = 0.014;
const float ROAM_FLOOR_KNEE = 0.035;
// Edges seen edge-on darken toward the pencil, so a block's outline reads drawn, as the iron's bars do.
const vec3 GRAPHITE = vec3(0.011, 0.010, 0.012);
// Free roam: the moon's edge on the wall's coping and the pier caps: the heights (m) it grows over, its linear value on a
// top face and the share a side face of the coping keeps.
const vec2 MOON_EDGE_Y = vec2(3.08, 3.14);
const vec2 MOON_EDGE = vec2(0.055, 0.75);
// Free roam at night the wall stone takes form: the moon rakes along its face from the moon's side (RAKE: along, up,
// out; the tile's relief bent harder by RAKE_BUMP), the coping shades a band under it (COPE_Y: where it starts and is
// darkest, under the coping of the 3.2 m wall in content/garden.json; shortcut: one height, a lower wall misses the
// band), the plants in front break the foot into dappled shade up to PLANT_Y, and the carried lantern washes the wall.
const vec3 RAKE = vec3(0.8, 0.45, 0.3);
const float RAKE_GAIN = 2.4;
const float RAKE_AMBIENT = 0.5;   // the share of the flat sky fill the raking moon takes over
const float RAKE_BUMP = 1.2;
const vec3 COPE_Y = vec3(2.4, 3.1, 0.8);   // z: how dark at the coping
const vec3 PLANT_Y = vec3(0.6, 2.0, 0.7);   // the shade's top edge between x and y metres, z: how dark
const vec2 WASH = vec2(0.035, 6.5);
const vec2 GRAZE = vec2(0.05, 0.3);
const float GRAZE_INK = 0.35;
// The grotto's rock, drawn by hand: every facet its own tone of the stone (a cut-paper facet), thin darker strata
// running level through the rock, and pencil hatching laid across the faces where the lantern does not reach.
const float ROCK_DETAIL = 0.7;         // the share of the photo's own contrast kept
const float ROCK_HUE = 0.1;            // the share of the photo's own hue kept: the paint's tint sets the rock's colour
const vec2 FACET_TONE = vec2(0.9, 1.08);
const float STRATA_M = 0.42;          // height of one stratum
const float STRATA_INK = 0.55;
const float STRATA_LINE = 0.08;       // the line's share of a stratum
const float HATCH_PER_M = 7.0;
const float HATCH_INK = 0.14;
const vec2 HATCH_DARK = vec2(0.012, 0.07);   // lit luma under which the hatching is full and over which it is gone
// The grotto's one source, the same at every hour (world/grotto.ts GROTTO.shaft and the Coupé's place in
// content/beds/gruta.json, mirrored here): the shaft from the opening high in the back of the dome, pooled on the floor
// before the Coupé with a ragged rim, and the pool's bounce on the chamber round it, falling off into the dark. Water
// seeps down the walls in runnels and lies in patches on the floor: there the shaft and the lantern glint toward the
// eye. The Coupé and the visitor sit on the floor in a soft shade of their own.
const vec3 SHAFT_TOP = vec3(33.5, 2.45, -12.2);
const vec3 SHAFT_FOOT = vec3(33.15, 0.0, -10.75);
const vec2 SHAFT_R = vec2(0.3, 1.0);
const vec3 SHAFT_LIGHT = vec3(0.8, 0.74, 0.6);
const vec3 SHAFT_BOUNCE = vec3(0.95, 0.8, 0.6);
const float BOUNCE_REACH = 3.0;
const float WET_SPEC = 28.0;
const vec2 WET_GLINT = vec2(0.14, 0.1);   // the shaft's glint, the lantern's (share of its colour)
const vec4 CAR_FOOT = vec4(33.5, -11.75, 1.5, 0.34);   // centre x, z, half length, half depth (m)
const vec2 DOLL_FOOT = vec2(0.24, 0.18);
const vec2 FOOT_DARK = vec2(0.55, 0.5);   // under the Coupé, under the visitor
vec3 shaftLight(vec3 p, vec3 n, out float reach) {
  vec3 axis = SHAFT_FOOT - SHAFT_TOP;
  float len = length(axis);
  axis /= len;
  float t = dot(p - SHAFT_TOP, axis) / len;
  float d = length(p - SHAFT_TOP - axis * len * t) / mix(SHAFT_R.x, SHAFT_R.y, sat(t));
  float inside = (1.0 - smoothstep(0.65, 1.05, d + 0.35 * (valueNoise(p.xz * 4.0 + p.y) - 0.5))) * step(0.0, t);
  vec3 toPool = SHAFT_FOOT + vec3(0.0, 0.3, 0.0) - p;
  reach = 1.0 / (1.0 + dot(toPool, toPool) / (BOUNCE_REACH * BOUNCE_REACH));
  return SHAFT_LIGHT * inside * wrapLight(dot(n, -axis), 0.1) + SHAFT_BOUNCE * reach * wrapLight(dot(n, normalize(toPool)), 0.4);
}
vec3 wetGlint(vec3 p, vec3 n, vec3 v, float run, float reach) {
  float side = 1.0 - smoothstep(0.6, 0.9, abs(n.y));
  float wet = mix(smoothstep(0.66, 0.85, valueNoise(p.xz * 1.3)), smoothstep(0.55, 0.75, valueNoise(vec2(run * 7.0, p.y * 0.6))), side);
  vec3 l = uLamp[0].xyz - p;
  float lamp = max(uLamp[0].w, 0.0) * uDay.y * sat(1.0 - dot(l, l) / 9.0);
  float shaft = pow(sat(dot(reflect(-normalize(SHAFT_TOP - p), n), v)), WET_SPEC) * reach;
  float flame = pow(sat(dot(reflect(-normalize(l), n), v)), WET_SPEC) * lamp;
  return wet * (SHAFT_LIGHT * WET_GLINT.x * shaft + uLampColor * WET_GLINT.y * flame);
}
float footShade(vec3 p) {
  vec2 c = (p.xz - CAR_FOOT.xy) / CAR_FOOT.zw;
  vec2 d = (p.xz - uVisitor) / DOLL_FOOT;
  float low = 1.0 - smoothstep(0.08, 0.3, p.y);
  return 1.0 - low * (FOOT_DARK.x * exp(-2.0 * dot(c, c)) + FOOT_DARK.y * exp(-2.0 * dot(d, d)));
}
// A path slab (vLook.w 2): its tile calmed to fine grain, and the lanterns on its own value, desaturated and rolled off,
// so the tops read as the pale flagstones the ground painted, the brightest ground under the lantern.
const float PATH_DETAIL = 0.45;
const float PATH_HUE = 0.3;                    // the share of the tile's own (paper) hue kept: the slab's tint sets its colour
const vec3 PATH_LAMP = vec3(2.4, 0.45, 0.5);   // gain, the luma it rolls off toward, the share of the lamp's hue kept
// The garden wall and its base course (slots 0 and 1 off the rock) are laid here as coursed rubble in world space, so no
// patch of the photo tile ever repeats along a wall: bands of one tall course or two lower ones (BAND_M), stones of
// their own length (STONE_LEN, a share split in two), rounded at the corners and rolled back toward lime joints
// (BEVEL_M), so the key gives every stone a lit and a shaded side and the night's raking moon picks out the courses.
// Every stone takes its own tone, hue and wear, and the sandstone tile (slot 2) only as grain at a place of its own.
const float BAND_M = 0.46;
const vec2 STONE_LEN = vec2(1.2, 2.9);   // a stone's length over its course's height
const float SPLIT = 0.45;                // the share of stones split in two
const float ROUND_M = 0.07;
const float JOINT_M = 0.011;             // half the joint
const float BEVEL_M = 0.09;
const float BEVEL_TILT = 0.55;
const float BEVEL_NIGHT = 0.4;          // how much harder the raking moon bends it
const vec2 WARP = vec2(1.7, 0.045);      // the courses' waver: per metre, metres
const float BASE_SIZE = 1.35;            // the base course's stones, larger
const float GRAIN_M = 0.9;               // metres per sandstone tile laid as grain
const float GRAIN = 0.6;
const vec3 LIME = vec3(1.2, 1.15, 1.04);
const float JOINT_DARK = 0.68;
// The dressed stone (slot 2: copings, piers, caps, the pond rim) keeps this share of its tile's blotches.
const float DRESSED_DETAIL = 0.5;
// By day a masonry face turned from the sun takes this much more of the sky, so it sits near half the lit face's value.
const float SHADE_FILL = 1.0;
// Water's marks: streaks under the coping (to COPE_Y.y, the full wall's), damp and moss rising unevenly from the foot,
// higher on the faces turned from the noon sun (NOON: its way across the ground).
const float DRIP = 0.3;
const vec2 DAMP_Y = vec2(0.35, 1.3);
const float DAMP_NORTH = 0.5;
const float DAMP = 0.3;
const vec3 MOSS_TINT = vec3(0.4, 0.46, 0.33);
const vec2 NOON = vec2(-0.707, 0.707);
vec4 laid(vec2 q, out vec2 dir) {
  q += (vec2(valueNoise(q * WARP.x + 11.0), valueNoise(q * WARP.x + 23.0)) - 0.5) * 2.0 * WARP.y;
  float band = floor(q.y / BAND_M);
  float hb = hash12(vec2(band, 3.7));
  float y0 = band * BAND_M;
  float h = BAND_M;
  if (hb > 0.45) {
    float s = mix(0.4, 0.6, fract(hb * 9.1)) * BAND_M;
    if (q.y - y0 < s) h = s; else { y0 += s; h = BAND_M - s; }
  }
  float hc = hash12(vec2(y0 * 13.0, 1.9));
  float len = h * mix(STONE_LEN.x, STONE_LEN.y, hc);
  float uu = q.x + hc * 31.0;
  float x0 = floor(uu / len) * len;
  float w = len;
  float hs = hash12(vec2(x0 * 3.1, y0 * 7.3));
  if (hs < SPLIT) {
    float s = mix(0.35, 0.65, hs / SPLIT) * len;
    if (uu - x0 < s) w = s; else { x0 += s; w = len - s; }
  }
  vec2 half_ = vec2(w, h) * 0.5;
  vec2 c = vec2(uu - x0, q.y - y0) - half_;
  float r = min(ROUND_M, min(half_.x, half_.y));
  vec2 d = abs(c) - half_ + r;
  vec2 m = max(d, 0.0);
  dir = m.x + m.y > 0.0 ? normalize(m) * sign(c) : (d.x > d.y ? vec2(sign(c.x), 0.0) : vec2(0.0, sign(c.y)));
  return vec4(hash12(vec2(x0, y0) * 1.37 + 0.5), r - length(m) - min(max(d.x, d.y), 0.0), w, h);
}

// Level faces (the floor) keep one tone: their facets only tilt a little and would flicker as a chequer.
float facetTone(vec3 p) {
  vec3 g = normalize(cross(dFdx(p), dFdy(p)));
  float tone = mix(FACET_TONE.x, FACET_TONE.y, hash12(floor(g.xz * 9.0) + floor(g.y * 9.0) * 17.0));
  return mix(tone, 1.0, smoothstep(0.8, 0.95, abs(g.y)));
}
float strata(vec3 p, float side) {
  float y = p.y / STRATA_M + 0.3 * sin(p.x * 0.9 + p.z * 0.6) + 0.12 * sin(p.x * 2.3 - p.z * 1.7) + 0.35 * valueNoise(p.xz * 1.7 + p.y);
  float d = abs(fract(y) - 0.5) * 2.0;
  float w = fwidth(y) * 2.0;
  return 1.0 - STRATA_INK * side * smoothstep(1.0 - STRATA_LINE - w, 1.0 - STRATA_LINE * 0.3, d);
}
vec3 hatch(vec3 lit, vec2 q) {
  float s = (q.x + q.y) * HATCH_PER_M;
  float line = 1.0 - smoothstep(0.18, 0.18 + fwidth(s) * 1.5, abs(fract(s) - 0.5));
  float ink = HATCH_INK * (1.0 - smoothstep(HATCH_DARK.x, HATCH_DARK.y, luma(lit)));
  return mix(lit, GRAPHITE, ink * line);
}

vec3 paperShoulder(vec3 c) {
  float m = max(max(c.r, c.g), max(c.b, 1e-4));
  float rolled = m < KNEE ? m : KNEE + (CEIL - KNEE) * (1.0 - exp(-(m - KNEE) / (CEIL - KNEE)));
  return c * (rolled / m);
}

void main() {
  outColor = vec4(0.0);
  if (uShadowPass > 0.5) return;
  vec3 n = normalize(vNormal);
  vec3 a = abs(n);
  // The face's own plane: tops take x, z; sides take their run and height. t, b: the tile's u and v in world space.
  vec3 t = a.y > max(a.x, a.z) ? vec3(1.0, 0.0, 0.0) : normalize(vec3(n.z, 0.0, -n.x));
  vec3 b = a.y > max(a.x, a.z) ? vec3(0.0, 0.0, 1.0) : vec3(0.0, -1.0, 0.0);
  int slot = int(vLook.x + 0.5);
  float rock = step(0.5, vLook.w) * step(vLook.w, 1.5);
  float path = step(1.5, vLook.w);
  float metres = uTileM[slot] * vLook.y;
  vec4 rect = uRect[slot];
  vec2 p = vec2(dot(vWorld, t), dot(vWorld, b)) / metres;
  vec2 span = (rect.zw - rect.xy) * (1.0 - 2.0 * uTile.z);
  vec2 uv = rect.xy + (rect.zw - rect.xy) * uTile.z + fract(p) * span;
  vec2 dx = dFdx(p) * span;
  vec2 dy = dFdy(p) * span;
  vec3 tex = tileColor(slot, uv, dx, dy);
  // The rock's marks are worked out on every piece (their derivatives must be), kept only on the rock: the photo's
  // blotches calmed toward the tile's mean, a tone per facet and the strata.
  float tone = facetTone(vWorld);
  float layered = strata(vWorld, 1.0 - smoothstep(0.6, 0.9, a.y));
  if (rock > 0.5) {
    tex = mix(tileMean(slot), tex, ROCK_DETAIL);
    tex = mix(vec3(luma(tex)), tex, ROCK_HUE) * tone * layered;
  }
  if (slot == 2 && rock + path < 0.5) tex = mix(tileMean(2), tex, DRESSED_DETAIL);
  if (path > 0.5) {
    tex = mix(tileMean(slot), tex, PATH_DETAIL);
    tex = mix(vec3(luma(tex)), tex, PATH_HUE);
  }
  vec3 albedo = tex * vTint * (1.0 + vLook.z * smoothstep(0.6, 0.95, n.y));
  vec3 ng = n;
  float wall = float(slot <= 1) * (1.0 - rock) * (1.0 - path) * (1.0 - smoothstep(0.3, 0.6, a.y));
  float wallNight = wall * uEye.z * (1.0 - uDay.x);
  vec2 nxy = tileNormal(slot, uv, dx, dy) * 2.0 - 1.0;
  float u = dot(vWorld, t);
  vec2 q = vec2(u, -dot(vWorld, b)) / (slot == 1 ? BASE_SIZE : 1.0);
  vec2 qx = dFdx(q);
  vec2 qy = dFdy(q);
  vec3 bend = vec3(0.0);
  if (slot <= 1 && rock + path < 0.5) {
    vec2 dir;
    vec4 st = laid(q, dir);
    float depth = st.y + (valueNoise(q * 18.0 + st.x * 40.0) - 0.5) * 0.016;
    float aa = 0.7 * max(length(qx), length(qy));
    float joint = JOINT_M * mix(0.6, 1.5, valueNoise(q * 9.0));
    float stone = smoothstep(joint - aa, joint + aa, depth);
    float roll = 1.0 - smoothstep(0.0, BEVEL_M, depth - joint);
    vec4 gr = uRect[2];
    vec2 gs = (gr.zw - gr.xy) * (1.0 - 2.0 * uTile.z);
    vec2 guv = gr.xy + (gr.zw - gr.xy) * uTile.z + fract((q + hash22(vec2(st.x * 91.0, 7.0)) * 8.0) / GRAIN_M) * gs;
    vec2 gx = qx / GRAIN_M * gs;
    vec2 gy = qy / GRAIN_M * gs;
    vec3 grain = mix(vec3(1.0), textureGrad(uColor[2], guv, gx, gy).rgb / max(tileMean(2), vec3(1e-3)), GRAIN);
    nxy = textureGrad(uNormal[2], guv, gx, gy).xy * 2.0 - 1.0;
    float h2 = fract(st.x * 7.13);
    float h3 = fract(st.x * 31.7);
    vec3 hue = mix(mix(vec3(1.06, 1.0, 0.9), vec3(0.94, 0.98, 1.04), h2), vec3(0.98, 1.01, 0.95), step(0.82, h3));
    float tone = mix(0.8, 1.14, st.x) * (0.86 + 0.28 * fbm3(q * 0.3)) * (h3 > 0.92 ? 1.14 : 1.0);
    vec3 body = tileMean(0) * vTint;
    albedo = mix(body * LIME * JOINT_DARK, body * hue * tone * grain * mix(1.0, 0.9, roll), stone);
    float y = vWorld.y;
    float north = sat(0.5 - 0.5 * dot(normalize(ng.xz + vec2(1e-4, 0.0)), NOON));
    float streak = smoothstep(0.5, 0.8, valueNoise(vec2(u * 6.0, y * 0.5)));
    float drip = max(streak * smoothstep(COPE_Y.y - mix(0.3, 1.1, valueNoise(vec2(u * 1.3, 5.0))), COPE_Y.y - 0.05, y),
      0.6 * smoothstep(COPE_Y.y - 0.2, COPE_Y.y, y));
    float foot = mix(DAMP_Y.x, DAMP_Y.y, fbm3(vec2(u * 0.5, 0.3))) + DAMP_NORTH * north;
    float damp = 1.0 - smoothstep(foot - 0.35, foot, y);
    float moss = sat(damp * smoothstep(0.42, 0.66, fbm3(q * 2.2 + 3.0)) + damp * (1.0 - stone) * 0.7 + drip * north * 0.4);
    vec4 mr = uRect[3];
    vec2 ms = (mr.zw - mr.xy) * (1.0 - 2.0 * uTile.z);
    vec2 muv = mr.xy + (mr.zw - mr.xy) * uTile.z + fract(vec2(u, y) / uTileM[3]) * ms;
    vec3 mossy = textureGrad(uColor[3], muv, qx / uTileM[3] * ms, qy / uTileM[3] * ms).rgb * MOSS_TINT;
    albedo = mix(albedo * (1.0 - DRIP * drip - DAMP * damp), mossy, moss * 0.85);
    bend = (t * dir.x - b * dir.y) * BEVEL_TILT * roll * stone;
  }
  n = normalize(n + (t * nxy.x - b * nxy.y) * uTile.y * (1.0 + RAKE_BUMP * wallNight) + bend * (1.0 + BEVEL_NIGHT * wallNight));

  vec3 night = nightOf(vWorld);
  vec3 ambient = skyFill(n) * AMBIENT_GAIN * (1.0 + FILL * fillAt(vDepth.x));
  if (slot <= 2 && rock + path < 0.5) ambient *= 1.0 + SHADE_FILL * uDay.x * (1.0 - sat(2.0 * dot(ng, uMoonDir)));
  vec3 key = keyLight(vWorld, n, mix(KEY_WRAP.x, KEY_WRAP.y, uDay.x));
  vec3 along = vec3(uMoonDir.x, 0.0, uMoonDir.z) * (1.0 - abs(ng.y));
  along = normalize(along - ng * dot(along, ng) + vec3(1e-4, 0.0, 0.0));
  vec3 rake = normalize(along * RAKE.x + vec3(0.0, RAKE.y, 0.0) + ng * RAKE.z);
  // The raking moon stays clear of the night away from the visitor, so the far wall keeps its courses over the air.
  vec3 raked = neutralise(uMoonColor) * sat(dot(n, rake)) * RAKE_GAIN * wallNight;
  key *= 1.0 - wallNight;
  ambient *= 1.0 - RAKE_AMBIENT * wallNight;
  float plantTop = mix(PLANT_Y.x, PLANT_Y.y, fbm3(vec2(u * 0.45, 1.7)));
  float dapple = mix(0.45, 1.0, valueNoise(vec2(u, vWorld.y) * 3.2));
  raked *= 1.0 - (COPE_Y.z * sq(smoothstep(COPE_Y.x, COPE_Y.y, vWorld.y))
    + PLANT_Y.z * dapple * (1.0 - smoothstep(plantTop - 0.4, plantTop, vWorld.y)));
  vec3 rim = uRimColor * sq(max(dot(n, uMoonBack), 0.0)) * 2.0;
  // The grotto's rock takes the shaft, never the sky's key: a cave is as dim at noon as at night.
  float reach = 0.0;
  vec3 shaft = vec3(0.0);
  if (rock > 0.5) shaft = shaftLight(vWorld, n, reach);
  key *= 1.0 - rock;
  rim *= 1.0 - rock;
  vec3 dw = uLamp[0].xyz - vWorld;
  vec3 hand = handLights(vWorld, n) + lampLights(vWorld, n) + inviteLights(vWorld, n)
    + uLampColor * uDay.y * wall * max(uLamp[0].w, 0.0) * WASH.x * sq(sat(1.0 - dot(dw, dw) / (WASH.y * WASH.y))) * wrapLight(dot(n, normalize(dw)), 0.2);
  vec3 handLit = keyLit(albedo, hand);
  if (path > 0.5) {
    vec3 l = vec3(luma(albedo)) * hand * PATH_LAMP.x;
    l = mix(vec3(luma(l)), l, PATH_LAMP.z);
    handLit = l / (1.0 + luma(l) / PATH_LAMP.y);
  }
  vec3 lit = paperShoulder(albedo * ((ambient + key + rim) * night + raked) + handLit + keyLit(albedo, shaft) + vGlow);
  lit *= 1.0 - FOOT_SHADE.y * uEye.z * (1.0 - smoothstep(0.0, FOOT_SHADE.x, vWorld.y));
  float edge = (1.0 - rock) * (1.0 - path) * uEye.z * smoothstep(MOON_EDGE_Y.x, MOON_EDGE_Y.y, vWorld.y) * mix(MOON_EDGE.y, 1.0, smoothstep(0.6, 0.95, normalize(vNormal).y));
  vec3 moon = neutralise(uMoonColor);
  lit += moon / max(luma(moon), 1e-3) * MOON_EDGE.x * edge;
  vec3 hatched = hatch(lit, p * metres);
  vec3 v = normalize(uCamPos - vWorld);
  if (rock > 0.5) lit = hatched * footShade(vWorld) + wetGlint(vWorld, n, v, u, reach);

  float hazed = 1.0 - exp(-max(vDepth.x - ROAM_HAZE_START, 0.0) * uHaze.w);
  vec3 haze = neutralise(uHaze.rgb);
  float back = uFocusBack.w * smoothstep(FOCUS_BACK.x, FOCUS_BACK.y, vDepth.x - vDepth.z);
  lit = layerAir(mix(lit, haze, hazed), vDepth.x - vDepth.y, back);
  vec3 hazeHue = mix(vec3(1.0), haze / max(luma(haze), 1e-3), 0.5);
  lit += hazeHue * ROAM_FLOOR * uEye.z * (1.0 - smoothstep(0.0, ROAM_FLOOR_KNEE, luma(lit)));
  // Not on the dressed and laid stone (slots 0 to 2): a pier's side seen edge-on would ink into a long dark line.
  float inked = slot <= 2 && rock + path < 0.5 ? 0.0 : GRAZE_INK;
  lit = mix(lit, GRAPHITE, inked * (1.0 - smoothstep(GRAZE.x, GRAZE.y, abs(dot(normalize(vNormal), v)))) * (1.0 - hazed));
  outColor = vec4(lit, 1.0);
}
