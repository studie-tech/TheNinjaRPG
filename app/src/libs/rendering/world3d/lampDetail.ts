import {
  BufferGeometry,
  type Camera,
  type Group,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Vector2,
  Vector3,
} from "three";
import { travelPixelsPerMetre } from "@/libs/rendering/world3d/exploration";
import {
  WORLD_MODEL_RENDER_LAYER,
  WORLD_MODEL_SHADOW_LAYER,
} from "@/libs/rendering/world3d/modelInstances";
import { windowMaterial } from "@/libs/rendering/world3d/structureWindows";

/** Sample the village grain once per lamp surface. The stone shaft and
 * its fittings share a batch, with neutral swatches reserved for stone. */
export const lampFinish = (paper: boolean) => `
  if (worldSurfaceClose && worldTerrainDetail > 0.) {
    vec3 point = cameraPosition - vViewPosition * mat3(viewMatrix);
    vec2 uv = vec2(dot(point.xz,vec2(.75,.65)),point.y);
    float grain = texture2D(worldTerrainSurface,uv*3.).r - .43;
    ${paper ? lanternPaper : lanternStone}
  }
`;

const lanternStone = `
    vec3 paint = diffuseColor.rgb;
    float stone = 1. - smoothstep(.055,.085,abs(paint.r-paint.g)+abs(paint.g-paint.b));
    diffuseColor.rgb *= 1. + grain * (1.1 + 1.65*stone);
    diffuseColor.rgb *= mix(vec3(1.),vec3(.78,.80,.96),stone);
`;

const lanternPaper = `
    float course = uv.y * 7.;
    float width = max(.01,fwidth(course));
    float rib = (1.-smoothstep(.012,.036+width,abs(fract(course)-.5))) * (1.-smoothstep(.12,.45,width));
    float glow = smoothstep(.1,.94,abs(dot(normal,normalize(vViewPosition))));
    vec3 wick = max(totalEmissiveRadiance,vec3(.76,.27,.045));
    totalEmissiveRadiance = wick * vec3(2.48,1.63,.88) * (.40+.82*glow) * (1.+grain*.83-.63*rib);
    diffuseColor.rgb *= .48;
`;

/** The six horizontal ribs follow the paper exactly, so paint them on its surface
 * and keep the caps, wire and timber solid even as the rope fades from view. */
export const paintLampRibs = (batch: Group) => {
  const parts = batch.children.filter(
    (node): node is InstancedMesh<BufferGeometry, MeshStandardMaterial> =>
      node instanceof InstancedMesh &&
      node.material instanceof MeshStandardMaterial &&
      (node.layers.isEnabled(WORLD_MODEL_RENDER_LAYER) ||
        node.layers.isEnabled(WORLD_MODEL_SHADOW_LAYER)),
  );
  const shade = parts.find((part) => part.material.name === windowMaterial);
  const support = parts.find(
    (part) => part.material.name === "masonry-timber-and-roof",
  );
  if (!shade || !support) return;
  const source = support.geometry;
  const { index } = source;
  const colour = source.attributes.color;
  if (!index || !colour) return;
  const kept: number[] = [],
    collars: number[] = [];
  // Timber, bronze ribbing and gold collars share a single vertex-coloured primitive.
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    const r = Math.round(colour.getX(a) * 255);
    const g = Math.round(colour.getY(a) * 255);
    const b = Math.round(colour.getZ(a) * 255);
    if (r === 119 && g === 53 && b === 8) continue;
    const target = r === 139 && g === 95 && b === 37 ? collars : kept;
    target.push(a, index.getX(i + 1), index.getX(i + 2));
  }
  if (!kept.length || kept.length + collars.length === index.count) return;
  shade.geometry.computeBoundingBox();
  const bounds = shade.geometry.boundingBox;
  if (!bounds || bounds.max.y <= bounds.min.y) return;
  const span = new Vector2(bounds.min.y, 1 / (bounds.max.y - bounds.min.y));
  const selected = new BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes))
    selected.setAttribute(name, attribute);
  // One draw range covers the solid post and shade fittings. Appending
  // the rope last lets a distant batch omit it without a second draw.
  selected.setIndex(kept.concat(collars));
  const stripped = selected.toNonIndexed();
  for (const part of parts) if (part.geometry === source) part.geometry = stripped;

  const material = shade.material;
  const before = material.onBeforeCompile,
    key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => `${key}/painted-ribs`;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.lampShadeSpan = { value: span };
    shader.vertexShader = `uniform vec2 lampShadeSpan;
varying float lampShadeY;
${shader.vertexShader}`.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
lampShadeY = (position.y-lampShadeSpan.x)*lampShadeSpan.y;`,
    );
    shader.fragmentShader = `varying float lampShadeY;
${shader.fragmentShader}`.replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
 float spacing = 0.203;
 float rib = 0.238 + spacing * clamp(floor((lampShadeY-0.238)/spacing+0.5), 0.0, 3.0);
 float edge = min(abs(lampShadeY-0.051),abs(lampShadeY-0.983));
 float aa = max(fwidth(lampShadeY)*0.55,0.001);
 float copper = (1.0-smoothstep(0.013-aa,0.013+aa,min(abs(lampShadeY-rib),edge))) * min(1.0,0.022/aa);
 diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.467,0.208,0.031),copper);
 totalEmissiveRadiance*=1.0-copper;`,
    );
  };
  const frameCount = kept.length;
  const fullCount = frameCount + collars.length;
  const detailed = new WeakMap<Camera, boolean>();
  const pose = new Matrix4(),
    point = new Vector3();
  return {
    update(camera: Camera, pixelHeight: number) {
      if (fullCount === frameCount) return;
      const limit = detailed.get(camera) === false ? 1.25 : 1;
      const scale = support.matrixWorld.getMaxScaleOnAxis();
      let close = false;
      for (let i = 0; i < support.count; i++) {
        support.getMatrixAt(i, pose);
        // The two bindings are 0.036 units thick around the post's crossbar.
        point.set(0.358, 0.706, 0).applyMatrix4(pose).applyMatrix4(support.matrixWorld);
        const thickness = 0.036 * scale * pose.getMaxScaleOnAxis();
        if (travelPixelsPerMetre(camera, pixelHeight, point) * thickness >= limit) {
          close = true;
          break;
        }
      }
      detailed.set(camera, close);
      stripped.setDrawRange(0, close ? fullCount : frameCount);
    },
    dispose: () => stripped.dispose(),
  };
};
