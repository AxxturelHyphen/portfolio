// The grotto's shaft in the air (src/gl/grotto.shaft.ts), after common.glsl: thickest where the eye looks through the
// most of it (square to the cone's face), fading in under the opening and out over the floor, with streaks of dust
// running along it. Added light, no alpha of its own; uShaft fades it in and out with the grotto's light.
uniform vec3 uCamPos;
uniform float uShaft;

in vec3 vWorld;
in vec3 vNormal;
in vec2 vUv;
out vec4 outColor;

const vec3 SHAFT_AIR = vec3(0.075, 0.07, 0.058);   // linear, the colour of solid.frag.glsl SHAFT_LIGHT at a tenth
const vec2 STREAKS = vec2(26.0, 2.0);               // around the cone, along it

void main() {
  float through = pow(sat(abs(dot(normalize(vNormal), normalize(uCamPos - vWorld)))), 1.6);
  float t = 1.0 - vUv.y;
  float ends = smoothstep(0.0, 0.2, t) * (1.0 - smoothstep(0.7, 1.0, t));
  float dust = 0.6 + 0.4 * valueNoise(vec2(vUv.x * STREAKS.x, t * STREAKS.y)) + 0.25 * (hash12(gl_FragCoord.xy) - 0.5);
  outColor = vec4(SHAFT_AIR * through * ends * dust * uShaft, 1.0);
}
