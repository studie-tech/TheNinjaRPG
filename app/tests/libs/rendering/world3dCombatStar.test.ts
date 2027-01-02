import { expect, it } from "bun:test";
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Vector3 } from "three";
import {
  createCombatStar,
  equippedProjectile,
  kunaiBalance,
} from "@/libs/rendering/world3d/combatStar";

for (const weapon of ["Shuriken", "Kunai"] as const) {
  it.each(["male", "female"] as const)(
    `releases the %s ${weapon} from the actual grip and lands on the scene clock`,
    (body) => {
      const container = new Group(),
        actor = new Group(),
        hand = new Group();
      container.position.set(-2, 0, 9);
      container.rotation.y = 0.5;
      actor.scale.setScalar(1.5);
      actor.position.set(1, 0, 2);
      actor.rotation.y = 0.8;
      hand.name = "RightHand";
      const star = new Mesh(new BoxGeometry(0.1, 0.1, 0.01), new MeshBasicMaterial());
      star.name = weapon;
      star.visible = false;
      star.position.set(0.03, -0.08, 0.015);
      hand.position.set(-0.6, 1.3, 0.55);
      container.add(actor);
      actor.add(hand);
      const end = new Vector3(5, 1.5, 6);
      expect(createCombatStar(actor, end, container, 0, 430, body)).toBeUndefined();
      expect(equippedProjectile(actor)).toBeUndefined();
      actor.add(star);
      expect(equippedProjectile(actor)).toBe(star);
      expect(equippedProjectile(hand)).toBeUndefined();
      expect(createCombatStar(actor, end, container, 0, 430, body)).toBeUndefined();
      hand.add(star);
      expect(equippedProjectile(hand)).toBe(star);
      const flight = createCombatStar(actor, end, container, 775, 430, body)!;
      const shot = container.children[1] as Mesh;
      expect(shot.geometry).toBe(star.geometry);
      expect(shot.material).toBe(star.material);
      expect(shot.visible).toBe(true);
      expect(star.visible).toBe(false);
      expect(
        shot.position.distanceTo(
          container.worldToLocal(star.getWorldPosition(new Vector3())),
        ),
      ).toBeLessThan(1e-6);
      flight.update(900);
      const point = shot.position.clone();
      hand.position.set(0, 0, 0);
      flight.update(1150);
      expect(flight.update(900)).toBe(true);
      expect(shot.position.distanceTo(point)).toBeLessThan(1e-6);
      expect(flight.update(1205)).toBe(false);
      const pivot = weapon === "Kunai" ? kunaiBalance[body] * actor.scale.y : 0;
      const center = new Vector3(pivot, 0, 0)
        .applyQuaternion(shot.quaternion)
        .add(shot.position);
      expect(center.distanceTo(end)).toBeLessThan(1e-6);
      expect(shot.visible).toBe(false);
      flight.dispose();
      expect(shot.parent).toBeNull();
      expect(star.parent).toBe(hand);
      star.geometry.dispose();
      star.material.dispose();
    },
  );
}
