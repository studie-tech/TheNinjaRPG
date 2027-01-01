import {
  BufferGeometry,
  type Camera,
  Float32BufferAttribute,
  type Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  Uint8BufferAttribute,
  Vector3,
} from "three";
import {
  WORLD_MODEL_RENDER_LAYER,
  WORLD_MODEL_SHADOW_LAYER,
} from "@/libs/rendering/world3d/modelInstances";
import {
  bindWorldGrain,
  worldGrainUniforms,
} from "@/libs/rendering/world3d/terrainSurface";
import type { WallModelKind } from "@/libs/rendering/world3d/wallLayout";

/** Hysteresis keeps a detailed wall until the last close section recedes. */
export const wallDetailRadius = (camera: Camera, detailed: boolean) =>
  Math.abs(camera.projectionMatrix.elements[5]) * (detailed ? 8.3 : 7);

/** Select detail on the compact draw batches, preserving source geometry on the model's pick cells. */
export const createWallDetail = (
  kind: WallModelKind,
  source: Object3D,
  container: Group,
  winter = false,
) => {
  if (kind !== "panel" && kind !== "pier") return;
  const parts: Mesh[] = [];
  source.traverseVisible((node) => {
    if (node instanceof Mesh) parts.push(node);
  });
  const part = parts[0];
  if (!part || parts.length !== 1 || !part.geometry.attributes.color) return;
  const batch = container.children.find(
    (node): node is InstancedMesh =>
      node instanceof InstancedMesh && node.layers.isEnabled(WORLD_MODEL_RENDER_LAYER),
  );
  if (!batch) return;
  const caster = container.children.find(
    (node): node is InstancedMesh =>
      node instanceof InstancedMesh && node.layers.isEnabled(WORLD_MODEL_SHADOW_LAYER),
  );
  const near = batch.geometry;
  // Placements include the GLB node's position and quantisation scale.
  const frame = source.matrixWorld.clone().invert().multiply(part.matrixWorld);
  const local = frame.clone().invert();
  const overview =
    batch.material instanceof MeshStandardMaterial &&
    batch.material !== part.material &&
    batch.material.vertexColors
      ? wallProfile(kind, "overview").applyMatrix4(local)
      : undefined;
  if (overview && batch.material instanceof MeshStandardMaterial)
    configureWallSurface(batch.material, frame, kind, winter);
  const far = wallProfile(kind).applyMatrix4(local);
  const silhouette = caster && wallProfile(kind, "shadow").applyMatrix4(local);
  far.computeBoundingBox();
  const origin = new Vector3();
  far.boundingBox?.getCenter(origin);
  const matrix = new Matrix4(),
    point = new Vector3();
  // Main and reflection cameras alternate over one colour batch. Keep their return margins independent.
  const previous = new WeakMap<Camera, BufferGeometry>();
  const select = (
    mesh: InstancedMesh,
    camera: Camera,
    last: BufferGeometry,
    profile: BufferGeometry,
  ) => {
    // Keep detail if even one section reaches a third of the picture height.
    const limit = wallDetailRadius(camera, last === near);
    if (!("fov" in camera)) return limit >= 1 ? near : profile;
    // At 30 focal lengths the 6 cm jamb relief is a thousandth of the
    // picture height. Shadows already have a separate, closed profile.
    const outer =
      Math.abs(camera.projectionMatrix.elements[5]) * (last === overview ? 25 : 30);
    let result = profile === far && overview ? overview : profile;
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix);
      point.copy(origin).applyMatrix4(matrix).applyMatrix4(mesh.matrixWorld);
      const distance = point.distanceToSquared(camera.position);
      if (distance <= limit * limit) return near;
      if (distance <= outer * outer) result = profile;
    }
    return result;
  };
  return {
    update(camera: Camera) {
      if (batch.count) {
        batch.geometry = select(batch, camera, previous.get(camera) ?? near, far);
        previous.set(camera, batch.geometry);
      }
      // Off-screen sections can cast onto visible ground. Test the sun's selection independently.
      if (caster?.count && silhouette && camera.userData.worldReflection !== true)
        caster.geometry = select(caster, camera, caster.geometry, silhouette);
    },
    dispose: () => {
      overview?.dispose();
      far.dispose();
      silhouette?.dispose();
    },
  };
};

