import {
  Box3,
  BufferAttribute,
  type BufferGeometry,
  type Matrix4,
  type MeshStandardMaterial,
  Vector3,
} from "three";

export const windowMaterial = "warm-window-glass";
export type WindowLight = {
  point: Vector3;
  tone: number;
  outward: Vector3;
  height: number;
  width: number;
};

/** Each pane has separate face vertices. Group connected triangles so a split
 * face, including a centre seam, gets one continuous set of window coordinates. */
export const createWindowGeometry = (
  source: BufferGeometry,
  transform: Matrix4,
  lights?: WindowLight[],
) => {
  const geometry = source.clone();
  const position = geometry.getAttribute("position");
  const normals = geometry.getAttribute("normal");
  const grid = new BufferAttribute(new Uint8Array(position.count * 4), 4, true);
  const tone = new BufferAttribute(new Uint8Array(position.count), 1, true);
  geometry.setAttribute("windowGrid", grid);
  geometry.setAttribute("roomTone", tone);
  const indices = geometry.index;
  if (!indices) return geometry;
  const faces = new Map<number, Set<number>>();
  for (let i = 0; i < indices.count; i += 3) {
    const a = indices.getX(i),
      b = indices.getX(i + 1),
      c = indices.getX(i + 2);
    const face = faces.get(a) ?? faces.get(b) ?? faces.get(c) ?? new Set<number>();
    for (const index of [a, b, c]) {
      const other = faces.get(index);
      if (other === face) continue;
      if (other) {
        for (const vertex of other) {
          faces.set(vertex, face);
          face.add(vertex);
        }
      } else {
        face.add(index);
        faces.set(index, face);
      }
    }
  }

  const bounds = new Box3(),
    size = new Vector3(),
    point = new Vector3();
  const read = (index: number) =>
    point.fromBufferAttribute(position, index).applyMatrix4(transform);
  for (const face of new Set(faces.values())) {
    bounds.makeEmpty();
    for (const index of face) bounds.expandByPoint(read(index));
    bounds.getSize(size);
    const axis = size.x > size.z ? "x" : "z";
    const width = size[axis];
    // Skip narrow pane edges and lanterns that share the glowing material.
    if (size.y < 0.4 || width < 0.4 || Math.min(size.x, size.z) > 0.001) continue;
    // Anchor the lamp to the room, so both faces and every triangle in the
    // pane share one level even when the detailed timber switches out.
    bounds.getCenter(point);
    const room =
      (Math.round(point.x * 2) * 73 +
        Math.round(point.z * 2) * 101 +
        Math.round(point.y * 2) * 157) &
      255;
    // Only the outward side of each ground-floor pane lights the street.
    if (lights && normals && point.y > 0.6 && point.y < 2.1) {
      const first = face.values().next().value;
      if (first !== undefined) {
        const outward = new Vector3()
          .fromBufferAttribute(normals, first)
          .transformDirection(transform);
        if (point.dot(outward) > 0)
          lights.push({
            point: point.clone().addScaledVector(outward, 0.18),
            tone: room / 255,
            outward,
            width,
            height: size.y,
          });
      }
    }
    // The timber grid spans four columns and two rows. Store each bar's
    // width as a fraction of a cell in the unscaled building.
    for (const index of face) {
      tone.setX(index, room / 255);
      read(index).sub(bounds.min);
      grid.setXYZW(
        index,
        point[axis] / width,
        point.y / size.y,
        (4 * 0.035) / width,
        (2 * 0.045) / size.y,
      );
    }
  }
  return geometry;
};

const lattice = { diamond: 0, ring: 1, square: 2, cross: 3 };
export type WindowLattice = keyof typeof lattice;

