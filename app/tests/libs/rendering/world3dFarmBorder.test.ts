import { expect, it } from "bun:test";
import { Matrix4, MeshStandardMaterial, Raycaster, Vector3 } from "three";
import { FARM_MAX_PLOTS, FARM_PLOT_COLUMNS } from "@/drizzle/constants";
import {
  FARM_PLOT_SPACING,
  FARM_SOIL_HEIGHT,
  farmPlotAt,
} from "@/libs/rendering/scenes/farmLayout";
import { createFarmBorder } from "@/libs/rendering/world3d/farmBorder";

it("keeps fence flowers grounded and off every selectable plot as rows expand", () => {
  const ground = new MeshStandardMaterial(),
    border = createFarmBorder(ground);
  const { mesh } = border;
  const positions = mesh.geometry.getAttribute("position"),
    matrix = new Matrix4(),
    point = new Vector3();
  expect(((mesh.geometry.index?.count ?? 0) * mesh.count) / 3).toBeLessThan(1400);
  const seen = new Set<number | null>();
  for (let rows = 1; rows <= Math.ceil(FARM_MAX_PLOTS / FARM_PLOT_COLUMNS); rows++) {
    const half = (rows * FARM_PLOT_SPACING) / 2,
      total = rows * FARM_PLOT_COLUMNS;
    border.arrange(total, half);
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix);
      point.setFromMatrixPosition(matrix);
      expect(point.y).toBeCloseTo(-FARM_SOIL_HEIGHT, 5);
      for (let j = 0; j < positions.count; j++) {
        point.fromBufferAttribute(positions, j).applyMatrix4(matrix);
        seen.add(farmPlotAt(point.x, point.z, total));
      }
    }
  }
  expect([...seen]).toEqual([null]);
  const ray = new Raycaster(new Vector3(point.x, 5, point.z), new Vector3(0, -1, 0));
  expect(ray.intersectObject(mesh)).toHaveLength(0);
  border.dispose();
  ground.dispose();
});
