import { expect, it } from "bun:test";
import { MeshStandardMaterial, Scene, ShaderChunk, ShaderLib } from "three";
import {
  configurePaintedClothing,
  sampleCharacterEyes,
  shadeGlowingEyes,
  shadePaintedClothing,
  shadeShadowFace,
} from "@/libs/rendering/world3d/characterShading";

it("filters painted eyes and lips together before lighting and leaves emissive eyes alone", () => {
  const shader = { ...ShaderLib.standard };
  shadePaintedClothing(shader);
  const vertex = shader.vertexShader;
  expect(vertex.indexOf("paintedPoint = position")).toBeGreaterThan(
    vertex.indexOf("#include <begin_vertex>"),
  );
  expect(vertex.indexOf("paintedPoint = position")).toBeLessThan(
    vertex.indexOf("#include <skinning_vertex>"),
  );
  const fragment = shader.fragmentShader.replace(
    "#include <map_fragment>",
    ShaderChunk.map_fragment,
  );
  const filter = fragment.indexOf("textureGrad(map, vMapUv");
  expect(fragment.match(/textureGrad\(map, vMapUv/g)).toHaveLength(1);
  expect(fragment).toContain("max(lid, mouth)");
  expect(fragment).toContain("vec4 sampledDiffuseColor");
  expect(filter).toBeGreaterThan(fragment.indexOf("vec4 sampledDiffuseColor"));
  expect(filter).toBeLessThan(fragment.indexOf("#include <lights_fragment_begin>"));
  expect(fragment.slice(0, filter)).toContain("if (footprint >");
  expect(fragment).toContain("hemisphereLights[0].skyColor");
  expect(fragment).toContain("sky*day*cloth*(1.-sunlit)");
  expect(fragment).toContain("smoothstep(.80,.86,paintedPoint.y)");
  expect(fragment).toContain("if (characterDaylight && characterSunlight)");
  expect(fragment).toContain(
    "float facingSun = dot(normal,directionalLights[0].direction)",
  );
  expect(fragment).toMatch(/float keyBand = [^;]*facingSun\) \* sunlit;/);
  expect(fragment).toMatch(/vec3 foldLight = [^;]*rim \* sunlit;/);
  const lunar = fragment.indexOf("float dusk = (1.-day)*cloth");
  expect(lunar).toBeGreaterThan(fragment.indexOf("if (characterSunlight)"));
  expect(fragment.indexOf("outgoingLight += dusk")).toBeGreaterThan(lunar);
  for (const apply of [shadeGlowingEyes, shadeShadowFace]) {
    const emissive = { ...ShaderLib.standard };
    apply(emissive);
    expect(emissive.fragmentShader).not.toContain("paintedPoint");
    expect(emissive.fragmentShader).not.toContain("facingSky");
    expect(emissive.fragmentShader).not.toContain("characterSunlight");
    expect(emissive.fragmentShader).not.toContain("characterDaylight");
    expect(emissive.fragmentShader).not.toContain("outgoingLight += dusk");
  }
});

it("compresses high direct light on painted surfaces without flattening sky or eye emission", () => {
  for (const apply of [shadePaintedClothing, shadeGlowingEyes, shadeShadowFace]) {
    const shader = { ...ShaderLib.standard };
    apply(shader);
    const fragment = shader.fragmentShader;
    const start = fragment.indexOf("float sun=directionalLights");
    const end = fragment.indexOf("#include <opaque_fragment>");
    expect(start).toBeGreaterThan(fragment.indexOf("vec3 outgoingLight"));
    const compress = fragment.indexOf("float excess=", start);
    expect(compress).toBeGreaterThan(start);
    expect(end).toBeGreaterThan(compress);
    const fill = fragment.slice(start, compress);
    expect(fill).toContain("outgoingLight+=day");
    expect(fill).toContain("reflectedLight.indirectDiffuse");
    expect(fill).not.toContain("totalEmissiveRadiance");
    const grade = fragment.slice(compress, end);
    expect(grade).toContain("outgoingLight-=");
    expect(grade).toContain("reflectedLight.directDiffuse");
    expect(grade).toContain("reflectedLight.directSpecular");
    expect(grade).not.toContain("indirect");
    expect(grade).not.toContain("totalEmissiveRadiance");
    if (apply !== shadePaintedClothing)
      expect(fragment).toContain("totalEmissiveRadiance *=");
  }
});

it("switches the painted cloth highlight per scene without recompiling", () => {
  const cloth = new MeshStandardMaterial();
  configurePaintedClothing(cloth);
  const scene = new Scene(),
    preview = new Scene();
  const shader = {
    ...ShaderLib.standard,
    uniforms: {} as Record<string, { value: unknown }>,
  };
  cloth.onBeforeCompile(
    shader as Parameters<typeof cloth.onBeforeCompile>[0],
    {} as never,
  );
  const version = cloth.version,
    key = cloth.customProgramCacheKey();
  const draw = (target: Scene) => {
    cloth.onBeforeRender(
      {} as never,
      target,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    return shader.uniforms.characterSunlight?.value;
  };
  try {
    expect(draw(scene)).toBe(false);
    scene.userData.characterSunlight = true;
    expect(draw(scene)).toBe(true);
    expect(shader.uniforms.characterDaylight?.value).toBe(false);
    scene.userData.characterDaylight = true;
    expect(draw(scene)).toBe(true);
    expect(shader.uniforms.characterDaylight?.value).toBe(true);
    expect(draw(preview)).toBe(false);
    expect(shader.uniforms.characterDaylight?.value).toBe(false);
    scene.userData.characterDaylight = false;
    expect(draw(scene)).toBe(true);
    expect(shader.uniforms.characterDaylight?.value).toBe(false);
    scene.userData.characterSunlight = false;
    expect(draw(scene)).toBe(false);
    expect(cloth.version).toBe(version);
    expect(cloth.customProgramCacheKey()).toBe(key);
  } finally {
    cloth.dispose();
  }
});

it("replays fitted expressions from clip time and keeps each actor independent", () => {
  const actor = new Scene(),
    other = new Scene();
  const cloth = new MeshStandardMaterial();
  configurePaintedClothing(cloth, "female", actor);
  const shader = {
    ...ShaderLib.standard,
    uniforms: {} as Record<string, { value: unknown }>,
  };
  cloth.onBeforeCompile(
    shader as Parameters<typeof cloth.onBeforeCompile>[0],
    {} as never,
  );
  const pose = shader.uniforms.expression?.value as { x: number; y: number; z: number };
  try {
    sampleCharacterEyes(actor, "idle", 3.5);
    expect(pose.y).toBeLessThan(0);
    sampleCharacterEyes(actor, "punch", 0.22);
    expect(pose.z).toBeGreaterThan(0);
    expect(pose.y).toBeGreaterThan(0);
    sampleCharacterEyes(actor, "hurt", 0.1);
    expect(pose.x).toBe(1);
    sampleCharacterEyes(actor, "idle", 1.73);
    expect(pose.x).toBe(1);
    expect(pose.z).toBe(0);
    sampleCharacterEyes(other, "stand", 0);
    expect(pose.x).toBe(1);
    sampleCharacterEyes(actor, "idle", 0.2);
    expect([pose.x, pose.y, pose.z]).toEqual([0, -0, 0]);
  } finally {
    cloth.dispose();
  }
});
