import { InstancedMesh, MeshStandardMaterial, type Object3D } from "three";
import {
  bindWorldGrain,
  worldGrainUniforms,
} from "@/libs/rendering/world3d/terrainSurface";

/** Static props share the landscape's mip chain. Work in metres after instancing
 * so quantized models and hand-built street batches have the same grain size. */
export const configurePropSurface = (
  material: MeshStandardMaterial,
  finish: "solid" | "organic" | "street" = "solid",
) => {
  if (material.transparent || material.emissiveMap || material.emissive.getHex() !== 0)
    return;
  const organic =
    finish === "street"
      ? "vStreetFabric.y == 0. && vStreetFabric.x > 0. && vStreetFabric.x < .02"
      : String(finish === "organic");
  const before = material.onBeforeCompile,
    key = material.customProgramCacheKey(),
    grain = bindWorldGrain(material);
  material.customProgramCacheKey = () => `${key}/prop/${finish}`;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, grain);
    shader.fragmentShader = `${worldGrainUniforms}
    ${shader.fragmentShader}`.replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
    if (worldSurfaceClose && worldTerrainDetail > 0.) {
      vec3 point = cameraPosition - vViewPosition * mat3(viewMatrix);
      vec3 up = normal * mat3(viewMatrix);
      vec2 along = vec2(up.z,-up.x)/max(.001,length(up.xz));
      vec2 plane = abs(up.y) > .85 ? point.xz : vec2(dot(point.xz,along),point.y);
      vec3 paint = diffuseColor.rgb;
      bool organic = ${organic};
      // Stretch the grain along warm joinery. Neutral stone keeps round pores.
      float wood = organic ? 0. : smoothstep(.01,.085,min(paint.r-paint.g,paint.g-paint.b)) *
                   (1.-smoothstep(.42,.82,paint.r));
      vec2 uv = organic ? vec2(point.x+.67*point.z,point.y)*vec2(6.4,1.9)
                        : plane * mix(vec2(1.34),vec2(.51,3.8),wood);
      float detail = 1.-smoothstep(.035,.14,length(fwidth(point)));
      float fleck = texture2D(worldTerrainSurface,uv).r - .43;
      float fibre = plane.y*79. + fleck*3.;
      float ring = sin(fibre)*(1.-smoothstep(.72,2.4,fwidth(fibre)));
      float wear = detail*clamp(fleck*(organic ? .91 : 1.52)+.13*wood*ring,-.47,.5);
      if (organic) {
        float edge = 1.-abs(normal.z);
        diffuseColor.rgb *= mix(vec3(.74,.77,.91),vec3(1.07,1.04,1.),smoothstep(-.7,.45,up.y));
        diffuseColor.rgb += vec3(.047,.036,.022)*edge*edge*detail*smoothstep(-.1,.7,up.y);
      }
      diffuseColor.rgb *= 1.+wear;
      roughnessFactor = clamp(roughnessFactor - .26*wear, .0525, 1.);
    }`,
    );
  };
};

/** Only touch owned batch materials, once per surface shared by multiple cells. */
export const finishPropBatch = (root: Object3D) => {
  const seen = new Set<MeshStandardMaterial>();
  root.traverseVisible((part) => {
    if (!(part instanceof InstancedMesh)) return;
    const material = part.material;
    if (material instanceof MeshStandardMaterial && !seen.has(material)) {
      seen.add(material);
      configurePropSurface(material);
    }
  });
};
