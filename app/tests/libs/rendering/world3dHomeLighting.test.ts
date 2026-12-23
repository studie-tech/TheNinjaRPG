import { expect, it } from "bun:test";
import { BoxGeometry, Mesh, MeshStandardMaterial } from "three";
import { prepareHomeLighting } from "@/libs/rendering/world3d/homeLighting";
import { compile } from "../../setup/standardShader";

it("keeps window paper and floor light tied to the same room through live setting changes", () => {
  const wall = new Mesh(new BoxGeometry(4.24, 1.7, 5.74), new MeshStandardMaterial());
  wall.position.set(1, 0.96, 2);
  const floor = new Mesh(new BoxGeometry(5, 0.11, 6), new MeshStandardMaterial());
  const yard = new MeshStandardMaterial(),
    timber = new MeshStandardMaterial({ vertexColors: true });
  const update = prepareHomeLighting(
    [
      { kind: "wall", room: "main", materials: [wall.material], mesh: wall },
      { kind: "floor", room: "main", materials: [floor.material], mesh: floor },
      { kind: "ground", materials: [yard], mesh: floor },
    ],
    [timber],
  );
  const panes = compile(timber),
    wallShader = compile(wall.material),
    boards = compile(floor.material);
  expect(boards.uniforms.roomLight).toBe(panes.uniforms.roomLight);
  expect(boards.uniforms.roomOrigin?.value).toEqual(
    wallShader.uniforms.roomOrigin?.value,
  );
  expect(boards.uniforms.roomSize?.value).toEqual(wallShader.uniforms.roomSize?.value);
  expect(boards.fragmentShader).toContain("reveal");
  expect(panes.fragmentShader).toContain("paper");
  expect(compile(yard).uniforms.roomLight).toBeUndefined();
  expect(update(0, 1, { materials: "detailed", contacts: "off" }).toArray()).toEqual([
    0, 1, 1, 0,
  ]);
  expect(update(1, 0, { materials: "simple", contacts: "on" }).toArray()).toEqual([
    1, 0, 0, 1,
  ]);
  expect(update(0, 0, { materials: "simple", contacts: "off" }).toArray()).toEqual([
    0, 0, 0, 0,
  ]);
  for (const entry of [floor, wall]) {
    entry.material.dispose();
    entry.geometry.dispose();
  }
  yard.dispose();
  timber.dispose();
});
