import { expect, it } from "bun:test";
import { Mesh, OrthographicCamera, Vector3 } from "three";
import { ID_TWIN_KUNAI } from "@/drizzle/constants";
import { resolveCombatArt } from "@/libs/rendering/world3d/combatArt";
import { createCombatArts } from "@/libs/rendering/world3d/combatArts";

it("shares silhouettes across palette and scale variants and leaves custom artwork alone", () => {
  const small = resolveCombatArt("slash_small_white", 1);
  const large = resolveCombatArt("slash_large_red", 2);
  expect(small?.family).toBe("blade");
  expect(large?.family).toBe(small?.family);
  expect(large?.color).not.toBe(small?.color);
  expect(large?.scale ?? 0).toBeGreaterThan(small?.scale ?? 0);
  expect(resolveCombatArt("Fire chakra projectile", 1, true)?.color).toBe(
    resolveCombatArt("Fire")?.color,
  );
  expect(resolveCombatArt("Formed black flame", 1, true)?.flight).toBe("fire");
  expect(resolveCombatArt("Orange flame crescent", 1, true)?.flight).toBe("arc");
  expect(resolveCombatArt("Blank Animation")).toBeUndefined();
  expect(resolveCombatArt("Custom artwork")).toBeUndefined();
});

it("batches a whole field of boss telegraphs and clears it on the next empty frame", () => {
  const fx = createCombatArts();
  const camera = new OrthographicCamera();
  const source = new Vector3();
  const art = resolveCombatArt("MoE III: The Names Flood In Ember - strip 14", 2);
  if (!art) throw Error("Missing field art");
  expect(art.family).toBe("field");
  fx.begin();
  for (let i = 0; i < 118; i++)
    fx.draw(
      camera,
      art,
      0.1,
      source,
      new Vector3(i % 12, 0, Math.floor(i / 12)),
      "impact",
    );
  fx.flush();
  const meshes = fx.container.children.filter((n) => n instanceof Mesh && n.visible);
  expect(meshes).toHaveLength(1);
  fx.begin();
  fx.flush();
  expect(meshes[0]?.visible).toBe(false);
  fx.dispose();
});

// Measure the solid weapon separately from the tapered streak and soft glow.
function flightBody(name: string, scale: number, actionId?: string) {
  const art = resolveCombatArt(name, scale, true, actionId);
  if (!art) throw Error("Missing flight");
  const fx = createCombatArts();
  try {
    fx.begin();
    fx.draw(
      new OrthographicCamera(),
      art,
      0.5,
      new Vector3(),
      new Vector3(6, 0, 0),
      "flight",
    );
    fx.flush();
    const mesh = fx.container.children.find((n) => n instanceof Mesh && n.visible);
    if (!(mesh instanceof Mesh)) throw Error("Missing projectile");
    const g = mesh.geometry,
      shape = g.getAttribute("shape"),
      position = g.getAttribute("position");
    const points: Vector3[] = [];
    for (let i = 0; i < g.drawRange.count; i++) {
      const j = g.index!.getX(i);
      if (shape.getZ(j) === 0)
        points.push(new Vector3().fromBufferAttribute(position, j));
    }
    return points;
  } finally {
    fx.dispose();
  }
}

it("splits only Twin Kunai into two distinct knives at mid-flight", () => {
  const single = flightBody("Steel kunai", 2.5);
  const pair = flightBody("Steel kunai", 2.5, ID_TWIN_KUNAI);
  expect(single.length).toBeGreaterThan(0);
  expect(pair.filter((p) => p.z < -0.03)).toHaveLength(single.length);
  expect(pair.filter((p) => p.z > 0.03)).toHaveLength(single.length);
});

it.each([
  ["Steel kunai", 0.44],
  ["Steel senbon", 0.34],
  ["Four-point steel shuriken", 0.33],
  ["Paper explosive tag", 0.25],
  ["Iron boarding hook", 0.36],
  ["Iron cannon shot", 0.36],
  ["Crystalline ice shard", 0.52],
  ["arrow2", 0.81],
  ["Stone projectile", 0.63],
] as const)(
  "keeps %s in proportion at the largest projectile setting",
  (name, limit) => {
    const xs = flightBody(name, 3).map((p) => p.x);
    const width = Math.max(...xs) - Math.min(...xs);
    expect(width).toBeGreaterThan(limit * 0.57);
    expect(width).toBeLessThan(limit);
  },
);
