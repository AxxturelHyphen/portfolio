// The grotto's shaft (src/gl/grotto.shaft.ts): an open cone laid in world space.
uniform mat4 uViewProj;

in vec3 position;
in vec3 normal;
in vec2 uv;
out vec3 vWorld;
out vec3 vNormal;
out vec2 vUv;

void main() {
  vWorld = position;
  vNormal = normal;
  vUv = uv;
  gl_Position = uViewProj * vec4(position, 1.0);
}
