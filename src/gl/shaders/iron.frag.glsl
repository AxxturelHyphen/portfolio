// Wrought iron (src/gl/irongate.ts), after common.glsl and lights.glsl: near-black iron with rust in blooms, gathered low
// down and where water runs off them down the uprights. Bare iron mirrors a little of the sky on the
// faces that see it and glints with the sun or the moon; the moon rims the bars at night. Faces turning away from the
// eye go to graphite, so the bars read as drawn lines. Iron takes the haze but little of the day's far air: that pale air
// on a near-black bar is what turned the gate into a blue panel by day.
uniform vec4 uHaze;          // haze rgb, density per metre past 7 m (the cutouts' ROAM_HAZE_START)
uniform vec3 uCamPos;
uniform float uShadowPass;   // 1 while the shadow maps draw: depth only
uniform vec4 uHinge;         // w: the threshold's y

in vec3 vWorld;
in vec2 vDepth;              // the fragment's view depth and the hand's plane's
out vec4 outColor;

const vec3 IRON = vec3(0.020, 0.019, 0.023);      // #27262b dark iron, linear
const vec3 RUST = vec3(0.030, 0.017, 0.012);      // #2f231c dark rust, linear
const vec3 GRAPHITE = vec3(0.011, 0.010, 0.012);  // the cutouts' pencil line
const vec3 RAILS = vec3(0.1, 0.32, 1.2);          // world/irongate.ts RAILS, over the threshold
const vec2 SHEEN = vec2(0.05, 0.5);               // the sky bare iron mirrors, the sun's or moon's glint
const float DAY_AIR_KEPT = 0.25;                  // share of the far air iron takes by day

void main() {
  outColor = vec4(0.0);
  if (uShadowPass > 0.5) return;
  vec3 v = normalize(uCamPos - vWorld);
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  n *= sign(dot(n, v));        // the face's own normal, turned to the eye
  float h = vWorld.y - uHinge.w;
  vec3 under = RAILS - 0.015 - h;   // how far below each rail's underside (the rail is 3 cm tall)
  float drip = max(max(step(0.0, under.x) * (1.0 - smoothstep(0.0, 0.07, under.x)), step(0.0, under.y) * (1.0 - smoothstep(0.0, 0.07, under.y))),
    step(0.0, under.z) * (1.0 - smoothstep(0.0, 0.07, under.z)));
  // Blooms about 3 cm across, heaviest under 8 cm and gone past 55 cm, and at the joints.
  float rust = smoothstep(0.62, 0.85, fbm3(vWorld.xy * 34.0) + 0.35 * drip + 0.35 * (1.0 - smoothstep(0.08, 0.55, h)));
  vec3 r = reflect(-v, n);
  float sun = sunShadow(vWorld);
  vec3 sheen = (1.0 - rust) * (neutralise(uAmbient) * SHEEN.x * smoothstep(-0.3, 0.7, r.y)
    + neutralise(uMoonColor) * SHEEN.y * pow(max(dot(r, uMoonDir), 0.0), 16.0) * sun);
  vec3 rim = uRimColor * sq(max(dot(n, uMoonBack), 0.0)) * (1.0 - uDay.x);
  vec3 lit = mix(IRON, RUST, rust) * ((neutralise(uAmbient) + keyLight(vWorld, n, 0.2)) * nightOf(vWorld) + lampLights(vWorld, n))
    + sheen + rim;
  float hazed = 1.0 - exp(-max(vDepth.x - 7.0, 0.0) * uHaze.w);
  lit = mix(lit, neutralise(uHaze.rgb), hazed);
  lit = mix(layerAir(lit, vDepth.x - vDepth.y, 0.0), lit, (1.0 - DAY_AIR_KEPT) * uDay.x);
  outColor = vec4(mix(lit, GRAPHITE, 0.7 * (1.0 - smoothstep(0.08, 0.5, abs(dot(n, v)))) * (1.0 - hazed)), 1.0);
}