/** Filter the projected timber footprint as the cells shrink below pixel size. */
export const configureWindowGrid = (
  material: MeshStandardMaterial,
  distant: { value: boolean },
  pattern: WindowLattice = "diamond",
) => {
  const before = material.onBeforeCompile,
    key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => `${key}/window-grid-v6`;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.distantWindows = distant;
    shader.uniforms.latticePattern = { value: lattice[pattern] };
    shader.vertexShader = `uniform bool distantWindows;
      uniform vec3 structureFinish;
      attribute vec4 windowGrid;
      attribute float roomTone;
      varying vec4 vWindowGrid;
      varying float vRoomTone;
      ${shader.vertexShader}`.replace(
      "#include <project_vertex>",
      `#include <project_vertex>
      vWindowGrid = windowGrid;
      #ifdef VILLAGE_BATCH
        vRoomTone = fract(roomTone + vSite.w);
      #else
        vRoomTone = fract(roomTone + structureFinish.z);
      #endif
      if (distantWindows) {
        // Project the depth of the rails onto the glass at oblique angles.
        vec3 ray = transpose(normalMatrix) * (isOrthographic ? vec3(0.0,0.0,1.0) : -mvPosition.xyz);
        #ifdef VILLAGE_BATCH
          // The pane is authored in building coordinates. Transform the
          // view through its yaw and non-uniform storey height.
          mat3 basis=mat3(batchingMatrix);
          ray=transpose(basis)*ray/vec3(dot(basis[0],basis[0]),dot(basis[1],basis[1]),dot(basis[2],basis[2]));
        #endif
        vec2 slope = vec2(abs(normal.z) > 0.5 ? ray.x : ray.z,ray.y) / max(0.0001,abs(dot(normal,ray)));
        // Half the visible depth divided by the width of each rail.
        vec2 shift = clamp(slope * windowGrid.zw * vec2(0.82,0.72),-0.24,0.24);
        vWindowGrid.xy = windowGrid.xy * vec2(4.0,2.0) + shift;
        vWindowGrid.zw += 2.0 * abs(shift);
      }`,
    );
    shader.fragmentShader = `uniform bool distantWindows;
      uniform int latticePattern;
      varying vec4 vWindowGrid;
      varying float vRoomTone;
      ${shader.fragmentShader}`.replace(
      "#include <lights_physical_fragment>",
      `
      if (vWindowGrid.z > 0.0) {
        vec2 pane = distantWindows ? vWindowGrid.xy / vec2(4.0,2.0) : vWindowGrid.xy;
        // A soft glow low in the room, with the reveal darkening the perimeter.
        float room = vRoomTone;
        float light = smoothstep(0.015,0.32,room);
        vec2 offset = pane - vec2(0.27 + 0.4 * room,0.31 + 0.1 * light);
        float centre = 1.0 - smoothstep(0.015,0.38,dot(offset,offset));
        vec2 reveal = min(pane,1.0-pane);
        float edgeLight = smoothstep(0.0,0.16,min(reveal.x,reveal.y));
        totalEmissiveRadiance *= mix(vec3(0.51,0.30,0.18),vec3(1.28,1.53,1.92),centre);
        totalEmissiveRadiance *= 0.6 + 0.4*edgeLight;
        totalEmissiveRadiance *= 0.05 + light * (0.66 + 0.38 * room);
        vec3 paper = mix(vec3(0.28,0.48,0.88),vec3(1.0,0.98,0.92),light);
        diffuseColor.rgb *= paper * (0.66 + 0.34 * centre);
        if (worldSurfaceClose && worldTerrainDetail > 0.0) {
          // A finer lattice behind the structural bars. Filter it out
          // when a wooden strip no longer covers a projected pixel.
          vec2 cell = pane * 2.0;
          vec2 pixel = fwidth(cell);
          float width = max(0.002, dot(pixel, vec2(0.5)));
          float visible = 1.0 - smoothstep(0.084,0.19,width);
          // Keep the main bars legible as the pane turns edge-on.
          visible *= 1.0 - smoothstep(1.32,1.85,pixel.x / max(0.0001,pixel.y));
          vec2 diagonal = abs(fract(cell)-0.5);
          float seam = abs(diagonal.x + diagonal.y - 0.5);
          if (latticePattern == 1) seam = abs(length(diagonal)-0.414);
          if (latticePattern == 2) seam = abs(max(diagonal.x,diagonal.y)-0.32);
          if (latticePattern == 3) seam = abs(diagonal.x-diagonal.y);
          float lace = 1.0-smoothstep(0.027-width*0.52,0.031+width*0.52,seam);
          float upper = smoothstep(0.472,0.532,pane.y);
          float pattern = step(0.42,room)*max(upper,step(0.785,room));
          float timber = lace*visible*pattern;
          // Woven blinds are lowered by different amounts in quieter rooms.
          float blind = (1.0-step(0.42,room))*smoothstep(0.61+room*0.53,0.63+room*0.53,pane.y);
          diffuseColor.rgb *= 1.0 - 0.79*timber - 0.29*blind;
          totalEmissiveRadiance *= 1.0 - 0.94*timber - 0.69*blind;
        }
      }
      if (distantWindows) {
        vec2 pixel = max(fwidth(vWindowGrid.xy), vec2(0.0001));
        vec2 bar = vWindowGrid.zw;
        vec2 edge = abs(fract(vWindowGrid.xy+0.5)-0.5);
        edge = min(edge,0.5*min(vWindowGrid.xy, vec2(4.0,2.0)-vWindowGrid.xy));
        vec2 coverage = clamp((0.5*(bar+pixel)-edge)/pixel, vec2(0.0), min(vec2(1.0),bar/pixel));
        // Once a pixel spans a cell, use the average area of timber.
        coverage = mix(coverage,bar,smoothstep(vec2(0.5),vec2(1.0),pixel));
        float glass = (1.0-coverage.x)*(1.0-coverage.y);
        diffuseColor.rgb = mix(vec3(9.0,6.0,3.0)/255.0,diffuseColor.rgb,glass);
        totalEmissiveRadiance *= glass;
      }
      #include <lights_physical_fragment>`,
    );
  };
};
