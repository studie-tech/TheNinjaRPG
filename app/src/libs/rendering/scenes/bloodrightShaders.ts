import { project2DShader } from "@/libs/rendering/shaders";

/** Beams the light shader draws at once: five active options and a few fading out. */
export const BLOODRIGHT_BEAMS = 8;
/** Parts of the emblem, lit in order: gem, frame, crescents, star points and flare. */
export const BLOODRIGHT_STAGES = 5;
/** Canvas pixels across the emblem's quad, and the artwork pixels its shader spans. */
export const EMBLEM_SIZE = 300;
const EMBLEM_SPAN = 380;
/** Half the width of a branch's quad: its core, and the glow around it. */
export const BRANCH_REACH = 11;

/** Passes local coordinates through; shared by the light and emblem quads. */
export const bloodrightQuadVertex = `
precision highp float;
attribute vec2 aPosition;
varying vec2 vPoint;
${project2DShader}
void main() {
  vPoint = aPosition;
  gl_Position = project2D(aPosition);
}
`;

const common = `
precision highp float;
varying vec2 vPoint;
uniform vec3 uHue;
uniform float uTime;
uniform float uFull;
uniform sampler2D uNoise;
float noise(vec2 point) { return texture2D(uNoise, point).r; }
`;

/**
 * Soft shafts of light behind the picture. Each lit option owns one beam aimed at its own
 * box, so the picture never lights a branch the player has not chosen. uBeams packs angle,
 * level and arrival heat.
 */
export const bloodrightLightFragment = `
${common}
uniform vec2 uCenter;
uniform vec3 uDeep;
uniform float uIsLight;
uniform float uWarmth;
uniform float uSurge;
uniform vec2 uWave;
uniform vec4 uBeams[${BLOODRIGHT_BEAMS}];
void main() {
  vec2 point = vPoint - uCenter;
  float radius = length(point);
  vec2 direction = point / max(radius, 1.0);
  float broad = noise(direction * 0.21 + vec2(uTime * 0.0035, 0.1));
  float middle = noise(direction * 0.47 + vec2(0.37, -uTime * 0.005));
  float fine = noise(direction * 1.15 + vec2(-uTime * 0.006, 0.71));
  float shaft = smoothstep(0.36, 0.72, broad) * 0.62
    + smoothstep(0.42, 0.74, middle) * 0.5 + smoothstep(0.45, 0.8, fine) * 0.3;
  float dust = noise(point / 560.0 + vec2(uTime * 0.005, -uTime * 0.011)) * 0.62
    + noise(point / 210.0 + vec2(0.4 - uTime * 0.008, -uTime * 0.02)) * 0.38;
  float flow = noise(direction * 0.55 + vec2(radius * 0.0011 - uTime * 0.055, 0.2));
  float near = exp(-radius / 210.0);
  float far = exp(-radius / 620.0);
  float beams = 0.0;
  for (int i = 0; i < ${BLOODRIGHT_BEAMS}; i++) {
    vec4 beam = uBeams[i];
    float angle = acos(clamp(dot(direction, vec2(sin(beam.x), -cos(beam.x))), -1.0, 1.0));
    float width = 0.10 + 0.05 * fine + 0.018 * beam.z;
    float spread = angle * angle / (width * width);
    beams += (exp(-spread) + 0.32 * exp(-spread / 7.0)) * beam.y * (1.0 + beam.z * 1.5);
  }
  float ambient = (0.025 + 0.26 * shaft * shaft * (0.35 + 1.1 * dust))
    * (0.4 + 0.6 * far) * (1.0 + uWarmth * 1.15);
  float light = min(beams, 2.6) * (0.34 + 0.95 * shaft * (0.35 + 1.1 * dust)
    * (0.55 + 0.9 * flow)) * (0.5 * far + 0.7 * near) * uSurge;
  float glow = exp(-radius / 88.0) * (0.06 + 0.22 * uWarmth + 0.5 * uFull * uSurge);
  float front = (radius - uWave.x) / 30.0;
  float wake = (radius - uWave.x * 0.72) / 70.0;
  float wave = (exp(-front * front) + 0.35 * exp(-wake * wake)) * uWave.y;
  float energy = ambient + light + glow + wave;
  vec3 dark = uDeep + uHue * (1.0 - exp(-energy * 0.95)) * 0.92
    + min(uHue * 1.3 + 0.08, 1.0)
    * pow(clamp(light * 0.55 + wave * 0.8 + glow * 0.35, 0.0, 1.3), 2.4) * 0.30;
  vec3 bright = mix(uDeep, mix(uHue, vec3(1.0), 0.12), (1.0 - exp(-energy * 1.05)) * 0.92);
  bright = mix(bright, vec3(1.0, 0.97, 0.93),
    clamp(wave * 0.5 + pow(light, 3.0) * 0.12, 0.0, 0.5));
  vec3 color = mix(dark, bright, uIsLight);
  // Dithering hides the steps of long, dark gradients.
  color += (fract(sin(dot(gl_FragCoord.xy, vec2(12.99, 78.23))) * 43758.5) - 0.5) / 170.0;
  gl_FragColor = vec4(color, 1.0);
}
`;

