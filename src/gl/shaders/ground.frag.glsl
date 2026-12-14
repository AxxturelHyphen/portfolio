// Ground (common.glsl and lights.glsl prepended): earth with a value ramp toward the wall, moss at the wall foot and in
// the joints, a flagstone path from the baked distance field, puddles that mirror the sky, the moon glint and the hand
// light with a ripple under the cursor, and an engraver's line screen so the photo stone reads as print. Linear output.
uniform sampler2D uStone;      // photo stone (plate pass reads its luminance)
uniform sampler2D uStoneN;     // its normal map
uniform float uStoneOn;
uniform vec4 uPuddle[12];      // x, z, radius x, radius z
uniform int uPuddles;
uniform vec3 uCamPos;
uniform vec3 uSkyTop;
uniform vec3 uSkyHorizon;
uniform vec3 uMoonBody;
uniform vec4 uHaze;
uniform float uTime;
uniform mat4 uViewProj;

in vec3 vWorld;
in float vDepth;
out vec4 outColor;

const vec3 EARTH = vec3(0.031, 0.025, 0.012);        // #312c1c bare earth
const vec3 MOSS_FLOOR = vec3(0.025, 0.042, 0.034);   // #2c3a33 moss patches, 1.5 to 3 m across
// Free roam only: dark loam in the beds behind the bank front, pale worn earth along the path, and the lawn between,
// a wash drifting from olive to sage with a drier straw tone in broad drifts, so the ground reads as a planted garden.
const vec3 SOIL = vec3(0.036, 0.024, 0.013);          // #352a1e dark loam
const vec3 WORN_EARTH = vec3(0.050, 0.041, 0.028);    // #3f3a2f trodden earth either side of the stones
const vec2 WORN_EDGE = vec2(0.86, 0.22);              // its border's distance from the path centre and wobble (m)
const vec2 BED_EDGE = vec2(-1.1, 0.3);                // z of the beds' front (the bank's, core/terrain.ts) and its wobble (m)
const vec3 LAWN_SAGE = vec3(0.9, 1.04, 1.14);         // the lawn's cooler tone, at the same value
const vec3 LAWN_DRY = vec3(1.35, 1.0, 0.55);          // the drier lawn tone: toward straw at the same value
const float LAWN_DRY_SCALE = 0.32;
const float LAWN_NAP = 0.3;                           // the lawn's combed nap, 160 by 34 per metre
const float EDGE_INK = 0.3;                           // a border's drawn line and pooled pigment, as a darkening
const float WASH_POOL = 30.0;                         // the second wash's pooled edge: falloff per unit of its noise (about 4 cm)
const float EDGE_W = 0.01;                            // the line's width (m)
const float POOL_W = 0.04;                            // how far the pooled pigment reaches into a wash (m)
const float TOOTH = 0.48;                             // the paper's tooth, 60 to 640 per metre
const vec3 PAPER = vec3(0.075, 0.066, 0.05);          // #4d4840 under the ground's light: the paper the washes lie on
const float PAPER_SHOW = 0.3;
const float GRIT = 90.0;                              // the soil's specks per metre, dark and pale
const float GRIT_CONTRAST = 0.3;
const float PEBBLE = 0.45;                            // a pebble's lift over the soil (some cells of 11 per metre)
const float SUN_KEEP = 0.3;                           // the key a cast shadow keeps on the ground: a wash of shade, not a stain
const float CASTER_H = 1.1;                           // a sun shadow is kept only if the ray reaches this height inside the frame
const float ROAM_FILL_GREY = 0.6;                     // share of the near fill's cool cast taken out under roam
// Free roam walks on the near lawn the rail keeps dark to frame its beds: there the lawn is an olive grass green over
// warm earth, darkened toward the lens only to ROAM_NEAR_DIM, and the near fill lights the ground's own colours
// (ROAM_FILL_LIT times its albedo) instead of laying the ambient's grey over them.
const vec3 ROAM_LAWN = vec3(0.034, 0.037, 0.022);     // #353727 a muted olive lawn
const vec3 WASH = vec3(0.94, 1.0, 0.92);              // the lawn's second wash, over the first
const float WORN_BAY = 0.45;                          // how far its bays reach into the lawn (m)
const float ROAM_NEAR_DIM = 0.75;
const float ROAM_FILL_LIT = 10.0;
const float PATCH_SCALE = 0.45;                       // fbm frequency per metre
const float PATCH_CONTRAST = 0.25;
// Under real slabs the joints are soil and moss, not a black gap: the noise scale that shares them out.
const float JOINT_SCALE = 5.0;
const float MIRROR_CHROMA = 0.25;                     // a puddle keeps this share of the sky's hue: wet earth, never a violet stain
uniform float uWallZ;                                 // content/garden.json ground.wall.z
uniform vec4 uEnclose;                                // free roam: the closed garden x0, z0, x1, z1; x1 < x0 on the rail
uniform float uMarch;                                 // the relief march through the slabs: 1, or 0 on the low tier
uniform float uSlabSolid;                             // 1: the slabs are real stones (gl/slabs.ts) and the path here is their mortar
const vec3 HEDGE_FOOT = vec3(0.008, 0.017, 0.013);    // #22352e in deep shade: the ground beyond the walls
const float WALL_FADE = 0.4;                          // soft dark join where the ground meets the wall
const vec2 WALL_AO = vec2(0.45, 0.6);                 // free roam: occlusion along the end walls and the kerb, depth and reach (m)
const vec3 POOL_SHAPE = vec3(0.35, 1.5, 0.75);        // the hand's throw: shift into the scene, length, width (radii)
const float POOL = 0.45;
const float POOL_GREY = 0.8;
const float LAMP_CEIL = 0.26;                         // linear luma the lantern pools on the ground roll off toward
const float CARRIED_POOL = 1.35;                      // the carried lantern's pool leads every other light on the ground
const float LAMP_GREEN_FADE = 0.8;                    // how far the moss under a lantern pool loses its green
const float LAMP_GRAIN = 0.35;
const float INVITE_POOL = 2.0;                        // a project flower's pool on the ground at its foot
const float LAMP_LAWN = 0.08;                         // the darkest value a lantern sees on the lawn: light on grass, no smudge
const float GROUND_DAY = 2.4;                         // the ground's ramp under daylight, as a gain on its night colours
const float GROUND_FILL = 0.4;                        // the near fill on the ground, as a share of the place ambient                        // how much the ground's own grain breaks up a lantern pool
uniform float uHandThrow;                             // 0 until a pointer arrives: a hand at rest throws no pool
const vec3 STONE = vec3(0.060, 0.055, 0.052);
const vec3 MOSS_SHADE = vec3(0.016, 0.054, 0.028);   // #21422f
const vec3 MOSS_MID = vec3(0.044, 0.118, 0.073);     // #3b614c
const vec3 GRASS = vec3(0.010, 0.026, 0.014);
const float HALF_WIDTH = 0.55;                        // a 1.1 m path
const float CELL = 0.42;                              // flagstone size
const float STONE_REACH = HALF_WIDTH + CELL * 0.6;    // the farthest a stone reaches from the path centre
const float SLAB_GAP = 0.008;                         // half the dark gap between slabs (m)
const float SLAB_BEVEL = 0.022;                       // their soft rounded rim (m)
const int RELIEF_STEPS = 6;                           // parallax march through the slabs
const float RELIEF_REACH = 0.3;                       // how far past the slabs the march still runs (m)
const float CUT_SHADE = 0.6;                          // a slab's cut face against its top
const float MORTAR_DARK = 0.3;                        // under real slabs: the joints stay darker in a lantern's pool
const float PITCH = 0.012;                            // line screen on the ground: 12 mm
const float LINE_CONTRAST = 0.22;
const float GLINT_AZ = 0.1047;                        // 6 degrees
const float GLINT = 0.16;                             // the moon streak in a puddle, broken into dashes
const float WET_CEILING = 0.3;                        // nothing in the water above display luma about 150
const float HAZE_START = 3.0;
const float ROAM_HAZE_START = 7.0;                   // free roam sees the wall from 13 m: its haze starts later
const float FIELDS_DEPTH = 34.0;                     // metres past the wall where the fields meet the horizon sky
const float FIELDS_NEAR = 0.22;                       // share of the horizon sky in the near fields (a dusk silhouette)
const float FIELDS_FAR = 0.6;
const float FIELDS_CHROMA = 0.45;                     // the fields keep under half the sky's hue: land, not water
const float GROUND_ALBEDO = 3.2;                     // night ramp to what the warm lights see (keeps the texture)

