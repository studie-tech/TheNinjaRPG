import {
  Box3,
  BufferAttribute,
  type BufferGeometry,
  type Matrix4,
  type MeshStandardMaterial,
  Vector3,
} from "three";

export const windowMaterial = "warm-window-glass";

/** Each pane has separate face vertices. Group connected triangles so a split
 * face, including a centre seam, gets one continuous set of window coordinates. */
export const createWindowGeometry = (source: BufferGeometry, transform: Matrix4) => {
  const geometry = source.clone();
  const position = geometry.getAttribute("position");
  const grid = new BufferAttribute(new Uint8Array(position.count * 4), 4, true);
  geometry.setAttribute("windowGrid", grid);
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
    // The timber grid spans four columns and two rows. Store each bar's
    // width as a fraction of a cell in the unscaled building.
    for (const index of face) {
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

/** Filter the projected timber footprint as the cells shrink below pixel size. */
export const configureWindowGrid = (
  material: MeshStandardMaterial,
  distant: { value: boolean },
) => {
  const before = material.onBeforeCompile,
    key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => `${key}/window-grid-v1`;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.distantWindows = distant;
    shader.vertexShader = `uniform bool distantWindows;
      attribute vec4 windowGrid;
      varying vec4 vWindowGrid;
      ${shader.vertexShader}`.replace(
      "#include <project_vertex>",
      `#include <project_vertex>
      vWindowGrid = windowGrid;
      if (distantWindows) {
        // Project the depth of the rails onto the glass at oblique angles.
        vec3 ray = transpose(normalMatrix) * (isOrthographic ? vec3(0.0,0.0,1.0) : -mvPosition.xyz);
        vec2 slope = vec2(abs(normal.z) > 0.5 ? ray.x : ray.z,ray.y) / max(0.0001,abs(dot(normal,ray)));
        // Half the visible depth divided by the width of each rail.
        vec2 shift = clamp(slope * windowGrid.zw * vec2(0.82,0.72),-0.24,0.24);
        vWindowGrid.xy = windowGrid.xy * vec2(4.0,2.0) + shift;
        vWindowGrid.zw += 2.0 * abs(shift);
      }`,
    );
    shader.fragmentShader = `uniform bool distantWindows;
      varying vec4 vWindowGrid;
      ${shader.fragmentShader}`.replace(
      "#include <lights_physical_fragment>",
      `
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