/**
 * The emblem, cut from the bloodline's artwork: gem, diamond frame and crescents from the
 * crest, star points from the enlarged star behind it. Stages burn outward as they light and
 * stay cold gray until then. uStages packs level and arrival heat; every artwork set shares
 * this geometry. Output is premultiplied.
 */
export const bloodrightEmblemFragment = `
${common}
uniform sampler2D uCrest;
uniform sampler2D uStar;
uniform float uIsTinted;
uniform float uTurn;
uniform vec4 uStages[${BLOODRIGHT_STAGES}];
float peak(vec3 color) { return max(color.r, max(color.g, color.b)); }
float diamond(vec2 point, float width, float height) {
  return abs(point.x) / width + abs(point.y) / height;
}
vec2 artUV(vec2 point) { return point / 256.0 + 0.499; }
vec3 art(sampler2D image, vec2 point) {
  vec2 uv = artUV(point);
  if (uv.x < 0.004 || uv.y < 0.004 || uv.x > 0.996 || uv.y > 0.996) return vec3(0.0);
  vec3 color = texture2D(image, uv).rgb;
  vec2 texel = vec2(1.6 / 256.0, 0.0);
  vec3 around = (texture2D(image, uv + texel).rgb + texture2D(image, uv - texel).rgb
    + texture2D(image, uv + texel.yx).rgb + texture2D(image, uv - texel.yx).rgb) * 0.25;
  color = max(color + (color - around) * 0.55, 0.0);
  if (uIsTinted > 0.5) {
    float value = peak(color);
    color = uHue * (value * 0.28 + pow(value, 1.6) * 0.95) + pow(value, 5.0) * 0.42;
  }
  return color;
}
// How far a stage has burned past a point: x is lit, y the bright moving edge.
vec2 burn(vec4 stage, float at, float grain) {
  float edge = stage.x * 1.36 - 0.14 - at - (grain - 0.5) * 0.4;
  float isLit = step(0.001, stage.x);
  return vec2(smoothstep(0.0, 0.1, edge) * isLit,
    (smoothstep(-0.04, 0.03, edge) - smoothstep(0.05, 0.3, edge)) * isLit
    * step(stage.x, 0.999));
}
mat2 rotation(float angle) {
  float c = cos(angle), s = sin(angle);
  return mat2(c, -s, s, c);
}
void main() {
  vec2 point = vPoint * ${(EMBLEM_SPAN / EMBLEM_SIZE).toFixed(6)};
  float radius = length(point);
  float grain = noise(point / 300.0 + vec2(0.1, uTime * 0.045));
  float flicker = noise(point / 120.0 + vec2(-0.3, uTime * 0.10));
  float glint = noise(point / 170.0 + vec2(uTime * 0.03, 0.5 + uTime * 0.07));
  vec2 shimmer = (vec2(flicker, glint) - 0.5) * 2.2;
  float inGem = 1.0 - smoothstep(0.98, 1.06, diamond(point, 36.0, 50.0));
  float frame = diamond(point, 88.0, 119.0);
  float outside = smoothstep(0.985, 1.0, frame);
  float behind = min(smoothstep(117.0, 124.0, radius),
    smoothstep(1.0, 1.07, diamond(point, 90.0, 121.0)));
  vec2 turned = rotation(uTurn) * point / 1.45;
  vec3 crest = art(uCrest, point + shimmer * uStages[1].x);
  vec3 star = art(uStar, turned + shimmer * 0.7 * uStages[3].x) * behind;
  vec3 echo = art(uStar, rotation(0.3927 - uTurn * 1.6) * point / 1.52) * behind;
  vec2 gem = burn(uStages[0], radius / 52.0, grain);
  vec2 inner = burn(uStages[1], clamp((frame - 0.42) / 0.62, 0.0, 1.0), grain);
  vec2 crescents = burn(uStages[2], abs(point.y) / 112.0, grain);
  vec2 points = burn(uStages[3], (radius - 118.0) / 58.0, grain);
  // The stage that owns this pixel of the crest.
  vec2 lit = mix(mix(inner, crescents, outside), gem, inGem);
  float heat = mix(mix(uStages[1].y, uStages[2].y, outside), uStages[0].y, inGem);
  vec3 hot = min(uHue * 1.4 + 0.13, 1.0);
  vec3 cold = vec3(0.40, 0.38, 0.41) + uHue * 0.10;
  float crestPeak = peak(crest);
  float starPeak = peak(star);
  vec3 crestLit = crest * (0.70 + 0.36 * flicker + 0.12 * glint + heat * 0.6 + uFull * 0.10)
    + hot * pow(crestPeak, 4.0)
    * (0.26 * smoothstep(0.55, 0.85, glint) + heat * 0.4 + uFull * 0.06);
  vec3 color = mix(cold * pow(crestPeak, 1.4) * 0.46, crestLit, lit.x)
    + hot * lit.y * (0.3 + 1.2 * crestPeak);
  vec3 starLit = star * (0.72 + 0.38 * flicker + uStages[3].y * 0.55 + uFull * 0.12)
    + hot * pow(starPeak, 4.0) * (0.2 * glint + uStages[3].y * 0.4);
  color += mix(cold * pow(starPeak, 1.4) * 0.32, starLit, points.x)
    + hot * points.y * (0.2 + 1.5 * starPeak) * behind;
  color += echo * uFull * (0.34 + 0.3 * glint) * points.x;
  float rim = (radius - 120.5) / 1.6;
  float halo = (radius - 120.5) / 9.0;
  color += hot * (exp(-rim * rim) * 0.85 + exp(-halo * halo) * 0.28) * uFull
    * (0.7 + 0.6 * flicker);
  color += hot * exp(-radius * radius / 700.0)
    * (gem.x * 0.10 + uFull * 0.30 + uStages[4].y * 0.5);
  // A dark plate under the artwork keeps it readable on any ground.
  float plate = max(1.0 - smoothstep(118.0, 125.0, radius),
    1.0 - smoothstep(1.02, 1.09, diamond(point, 90.0, 121.0)));
  vec2 starUV = clamp(artUV(turned), 0.04, 0.96);
  vec2 blur = vec2(0.035, 0.0);
  float shade = peak(texture2D(uStar, starUV).rgb + texture2D(uStar, starUV + blur).rgb
    + texture2D(uStar, starUV - blur).rgb + texture2D(uStar, starUV + blur.yx).rgb
    + texture2D(uStar, starUV - blur.yx).rgb) * 0.2;
  shade = smoothstep(0.10, 0.5, shade) * smoothstep(112.0, 124.0, radius)
    * smoothstep(188.0, 150.0, radius);
  float alpha = clamp(max(max(plate * 0.93, shade * 0.62), peak(color)), 0.0, 1.0);
  vec3 dark = mix(vec3(0.028, 0.018, 0.026), uHue * 0.06, 0.4);
  color = dark * alpha * (1.0 - peak(min(color, 1.0))) + color;
  gl_FragColor = vec4(min(color, vec3(alpha)), alpha);
}
`;