// Voronoi: x = distance to the nearest centre, y = distance to the border (F2 - F1 style), zw = nearest cell id.
vec4 voronoi(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  float d1 = 8.0, d2 = 8.0;
  vec2 id = vec2(0.0), c1 = vec2(0.0);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 o = g + 0.15 + 0.7 * hash22(i + g) - f;
      float d = dot(o, o);
      if (d < d1) { d2 = d1; d1 = d; id = i + g; c1 = o; }
      else if (d < d2) { d2 = d; }
    }
  }
  return vec4(sqrt(d1), sqrt(d2) - sqrt(d1), id);
}

vec4 flagstone(vec2 p) {
  vec2 warp = 0.22 * (vec2(valueNoise(p * 3.1), valueNoise(p * 3.1 + 17.0)) - 0.5);
  return voronoi(p / CELL + warp);
}

// A stone exists where its centre lies on the path, so the path edge is the stones' own edge.
float onPathOf(vec4 v, vec2 p) {
  return step(pathDist((v.zw + 0.5) * CELL), HALF_WIDTH) * step(pathDist(p), STONE_REACH);
}

// Hard detail's absolute height (-1 where there is none): slabs with a bevelled rim and a gap between them. The bank's
// kerb in front of it is real stone (gl/masonry.ts, world/solids.ts).
float detailAt(vec2 q) {
  if (pathDist(q) >= STONE_REACH) return -1.0;
  vec4 v = flagstone(q);
  float d = onPathOf(v, q) * uEdging.w * smoothstep(SLAB_GAP, SLAB_GAP + SLAB_BEVEL, v.y * CELL);
  return d > 0.002 ? d : -1.0;
}