/** Use the same native stone courses on both meshes, including quantised GLB nodes. */
const configureWallSurface = (
  material: MeshStandardMaterial,
  frame: Matrix4,
  kind: "panel" | "pier",
  winter: boolean,
) => {
  const before = material.onBeforeCompile,
    key = material.customProgramCacheKey();
  const uniforms = {
    ...bindWorldGrain(material),
    wallFrame: { value: frame },
    wallPier: { value: kind === "pier" },
    wallWinter: { value: winter },
  };
  material.customProgramCacheKey = () => `${key}/wall-surface`;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `uniform mat4 wallFrame;
     varying vec4 vWall;
     ${shader.vertexShader}`.replace(
      "#include <worldpos_vertex>",
      `#include <worldpos_vertex>
      vWall = wallFrame * vec4(position,1.);
      #ifdef USE_INSTANCING
        vWall.w = fract(dot(instanceMatrix[3].xz,vec2(.383,.271)));
      #endif`,
    );
    shader.fragmentShader = `${worldGrainUniforms}
      uniform bool wallPier;
      uniform bool wallWinter;
      varying vec4 vWall;
      ${shader.fragmentShader}`.replace(
      "#include <normal_fragment_maps>",
      `#include <normal_fragment_maps>\n${wallSurface}`,
    );
  };
};

const wallSurface = `
  vec3 colour = diffuseColor.rgb;
  float y = vWall.y;
  bool stone = colour.g > max(colour.r,colour.b);
  bool roof = colour.b > colour.g;
  float grain = 0.;
  if (worldSurfaceClose && worldTerrainDetail > 0.) {
    vec2 sampleAt = roof ? mat2(.19,.084,-.084,.19)*vWorldCloudPosition.xz :
      vec2(vWall.x+vWall.z,y) * (stone ? vec2(1.4,1.17) : vec2(3.2,.31)) + vWall.w;
    grain = texture2D(worldTerrainSurface,sampleAt).r-.43;
    diffuseColor.rgb *= 1. + grain * .78;
  }
  if (stone) {
    // Match the half-block offset on alternating rows of the physical panels.
    float course = wallPier ? .372 : .364;
    float foot = wallPier ? .30 : .195;
    float lintel = wallPier ? 1.85 : 1.77;
    vec3 rock = wallWinter ? vec3(.135,.15,.197) : vec3(.153,.166,.144);
    vec2 grid = vec2(wallPier ? 0. : 3.*vWall.x,y/course);
    vec2 aa = max(vec2(.006),fwidth(grid)*.46);
    float jamb = abs(abs(vWall.x)-.33);
    if (y > foot && y < lintel) {
      grid.x += .5 * (1.-mod(floor(grid.y),2.));
      vec2 rim = abs(fract(grid+.5)-.5);
      if (wallPier) rim.x = .5;
      float shade = fract(dot(floor(grid),vec2(.615,.372))+vWall.w);
      shade = fract((shade + vWall.w) * (3.17 + shade));
      if (worldSurfaceClose) rim -= grain*.039 + .014*smoothstep(.028,.147,grain);
      vec2 block = smoothstep(vec2(.009)-aa,vec2(.052)+aa,rim);
      float joint = min(block.x,block.y);
      float lip = smoothstep(.835,.98,fract(grid.y)) * joint;
      float relief = 1.-smoothstep(.085,.24,max(aa.x,aa.y));
      float facet = (.62+.76*shade) * (.45+.55*joint+.47*lip);
      float contact = wallPier ? 1. : .53+.47*smoothstep(.03,.095,jamb);
      diffuseColor.rgb = rock * mix(.91,facet,relief) * contact * (1.+grain*.77);
      if (worldSurfaceClose) {
        diffuseColor.rgb *= mix(vec3(.94,.97,1.),vec3(1.09,1.04,1.),shade*relief);
        // Moisture settles into the lower joints below the exposed bevel.
        float moss = smoothstep(.015,.13,grain) * (1.-smoothstep(foot,.97,y)) * relief;
        if (!wallWinter) diffuseColor.rgb *= mix(vec3(1.),vec3(.53,.81,.39),moss*(1.-.61*joint));
        normal = normalize(normal + viewMatrix[1].xyz * (.63*lip-.18*(1.-joint)) * relief);
      }
    } else {
      float plinth = wallPier ? 1.12 : .86 + .21*vWall.w;
      diffuseColor.rgb = rock * plinth * (.71 + .56 * smoothstep(0.,foot,y) + grain);
    }
    diffuseColor.rgb *= (1.-.52*smoothstep(lintel-.28,lintel,y)) *
                        (.76+.24*smoothstep(foot,foot+.26,y));
    // Pure green marks the overview body. Keep the beam and upright
    // colours on the stone face when their physical relief is subpixel.
    if (colour.r == 0. && colour.b == 0.) {
      float timber = step(lintel,y);
      if (!wallPier) {
        float upright = 1.-smoothstep(.025,.045+aa.x*.33,jamb);
        timber = max(timber,step(foot,y)*upright);
      }
      vec3 beam = wallPier ? vec3(9.,6.,3.) : vec3(25.,14.,7.);
      diffuseColor.rgb = mix(diffuseColor.rgb,beam * vec3(.80,.88,.99) *
        ((.79+.23*vWall.w)/255.),timber);
    }
  } else if (roof) {
    if (wallWinter) {
      float rise = dot(normal,viewMatrix[1].xyz);
      float cap = smoothstep(.42,.57,.39 + .153*smoothstep(2.06,2.27,y)+grain*.61);
      diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.56,.69,.8),cap*smoothstep(.15,.83,rise));
    }
  } else {
    diffuseColor.rgb *= vec3(.80,.88,.99) * (.79+.23*vWall.w);
  }
`;