/** Carries the distance along a branch and across it to its fragment shader. */
export const bloodrightBranchVertex = `
precision highp float;
attribute vec2 aPosition;
attribute vec2 aAlong;
varying vec2 vAlong;
${project2DShader}
void main() {
  vAlong = aAlong;
  gl_Position = project2D(aPosition);
}
`;

/**
 * Energy flowing down a lit branch toward the emblem, and the pulse that runs ahead of it
 * when its option is activated. vAlong.x counts pixels from the option's box. Output is
 * premultiplied.
 */
export const bloodrightBranchFragment = `
precision highp float;
varying vec2 vAlong;
uniform vec3 uHue;
uniform float uTime;
uniform float uIsLight;
uniform float uLevel;
uniform float uPulse;
vec4 over(vec4 base, vec3 color, float amount) {
  return vec4(color * amount, amount) + base * (1.0 - amount);
}
float stroke(float reach, float halfWidth) {
  return 1.0 - smoothstep(halfWidth - 0.6, halfWidth + 0.6, reach);
}
void main() {
  float reach = abs(vAlong.y);
  vec3 hot = min(uHue * 1.35 + 0.2, 1.0);
  vec4 color = vec4(uHue, 1.0) * exp(-reach * reach / 22.0) * 0.38;
  color = over(color, uHue, stroke(reach, 1.8));
  float dash = mod(vAlong.x - uTime * 62.0, 85.0);
  float isDash = step(dash, 26.0) + step(46.0, dash) * step(dash, 55.0);
  color = over(color, mix(hot, vec3(1.0), 0.25 * (1.0 - uIsLight)),
    isDash * stroke(reach, 0.75) * 0.95);
  float bead = mod(vAlong.x - uTime * 118.0, 130.0);
  color = over(color, mix(hot, vec3(1.0), 0.75), step(bead, 5.0) * stroke(reach, 1.3) * 0.9);
  color *= uLevel;
  float trail = uPulse - vAlong.x;
  float tail = clamp(1.0 - trail / 85.0, 0.0, 1.0) * smoothstep(-8.0, 2.0, trail);
  float pulse = tail * tail * exp(-reach * reach / (12.0 + 34.0 * tail)) * step(0.0, uPulse);
  gl_FragColor = over(color, mix(hot, vec3(1.0), 0.6 * tail * (1.0 - 0.6 * uIsLight)), pulse);
}
`;