// The antialiased cut of a signed field s (inside below 0), sharp at any distance.
float cutOf(float s) { return sat(0.5 - s / max(fwidth(s), 1e-4)); }
// A border as drawn: a thin line on it and the pigment pooled just inside the wash, fading inward.
float rimOf(float s) {
  float w = fwidth(s);
  return max(1.0 - smoothstep(EDGE_W * 0.5, EDGE_W + w, abs(s)), 0.6 * exp(-max(-s, 0.0) / POOL_W) * cutOf(s));
}
// Four octaves of value noise from 60 per metre, sharpened into flecks and turned each time; each fades before its
// cells shrink under two pixels (fw: metres per pixel), so the near ground keeps grain at any size and the far ground
// never shimmers.
float tooth(vec2 p, float fw) {
  float t = 0.0;
  float f = 60.0;
  for (int i = 0; i < 4; i++) {
    t += (smoothstep(0.25, 0.75, valueNoise(p * f)) - 0.5) * sat(2.2 - 3.0 * fw * f) * (0.6 + 0.15 * float(i));
    p = mat2(0.8, 0.6, -0.6, 0.8) * p + 7.3;
    f *= 2.2;
  }
  return t;
}

vec3 skyColour(float el) { return mix(uSkyHorizon, uSkyTop, pow(sat(el / 0.5), 0.55)); }

// Each set fades by its own footprint: lines running away from the lens survive a grazing view, the others give tone.
float lineScreen(vec2 p, float tone) {
  float ink = 0.0;
  vec3 limits = vec3(0.95, 0.6, 0.3);
  vec3 angles = vec3(0.52, -0.61, 1.45);
  for (int k = 0; k < 3; k++) {
    vec2 d = vec2(cos(angles[k]), sin(angles[k]));
    float u = dot(p, d) / PITCH;
    float fu = length(vec2(dFdx(u), dFdy(u)));
    float vis = sat(0.4 / max(fu, 1e-4) - 0.6);
    float l = abs(fract(u) - 0.5) * 2.0;
    float w = 0.3 + 0.3 * sat((limits[k] - tone) / limits[k]);
    ink = max(ink, smoothstep(w + fu, w - fu, l) * smoothstep(limits[k], limits[k] - 0.15, tone) * vis);
  }
  return ink;
}

