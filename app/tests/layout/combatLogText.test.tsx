import { afterEach, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { CombatLogDescription, CombatLogEffect } from "@/layout/combatLogText";

afterEach(cleanup);

it("marks action names while retaining parsed description formatting", () => {
  const view = render(
    <p>
      <CombatLogDescription description="Shadow Strike: Ninja strikes <b>Opponent</b>." />
    </p>,
  );
  expect(view.container.textContent).toBe("Shadow Strike: Ninja strikes Opponent.");
  expect(view.container.querySelector("[data-combat-keyword]")?.textContent).toBe(
    "Shadow Strike",
  );
  expect(view.container.querySelector("b")?.textContent).toBe("Opponent");
});

it("retains effects as text and marks whole effect terms and stats", () => {
  const text =
    "Ninjutsu damage: stunned, poison. Not poisonous. <script>alert(1)</script>";
  const view = render(<CombatLogEffect text={text} />);
  expect(view.container.textContent).toBe(text);
  expect(view.container.querySelector("script")).toBeNull();
  expect(
    [...view.container.querySelectorAll("[data-combat-keyword]")].map(
      (node) => node.textContent,
    ),
  ).toEqual(["Ninjutsu", "damage", "stunned", "poison"]);
});

it("leaves descriptions without an action prefix intact", () => {
  const view = render(
    <p>
      <CombatLogDescription description="It is now Ninja's turn." />
    </p>,
  );
  expect(view.container.textContent).toBe("It is now Ninja's turn.");
  expect(view.container.querySelector("[data-combat-keyword]")).toBeNull();
});

it("decodes entities in action names as in the description body", () => {
  const view = render(
    <p>
      <CombatLogDescription description="Fire &amp; Ice: A jutsu." />
    </p>,
  );
  expect(view.container.textContent).toBe("Fire & Ice: A jutsu.");
});

it("displays joined tag names as words in saved effect lines", () => {
  const view = render(
    <CombatLogEffect text="Ninja marked the ground with increasedamagetaken for the next 2 rounds" />,
  );
  expect(view.container.textContent).toBe(
    "Ninja marked the ground with increase damage taken for the next 2 rounds",
  );
  expect(view.container.querySelector("[data-combat-keyword]")?.textContent).toBe(
    "damage",
  );
});
