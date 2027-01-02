/** Projects local coordinates through Pixi's matrices; scene world transforms supply the Y flip. */
export const project2DShader = `
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
vec4 project2D(vec2 point) {
  vec3 position = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(point, 1.0);
  return vec4(position.xy, 0.0, 1.0);
}
`;

/** Explicit sRGB/linear conversion for the globe shader. */
export const displayColorShader = `
vec3 displayColor(vec3 linear) {
  return mix(12.92 * linear, 1.055 * pow(max(linear, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), linear));
}
vec3 linearColor(vec3 display) {
  return mix(display / 12.92, pow((display + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), display));
}
`;