void main() {
  vec2 p = vWorld.xz;
  vec3 view = normalize(vWorld - uCamPos);
  // Free roam, above the low tier: march the view ray down through the hard detail; p becomes the point it meets, cut 1 on a side face.
  float cut = 0.0;
  if (uRelief * uMarch * (1.0 - uSlabSolid) > 0.0 && pathDist(p) < STONE_REACH + RELIEF_REACH) {
    float top = max(uEdging.w + 0.005 - vWorld.y, 0.005);
    vec2 run = view.xz / min(view.y, -0.05);
    float stepH = top / float(RELIEF_STEPS);
    for (int i = 0; i <= RELIEF_STEPS; i++) {
      float s = top - stepH * float(i);
      vec2 q = p + run * s;
      float f = detailAt(q) - vWorld.y;
      if (f >= s) {
        cut = step(stepH, f - s);
        p = cut > 0.0 ? q : p + run * f;
        break;
      }
    }
  }
  float z = p.y;
  float fw = length(fwidth(p));
  float grain = fbm3(p * 1.7);
  float patchN = fbm3(p * PATCH_SCALE + 3.0);
  vec3 base = mix(EARTH, MOSS_FLOOR, smoothstep(0.38, 0.62, patchN)) * (1.0 + PATCH_CONTRAST * (2.0 * fbm3(p * PATCH_SCALE * 1.9 + 11.0) - 1.0));
  vec4 clod = voronoi(p * 11.0);
  float pebble = smoothstep(0.1 + 0.14 * hash12(clod.zw + 5.0), 0.04, clod.x + 0.06 * valueNoise(p * 40.0)) * step(0.86, hash12(clod.zw));
  float pebbleOn = 1.0;
  if (uEye.z > 0.0) {
    // Free roam: three washes with cut edges. Lawn, a wash between olive and sage; the beds' loam behind the bank front,
    // crumbled into clods; the pale worn earth along the path. Their borders carry the pigment pooled at a wash's edge.
    float pd = pathDist(p);
    // The lawn: an olive wash drifting to sage and to straw at the same value and a second wash over it, its edge pooled
    // without a line.
    float sWash = 0.55 - fbm3(p * 0.8 + 17.0);
    vec3 lawn = mix(ROAM_LAWN, ROAM_LAWN * LAWN_SAGE, smoothstep(0.3, 0.7, fbm3(p * 0.5 + 13.0)));
    lawn = mix(lawn, lawn * LAWN_DRY, smoothstep(0.45, 0.7, fbm3(p * LAWN_DRY_SCALE + 23.0)) * 0.7);
    lawn = mix(lawn, lawn * WASH, cutOf(sWash));
    vec2 nap = mat2(0.94, 0.34, -0.34, 0.94) * p * vec2(160.0, 34.0);
    lawn *= (1.0 + LAWN_NAP * (valueNoise(nap) - 0.5) * sat(2.0 - 3.0 * fw * 160.0)) * (1.0 - EDGE_INK * 0.5 * exp(-max(-sWash, 0.0) * WASH_POOL) * cutOf(sWash));
    vec4 crumb = voronoi(p * 16.0);
    vec3 loam = SOIL * mix(1.0, (0.84 + 0.3 * smoothstep(0.55, 0.15, crumb.x)) * (0.9 + 0.2 * hash12(crumb.zw)), sat(2.0 - 3.0 * fw * 16.0));
    float sBed = z - (BED_EDGE.x + BED_EDGE.y * (fbm3(p * 1.6 + 9.0) - 0.5));
    // The worn earth runs out into bays where feet cut the corner off the stones.
    float sWorn = pd - (WORN_EDGE.x + WORN_EDGE.y * (fbm3(p * 2.4 + 31.0) - 0.5) + WORN_BAY * smoothstep(0.6, 0.8, fbm3(p * 0.5 + 51.0)));
    float bed = cutOf(sBed);
    float worn = cutOf(sWorn);
    base = mix(mix(lawn, loam, bed), WORN_EARTH * (0.92 + 0.16 * grain), worn);
    base *= 1.0 - EDGE_INK * max(rimOf(sWorn), rimOf(sBed) * (1.0 - worn));
    pebbleOn = mix(0.4, 1.0, max(worn, bed));
  }
  // The tooth of the paper and the soil's grit, held down to the pixel near the lens and faded before it shimmers far.
  float speck = hash12(floor(p * GRIT) + 3.0);
  float grit = (step(0.93, speck) - step(speck, 0.06)) * smoothstep(0.42, 0.2, length(fract(p * GRIT) - 0.5)) * sat(2.0 - 3.0 * fw * GRIT);
  float t = tooth(p, fw);
  // Where the paper's tooth stands proud the wash skips it and the paper shows, as on cold-pressed paper.
  base = mix(base, PAPER, PAPER_SHOW * smoothstep(0.3, 0.55, t) * uEye.z);
  base *= (1.0 + TOOTH * t) * (1.0 + GRIT_CONTRAST * grit) * (1.0 + PEBBLE * pebble * pebbleOn) * (0.92 + 0.16 * grain)
    * mix(1.0, mix(0.32, ROAM_NEAR_DIM, uEye.z), sat((z + 1.0) / 4.5));
  base *= mix(0.45, 1.0, smoothstep(uWallZ, uWallZ + WALL_FADE, z + 0.08 * valueNoise(p * 7.0)));
  vec2 wallGap = min(p - uEnclose.xy, uEnclose.zw - p);
  base *= 1.0 - WALL_AO.x * step(uEnclose.x, uEnclose.z) * (1.0 - smoothstep(0.0, WALL_AO.y, min(wallGap.x, wallGap.y)));
  vec3 n = vec3(0.0, 1.0, 0.0);
  if (uRelief > 0.0) {
    vec2 e = vec2(0.06, 0.0);
    float h0 = baseHeight(p, pathDist(p));
    n = normalize(vec3(h0 - baseHeight(p + e, pathDist(p + e)), e.x, h0 - baseHeight(p + e.yx, pathDist(p + e.yx))));
    // The soil at the kerb's foot sits in its shade.
    float pd = pathDist(p);
    base *= 1.0 - 0.45 * bankKeep(p) * smoothstep(uEdging.x - 0.16, uEdging.x, pd) * step(pd, uEdging.x);
  }

  // Moss at the wall foot.
  float moss = smoothstep(-4.6, -5.8, z) * smoothstep(0.45, 0.62, fbm3(p * 2.3 + 5.0));
  base = mix(base, mix(MOSS_SHADE, MOSS_MID, grain), moss * 0.85);

  // Flagstones: painted, or under real stones (uSlabSolid) the dark mortar between them.
  vec4 v = flagstone(p);
  vec2 centre = (v.zw + 0.5) * CELL;
  float onPath = onPathOf(v, p);
  float mortar = onPath * uSlabSolid;
  float border = v.y * CELL;
  float stoneMask = onPath * smoothstep(0.005, 0.014, border);
  if (onPath > 0.0) {
    float rot = (hash12(v.zw) - 0.5) * 0.28;
    vec2 sp = mat2(cos(rot), sin(rot), -sin(rot), cos(rot)) * p * 0.45 + hash22(v.zw) * 7.0;
    float photo = uStoneOn > 0.5 ? luma(texture(uStone, sp).rgb) : 0.25 + 0.2 * fbm3(sp * 9.0);
    float tone = 1.0 + (photo - 0.22) * 3.5;
    tone = max(floor(tone * 5.0 + 0.5) / 5.0 * 0.35 + tone * 0.65, 0.25);
    float worn = 1.0 + 0.12 * step(pathDist(centre), 0.35);
    vec3 stone = STONE * tone * worn * (0.7 + 0.6 * hash12(v.zw + 3.0)) * (0.85 + 0.3 * fbm3(p * 6.0));
    vec2 bevel = normalize(vec2(dFdx(border), dFdy(border)) + 1e-5) * (1.0 - smoothstep(0.03, 0.07, border)) * 0.35;
    vec3 nm = uStoneOn > 0.5 ? texture(uStoneN, sp).xyz * 2.0 - 1.0 : vec3(0.0, 0.0, 1.0);
    vec3 sn = normalize(vec3(nm.x * 0.6 + bevel.x, 1.0, nm.y * 0.6 + bevel.y));
    float joint = mix(1.0 - stoneMask, 1.0, uSlabSolid);
    vec3 jointCol = mix(base * mix(0.45, 0.25, uRelief), GRASS * 0.5, smoothstep(0.45, 0.75, grain));
    jointCol = mix(jointCol, mix(SOIL * (0.6 + 0.3 * grain), MOSS_SHADE * 0.7, smoothstep(0.5, 0.75, fbm3(p * JOINT_SCALE + 7.0))), uSlabSolid);
    base = mix(base, mix(stone, jointCol, joint), onPath);
    n = normalize(mix(n, sn, stoneMask * (1.0 - uSlabSolid)));
  }

  if (cut > 0.0) {
    base *= CUT_SHADE;
    n = normalize(vec3(-view.x, 0.2, -view.z));
  }

  // Puddles: dark wet ground that mirrors the sky; the hand rings the water under the cursor.
  float wet = 0.0;
  vec2 q0 = vec2(0.0);
  for (int i = 0; i < 12; i++) {
    if (i >= uPuddles) break;
    vec4 q = uPuddle[i];
    vec2 e = (p - q.xy) / q.zw;
    float r = length(e) * (1.0 + 0.18 * (valueNoise(e * 3.0 + float(i) * 5.0) - 0.5));
    float w = smoothstep(1.0, 0.85, r);
    if (w > wet) { wet = w; q0 = q.xy; }
  }

  // The ramp colours are the ground as seen under the place's ambient; the key adds relief, the hand its warm pool. By
  // day the same colours take the sky's fill and the sun with its shadow (GROUND_DAY: the night ramp to daylight).
  float key = luma(uMoonColor) * wrapLight(dot(n, uMoonDir), 0.3);
  vec3 hand = handLights(vWorld, n);
  // The hand's throw on the ground: off the light's foot, stretched along the line from the lens through the light and
  // brightest on the side nearer it, with a gaussian edge so it reads as thrown light, not a round decal.
  vec2 axis = normalize(uCursor.xz - uCamPos.xz + vec2(0.0, -1e-3));
  vec2 dp = p - uCursor.xz - axis * (POOL_SHAPE.x * uCursor.w);
  float along = dot(dp, axis) / (POOL_SHAPE.y * uCursor.w);
  float across = (dp.x * axis.y - dp.y * axis.x) / (POOL_SHAPE.z * uCursor.w);
  float pool = exp(-2.2 * (along * along + across * across)) * (1.0 - 0.45 * smoothstep(-0.6, 0.9, along));
  hand += uCursorColor * (pool * POOL * uHandOn);
  vec3 albedo = base * GROUND_ALBEDO;
  // Moss and earth under the hand go nearly grey first: the amber light, not the moss, sets the pool's hue.
  vec3 grey = mix(albedo, vec3(luma(albedo)), POOL_GREY);
  vec3 night = nightOf(vWorld);
  // A sun shadow is kept only where its caster stands in the frame: one cast from behind the lens reads as a stain.
  vec4 caster = uViewProj * vec4(vWorld + uMoonDir * (CASTER_H / max(uMoonDir.y, 0.2)), 1.0);
  vec2 cs = caster.w > 0.0 ? caster.xy / caster.w : vec2(0.0, -2.0);
  float sun = mix(1.0, mix(SUN_KEEP, 1.0, sunShadow(vWorld)), smoothstep(1.12, 0.96, max(abs(cs.x), -cs.y)));
  vec3 sunlit = base * GROUND_DAY * (skyFill(n) + neutralise(uMoonColor) * wrapLight(dot(n, uMoonDir), 0.3) * sun - neutralise(uAmbient) * SUN_SKY * (1.0 - sun));
  vec3 col = mix(base * (0.5 + 1.6 * key) * night, sunlit, uDay.x) + keyLit(grey, hand * uHandThrow);
  // The lanterns' pools on the ground's own value (fully grey: amber on moss must not turn olive), broken by its grain
  // and rolled off toward LAMP_CEIL so lit stone keeps its edges.
  vec3 lamp = vec3(max(luma(albedo), LAMP_LAWN)) * (lampLightsGain(vWorld, n, CARRIED_POOL) + inviteLights(vWorld, n) * INVITE_POOL) * (1.0 - LAMP_GRAIN + LAMP_GRAIN * 2.0 * fbm3(p * 1.7));
  // The moss's own green fades where a lantern reaches, so amber over green never sums to olive.
  col = mix(col, vec3(luma(col)), LAMP_GREEN_FADE * sat(luma(lamp) / LAMP_CEIL * 4.0));
  col += lamp / (1.0 + luma(lamp) / LAMP_CEIL);
  // Under roam the near fill loses most of its cool cast, so the lawn reads as grass at dusk, not teal felt.
  vec3 fill = mix(neutralise(uAmbient), vec3(luma(uAmbient)), ROAM_FILL_GREY * uEye.z) * GROUND_FILL * fillAt(vDepth);
  col += mix(fill, albedo * luma(fill) * ROAM_FILL_LIT, uEye.z) * night * (1.0 - uDay.x);
  col *= 1.0 - MORTAR_DARK * mortar;

  if (wet > 0.0) {
    vec2 toC = p - uCursor.xz;
    float rr = length(toC);
    float ring = cos(rr * 26.0 - uTime * 4.0) * exp(-rr * 3.0) * smoothstep(1.0, 0.15, rr);
    vec3 wn = normalize(vec3(normalize(toC + 1e-4) * ring * 0.05 + (vec2(valueNoise(p * 9.0 + uTime * 0.3), valueNoise(p * 9.0 - uTime * 0.3)) - 0.5) * 0.04, 1.0).xzy);
    vec3 refl = reflect(view, wn);
    vec3 sky = skyColour(refl.y);
    vec3 mirror = col * 0.55 + mix(vec3(luma(sky)), sky, MIRROR_CHROMA) * 0.1;
    // The moon streak: a moon-wide band at the moon's azimuth, broken by the ripples (elevation ignored on purpose).
    float dAz = atan(refl.x, -refl.z) - atan(uMoonBack.x, -uMoonBack.z);
    float near = step(abs(atan(view.x, -view.z) - atan(uMoonBack.x, -uMoonBack.z)), GLINT_AZ);
    float dashes = smoothstep(0.45, 0.6, valueNoise(vec2(q0.x * 3.0, (p.y + ring * 0.05) * 9.0)));
    float glint = near * exp(-sq(dAz / 0.012)) * dashes;
    mirror += uMoonBody / max(luma(uMoonBody), 1e-3) * glint * GLINT * uDay.z;
    vec3 toLight = normalize(uCursor.xyz - vWorld);
    mirror += uCursorColor * pow(max(dot(refl, toLight), 0.0), 24.0) * handReach(vWorld) * 0.35;
    col = mix(col, min(mirror, vec3(WET_CEILING)), wet);
  }

  float tone = sat(luma(col) / 0.22);
  col *= 1.0 - LINE_CONTRAST * lineScreen(p, tone) * (1.0 - wet);
  vec3 haze = neutralise(uHaze.rgb);
  col = mix(col, haze, 1.0 - exp(-max(vDepth - mix(HAZE_START, ROAM_HAZE_START, uEye.z), 0.0) * uHaze.w));
  float dist = length(vWorld - uCamPos);
  float back = uFocusBack.w * smoothstep(0.35, 1.6, dist - length(uFocusBack.xyz - uCamPos));
  col = layerAir(col, dist - length(uCursor.xyz - uCamPos), back);
  // Past the wall: mist, not a slab. The far fields rise into the horizon sky, so a low wall never opens onto black.
  float past = smoothstep(uWallZ - 0.5, uWallZ - 6.0, z);
  float far = smoothstep(uWallZ - 6.0, uWallZ - FIELDS_DEPTH, z);
  col = mix(col, haze, past * 0.8);
  vec3 fields = mix(vec3(luma(uSkyHorizon)), uSkyHorizon, FIELDS_CHROMA) * mix(FIELDS_NEAR, FIELDS_FAR, far);
  col = mix(col, fields, past * (0.5 + 0.5 * far));
  if (uEnclose.z > uEnclose.x) {
    // Free roam: past the closed garden's walls the ground is the shadowed foot of the hedge, never a lit plain.
    vec2 inside = step(uEnclose.xy, p) * step(p, uEnclose.zw);
    col = mix(HEDGE_FOOT, col, inside.x * inside.y);
  }
  outColor = vec4(col, 1.0);
}
