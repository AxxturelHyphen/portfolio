// The sundial's phenakistoscope disc (src/gl/dial.ts): one quad laid in world space on the stone's face.
uniform mat4 uViewProj;

in vec3 position;
in vec2 uv;
out vec2 vDisc;    // -1..1 across the disc
out vec3 vWorld;
out float vDepth;

void main() {
  vDisc = uv * 2.0 - 1.0;
  vWorld = position;
  gl_Position = uViewProj * vec4(position, 1.0);
  vDepth = gl_Position.w;
}
