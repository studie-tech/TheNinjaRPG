import { BLOODRIGHT_EMBLEM_EDGE } from "@/libs/bloodrightLayout";
import { project2DShader } from "@/libs/rendering/shaders";

/** Beams the light shader draws at once: five active options and a few fading out. */
export const BLOODRIGHT_BEAMS = 8;
/** Parts of the emblem, lit in order: gem, frame, crescents, star points and flare. */
export const BLOODRIGHT_STAGES = 5;
/** Picture units across the emblem's quad, and the artwork pixels its shader spans. */
export const EMBLEM_SIZE = 220;
const EMBLEM_SPAN = 380;
/** Artwork pixels in one picture unit. */
const UNIT = (EMBLEM_SPAN / EMBLEM_SIZE).toFixed(6);
/** Half the width of a branch's quad: its core, and the glow around it. */
export const BRANCH_REACH = 22;

/** Passes local coordinates through; shared by every quad of the picture. */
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
uniform float uFull;
uniform float uIsEmber;
uniform sampler2D uNoise;
float noise(vec2 point) { return texture2D(uNoise, point).r; }
// Pulls mixed light from yellow back to orange.
vec3 cooled(vec3 color) {
  float red = max(color.r, 0.02);
  float yellow = smoothstep(0.5, 0.8, color.g / red)
    * (1.0 - smoothstep(0.62, 0.87, color.b / red));
  return vec3(color.r, color.g * (1.0 - 0.17 * yellow),
    color.b + max(color.g * 0.62 - color.b, 0.0) * yellow * 0.8);
}
`;

/**
 * Soft shafts of light behind the picture. Each lit option owns one beam aimed at its own
 * circle, so the picture never lights a branch the player has not chosen. uBeams packs
 * angle, level and arrival heat. The shafts hold still, so a calm picture needs no redraw.
 */
export const bloodrightLightFragment = `
${common}
uniform vec2 uCenter;
uniform vec3 uGround;
uniform float uWarmth;
uniform float uSurge;
uniform vec2 uWave;
uniform vec4 uBeams[${BLOODRIGHT_BEAMS}];
void main() {
  vec2 point = vPoint - uCenter;
  float radius = length(point);
  vec2 direction = point / max(radius, 1.0);
  float broad = noise(direction * 0.21 + vec2(0.07, 0.1));
  float middle = noise(direction * 0.47 + vec2(0.37, -0.1));
  float fine = noise(direction * 1.15 + vec2(-0.12, 0.71));
  float shaft = smoothstep(0.36, 0.72, broad) * 0.62
    + smoothstep(0.42, 0.74, middle) * 0.5 + smoothstep(0.45, 0.8, fine) * 0.3;
  float dust = noise(point / 560.0 + vec2(0.1, -0.22)) * 0.62
    + noise(point / 210.0 + vec2(0.24, -0.4)) * 0.38;
  float flow = noise(direction * 0.55 + vec2(radius * 0.0011 - 1.1, 0.2));
  float near = exp(-radius / 210.0);
  float far = exp(-radius / 620.0);
  float beams = 0.0;
  for (int i = 0; i < ${BLOODRIGHT_BEAMS}; i++) {
    vec4 beam = uBeams[i];
    // Live beams are packed first, followed by zeroes.
    if (beam.y == 0.0) break;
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
  vec3 color = uGround + uHue * (1.0 - exp(-energy * 0.95)) * 0.92
    + min(uHue * 1.3 + 0.08, 1.0)
    * pow(clamp(light * 0.55 + wave * 0.8 + glow * 0.35, 0.0, 1.3), 2.4) * 0.30;
  color = clamp(color, 0.0, 1.0);
  if (uIsEmber > 0.5) color = cooled(color);
  // Dithering hides the steps of long, dark gradients.
  color += (fract(sin(dot(gl_FragCoord.xy, vec2(12.99, 78.23))) * 43758.5) - 0.5) / 170.0;
  gl_FragColor = vec4(color * 0.78, 1.0);
}
`;

/**
 * The emblem, cut from the bloodline's artwork: gem, diamond frame and crescents from the
 * crest, star points from the enlarged star behind it. Stages burn outward as they light and
 * stay cold gray until then. uStages packs level and arrival heat; every artwork set shares
 * this geometry. Unlit branches run behind the star points. Output is premultiplied.
 */
export const bloodrightEmblemFragment = `
${common}
uniform sampler2D uCrest;
uniform sampler2D uStar;
uniform float uTime;
uniform float uIsTinted;
uniform float uBranches;
uniform float uBranchStart;
uniform vec4 uStages[${BLOODRIGHT_STAGES}];
float peak(vec3 color) { return max(color.r, max(color.g, color.b)); }
float diamond(vec2 point, float width, float height) {
  return abs(point.x) / width + abs(point.y) / height;
}
vec2 artUV(vec2 point) { return point / 256.0 + 0.499; }
// Yellow becomes orange and white, for artwork that must not read as gold.
vec3 ember(vec3 color) {
  float ratio = color.g / max(color.r, 0.02);
  float yellow = smoothstep(0.66, 0.90, ratio) * clamp(color.r * 1.4 - 0.3, 0.0, 1.0);
  float orange = clamp((ratio - 0.45) / 0.2, 0.0, 1.0) * (1.0 - yellow);
  return vec3(color.r, color.g * (1.0 - 0.17 * orange - 0.05 * yellow),
    color.b + (max(color.b, color.g * 0.8) - color.b) * yellow * 0.9);
}
vec3 art(sampler2D image, vec2 point) {
  vec2 uv = artUV(point);
  if (uv.x < 0.004 || uv.y < 0.004 || uv.x > 0.996 || uv.y > 0.996) return vec3(0.0);
  vec3 color = texture2D(image, uv).rgb;
  vec2 near = vec2(1.5, -1.5) / 256.0;
  vec2 far = vec2(3.0, 0.0) / 256.0;
  vec3 around = (texture2D(image, uv + near.xx).rgb + texture2D(image, uv + near.xy).rgb
    + texture2D(image, uv + near.yx).rgb + texture2D(image, uv + near.yy).rgb
    + texture2D(image, uv + far.xy).rgb + texture2D(image, uv - far.xy).rgb
    + texture2D(image, uv + far.yx).rgb + texture2D(image, uv - far.yx).rgb) * 0.125;
  if (uIsEmber > 0.5) {
    color = ember(color);
    around = ember(around);
  }
  // Sharpen, so the small artwork stays crisp when enlarged.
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
// Star points sit between the eighths, where an eight-option ring has its branches.
const mat2 STAR_TURN = mat2(0.92388, -0.38268, 0.38268, 0.92388);
void main() {
  vec2 point = vPoint * ${UNIT};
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
  vec2 turned = STAR_TURN * point / 1.45;
  vec3 crest = art(uCrest, point + shimmer * uStages[1].x);
  vec3 star = art(uStar, turned + shimmer * 0.7 * uStages[3].x) * behind;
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
    + hot * lit.y * (0.3 + 1.2 * crestPeak) * (1.0 - smoothstep(119.0, 126.0, radius));
  vec3 starLit = star * (0.72 + 0.38 * flicker + uStages[3].y * 0.55 + uFull * 0.12)
    + hot * pow(starPeak, 4.0) * (0.2 * glint + uStages[3].y * 0.4);
  color += mix(cold * pow(starPeak, 1.4) * 0.32, starLit, points.x)
    + hot * points.y * (0.015 + 1.5 * starPeak) * behind;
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
    * (1.0 - smoothstep(150.0, 188.0, radius));
  float alpha = clamp(max(max(plate * 0.93, shade * 0.62), peak(color)), 0.0, 1.0);
  vec3 dark = mix(vec3(0.028, 0.018, 0.026), uHue * 0.06, 0.4);
  color = min(dark * alpha * (1.0 - peak(min(color, 1.0))) + color, vec3(alpha));
  if (uIsEmber > 0.5) color = cooled(color / max(alpha, 0.0001)) * alpha;
  // The nearest unlit branch, behind everything else.
  float turn = 6.28319 / max(uBranches, 1.0);
  float away = atan(point.x, -point.y);
  away -= floor(away / turn + 0.5) * turn;
  float across = abs(sin(away)) * radius / ${UNIT};
  float along = cos(away) * radius / ${UNIT};
  float branch = (1.0 - smoothstep(0.55, 1.15, across)) * step(0.0, cos(away))
    * step(60.0, along) * step(along, uBranchStart) * step(0.5, uBranches);
  vec3 unlit = mix(vec3(0.043, 0.055, 0.09), uHue, 0.38);
  gl_FragColor = vec4(color + unlit * branch * (1.0 - alpha), alpha + branch * (1.0 - alpha));
}
`;

/**
 * A lit branch, drawn from its option's circle in to the emblem: x counts picture units from
 * the emblem's middle, y across the branch. uRun is how far the light has travelled in;
 * once it arrives, three beads keep flowing. Output is premultiplied.
 */
export const bloodrightBranchFragment = `
precision highp float;
varying vec2 vPoint;
uniform vec3 uHue;
uniform float uLevel;
uniform float uRun;
uniform float uAge;
uniform float uStart;
vec4 over(vec4 base, vec3 color, float amount) {
  return vec4(color * amount, amount) + base * (1.0 - amount);
}
float disc(float distance, float radius) {
  return 1.0 - smoothstep(radius - 0.5, radius + 0.5, distance);
}
void main() {
  float reach = abs(vPoint.y);
  float edge = ${BLOODRIGHT_EMBLEM_EDGE.toFixed(1)};
  float head = mix(uStart, edge, uRun);
  float isRunning = 1.0 - step(1.0, uRun);
  float ahead = length(vec2(vPoint.x - head, reach));
  float body = step(head, vPoint.x) * step(vPoint.x, uStart + 2.0);
  vec3 haze = 0.36 * pow(uHue, vec3(1.2)) * exp(-reach * reach / 50.0)
    * smoothstep(head - 8.0, head + 8.0, vPoint.x);
  haze = max(haze, 0.9 * mix(uHue, vec3(1.0), 0.1) * exp(-ahead * ahead / 75.0) * isRunning);
  vec4 color = vec4(haze, max(haze.r, max(haze.g, haze.b)) * 0.6);
  color = over(color, uHue, body * disc(reach, 1.85));
  color = over(color, mix(uHue, vec3(1.0), 0.56), body * disc(reach, 0.65));
  float bead = disc(ahead, 4.0) * isRunning;
  for (int i = 0; i < 3; i++) {
    float place = uStart - mod(uAge * 31.7 + float(i) * 20.7, uStart - edge);
    bead = max(bead, disc(length(vec2(vPoint.x - place, reach)), 2.0) * (1.0 - isRunning));
  }
  gl_FragColor = over(color, mix(uHue, vec3(1.0), 0.88), bead) * uLevel;
}
`;