// The panel's masonry courses share one face behind the timber uprights.
const wallProfile = (
  kind: "panel" | "pier",
  detail: "shadow" | "overview" | "distant" = "distant",
) => {
  const positions: number[] = [],
    colours: number[] = [],
    indices: number[] = [];
  const stone = [47, 51, 43],
    light = [73, 78, 66],
    wood = [25, 14, 7],
    trim = [9, 6, 3],
    slate = [12, 24, 35];
  const face = (colour: number[], ...points: [number, number, number][]) => {
    const start = positions.length / 3;
    for (const point of points) {
      positions.push(...point);
      colours.push(...colour);
    }
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
  };
  const band = (
    y: number,
    top: number,
    w: number,
    d: number,
    colour: number[],
    u = w,
    v = d,
  ) => {
    for (const s of [-1, 1]) {
      face(
        colour,
        [-s * w, y, s * d],
        [s * w, y, s * d],
        [s * u, top, s * v],
        [-s * u, top, s * v],
      );
      face(
        colour,
        [s * w, y, s * d],
        [s * w, y, -s * d],
        [s * u, top, -s * v],
        [s * u, top, s * v],
      );
    }
  };
  const top = kind === "panel" ? 2.265 : 2.32;
  const cap = kind === "panel" ? 0.56 : 0.065;
  if (detail === "shadow") {
    // Close the underside for the depth pass, which may render only back faces.
    const panel = kind === "panel";
    const w = panel ? 0.494 : 0.25,
      d = panel ? 0.18 : 0.25;
    const lip = panel ? 0.54 : 0.34,
      edge = panel ? 0.335 : 0.34;
    const eave = panel ? 1.9 : 2.03;
    face(stone, [-w, 0, -d], [w, 0, -d], [w, 0, d], [-w, 0, d]);
    band(0, eave, w, d, stone);
    band(eave, eave, w, d, trim, lip, edge);
    band(eave, top, lip, edge, slate, cap, 0.065);
  } else if (kind === "panel") {
    if (detail === "overview") {
      band(0, 1.9, 0.51, 0.18, [0, 51, 0], 0.525, 0.21);
    } else {
      band(0, 1.82, 0.494, 0.18, stone);
      for (const s of [-1, 1]) {
        for (const x of [-0.33, 0.33]) {
          const a = x - s * 0.035,
            b = x + s * 0.035,
            z = s * 0.24;
          face(wood, [a, 0.19, z], [b, 0.19, z], [b, 1.81, z], [a, 1.81, z]);
          for (const edge of [a, b]) {
            const front = edge === a ? s * 0.18 : z,
              back = edge === a ? z : s * 0.18;
            face(
              wood,
              [edge, 0.19, front],
              [edge, 0.19, back],
              [edge, 1.81, back],
              [edge, 1.81, front],
            );
          }
        }
      }
      band(0.065, 0.195, 0.51, 0.205, light);
      band(1.77, 1.91, 0.525, 0.21, wood);
    }
    band(1.9, 1.975, 0.525, 0.21, trim, 0.54, 0.335);
    band(1.975, 2.2, 0.54, 0.335, slate, 0.54, 0.045);
    band(2.2, 2.265, 0.56, 0.065, slate);
  } else {
    if (detail === "overview") {
      band(0, 2.03, 0.25, 0.25, [0, 51, 0], 0.29, 0.29);
    } else {
      band(0, 1.86, 0.25, 0.25, stone);
      band(0, 0.3, 0.285, 0.285, light);
      band(1.85, 2.03, 0.29, 0.29, trim);
    }
    band(2.03, 2.32, 0.34, 0.34, slate, 0.065, 0.065);
  }
  face(
    slate,
    [-cap, top, 0.065],
    [cap, top, 0.065],
    [cap, top, -0.065],
    [-cap, top, -0.065],
  );
  const geometry = new BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Uint8BufferAttribute(colours, 3, true));
  geometry.computeVertexNormals();
  return geometry;
};
