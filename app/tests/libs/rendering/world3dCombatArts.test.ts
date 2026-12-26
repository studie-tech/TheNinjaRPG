import { expect, it } from "bun:test";
import { Mesh, OrthographicCamera, Vector3 } from "three";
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
