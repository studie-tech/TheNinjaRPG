import {
  DoubleSide,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Vector2,
  Vector3,
} from "three";
import { FARM_PLOT_COLUMNS } from "@/drizzle/constants";
import {
  FARM_PLOT_SIZE,
  FARM_PLOT_SPACING,
  FARM_SOIL_HEIGHT,
} from "@/libs/rendering/scenes/farmLayout";
import { createVergeFlowers } from "@/libs/rendering/world3d/plantGeometry";

// Yard-local light pools, including across the join between paving and earth.
export const farmLampShader = `uniform float farmLamp;
float farmLampGlow(vec2 yard){
  vec2 front=vec2(abs(yard.x+3.7)-1.24,yard.y+.855);
  vec2 gate=yard-vec2(3.148,-1.3);
  float separation=min(dot(front,front),dot(gate,gate));
  return farmLamp*(1.-smoothstep(.0,2.1,separation))/(1.+separation*1.95);
}`;

// Anchored to the fence or shed. The last row of beds can be incomplete.
const flowers = [
  [-5.59, -2.62, 1.04],
  [-5.47, -2.01, 0.72],
  [-2.25, -2.59, 0.85],
  [1.32, -3.56, 0.71],
  [1.76, -3.52, 1.02],
  [2.43, -3.65, 0.63],
  [5.56, -3.44, 1.1],
  [5.49, -2.73, 0.77],
  [5.62, 0.7, 0.92],
] as const;

/** Keep all decoration off the plot plane and shade the soil in the
 * existing yard pass. Bed and crop hit tests remain independent. */
export const createFarmBorder = (ground: MeshStandardMaterial, lamp = { value: 0 }) => {
  const mesh = new InstancedMesh(
    createVergeFlowers(),
    new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.91 }),
    flowers.length,
  );
  mesh.name = "farm-border";
  mesh.receiveShadow = true;
  mesh.raycast = () => {};
  const field = new Vector2();
  const key = ground.customProgramCacheKey(),
    before = ground.onBeforeCompile;
  ground.customProgramCacheKey = () => `${key}/farm-yard`;
  ground.onBeforeCompile = (shader, renderer) => {
    before.call(ground, shader, renderer);
    shader.uniforms.farmLamp = lamp;
    shader.uniforms.farmField = { value: field };
    shader.fragmentShader = `uniform vec2 farmField;${farmLampShader}
      ${shader.fragmentShader}`
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
      {
        vec2 yard = vTerrainSurface.xy + vec2(0.0,farmField.y);
        vec2 plot = yard / ${FARM_PLOT_SPACING} + vec2(${FARM_PLOT_COLUMNS.toFixed(1)}*0.5, 0.0);
        vec2 bounds=vec2(${(FARM_PLOT_COLUMNS - 1).toFixed(1)},ceil(farmField.x/${FARM_PLOT_COLUMNS.toFixed(1)})-1.);
        vec2 cell = clamp(floor(plot),vec2(0.),max(bounds,vec2(0.)));
        float index = cell.y * ${FARM_PLOT_COLUMNS.toFixed(1)} + cell.x;
        vec2 gap = abs(plot-cell-0.5)*${FARM_PLOT_SPACING} - ${FARM_PLOT_SIZE / 2};
        float bed = index<farmField.x ? length(max(gap+.12,0.))-.12 : 1.;
        vec2 corner = abs(yard+vec2(3.7,1.9))-vec2(1.342,0.95);
        float shed = max(corner.x,corner.y);
        vec2 tree=yard-vec2(4.62,-2.02),well=yard-vec2(1.8,-2.33);
        vec2 trellis=max(abs(yard+vec2(.5,3.29))-vec2(1.31,.03),0.);
        float fence=min(abs(yard.y+4.),abs(abs(yard.x)-6.));
        float hedge=min(min(length(tree)*.56,length(trellis)),fence*.96);
        if(worldTerrainDetail>.5){
          float s=texture2D(worldTerrainSurface,yard*.263).r-.5;
          float grit=worldSurfaceClose?texture2D(worldTerrainSurface,yard*1.527).r-.5:0.;
          float shift=.51*s+.167*grit;
          float trail=abs(yard.y+.66+.091*sin(yard.x*1.93))-.271;
          trail=max(trail,abs(yard.x+.994)-4.21);
          float path=1.-smoothstep(-.11,.48,min(trail,length(well)-.682)+shift);
          float rim=1.-smoothstep(-.11,.139,bed+shift*.29);
          float grass=1.-smoothstep(.162,1.493,hedge+shift);
          vec3 warm=vec3(.454,.282,.127)*(1.+s*.64+grit*.52);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.071,.164,.044)*(1.+shift*1.32),grass*.75);
          diffuseColor.rgb=mix(diffuseColor.rgb,warm,max(.82*path,.75*rim));
        }
        if(worldGroundContacts){
          float shade=min(min(bed,shed),length(well)-.59);
          shade=min(shade,length(tree)-.19);
          shade=min(shade,length(yard+vec2(1.72,1.64))-.369);
          shade=min(shade,length(yard-vec2(5.266,-1.34))-.29);
          shade=min(shade,length(yard-vec2(4.01,-1.026))-.306);
          shade=min(shade,length(yard+vec2(1.03,1.52))-.309);
          shade=min(shade,length(yard-vec2(3.148,-1.3))-.192);
          float canopy=1.-smoothstep(.0,1.972,length(tree));
          diffuseColor.rgb*=1.-.49*(1.-smoothstep(-.067,.226,shade));
          diffuseColor.rgb*=1.-.25*canopy-.263*(1.-smoothstep(.0,.62,hedge));
        }
      }`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
       if(farmLamp>0.){
         vec2 yard=vTerrainSurface.xy+vec2(0.,farmField.y);
         totalEmissiveRadiance+=farmLampGlow(yard)*vec3(.23,.081,.013)*diffuseColor.rgb*2.7;
       }`,
      );
  };
  return {
    mesh,
    lightShed(material: MeshStandardMaterial) {
      const key = material.customProgramCacheKey(),
        before = material.onBeforeCompile;
      material.customProgramCacheKey = () => `${key}/farm-shed`;
      material.onBeforeCompile = (shader, renderer) => {
        before.call(material, shader, renderer);
        shader.uniforms.farmLamp = lamp;
        shader.uniforms.farmField = { value: field };
        shader.fragmentShader = `uniform vec2 farmField;${farmLampShader}
       ${shader.fragmentShader}`.replace(
          "#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>
       vec2 yard=vWorldCloudPosition.xz+vec2(0.,farmField.y);
       float glow=farmLampGlow(yard)*(1.-smoothstep(1.66,2.,vWorldCloudPosition.y));
       totalEmissiveRadiance+=glow*vec3(.188,.071,.014)*diffuseColor.rgb*3.;
       `,
        );
      };
    },
    arrange(total: number, half: number) {
      field.set(total, half);
      const matrix = new Matrix4(),
        size = new Vector3();
      flowers.forEach(([x, z, scale], i) => {
        matrix.makeRotationY(2.39 * i).scale(size.setScalar(scale));
        matrix.setPosition(x, -FARM_SOIL_HEIGHT, z - half);
        mesh.setMatrixAt(i, matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    },
    dispose() {
      mesh.removeFromParent();
      mesh.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
    },
  };
};
