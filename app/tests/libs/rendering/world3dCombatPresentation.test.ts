import { expect, it, vi } from "bun:test";
import { STRIKE_ANNOUNCEMENT_LEAD_MS } from "@/libs/rendering/combatPresentation";
import { createWorldCombatPresentation } from "@/libs/rendering/world3d/combatPresentation";

it("keeps public action text readable on a phone, below audio controls and inert to pointer input", () => {
  const overlay = document.createElement("div"),
    presentation = createWorldCombatPresentation(overlay);
  presentation.show(
    [
      {
        kind: "strike",
        name: "<img src=x>",
        detail: "Wind strike",
        context: "Round 3 · 30 AP",
        side: "left",
      },
    ],
    100,
  );
  presentation.animate(250, true, 320, 400, 48);
  const ribbon = overlay.querySelector<HTMLElement>("[data-combat-announcement]")!;
  expect(ribbon.style.display).toBe("block");
  expect(ribbon.style.top).toBe("48px");
  expect(parseFloat(ribbon.style.width)).toBeLessThan(320);
  expect(ribbon.style.pointerEvents).toBe("none");
  expect(ribbon.textContent).toBe("<img src=x>Wind strikeRound 3 · 30 AP");
  expect(ribbon.querySelector("img")).toBeNull();
  presentation.animate(100 + STRIKE_ANNOUNCEMENT_LEAD_MS, false, 320, 400, 48);
  expect(ribbon.style.display).toBe("block");
  expect(Number(ribbon.style.opacity)).toBeGreaterThan(0.5);
  presentation.animate(100 + STRIKE_ANNOUNCEMENT_LEAD_MS + 150, true, 320, 400, 48);
  expect(ribbon.style.display).toBe("none");
  expect(presentation.isPlaying()).toBe(false);
  presentation.dispose();
  expect(overlay.childElementCount).toBe(0);
});

it("keeps a phone ribbon clear of fighters and measures text only when its layout changes", () => {
  const overlay = document.createElement("div"),
    presentation = createWorldCombatPresentation(overlay),
    ribbon = overlay.querySelector<HTMLElement>("[data-combat-announcement]")!,
    measure = vi.fn(() => 80);
  Object.defineProperty(ribbon, "offsetHeight", { get: measure });
  presentation.show(
    [{ kind: "strike", name: "Ninja", detail: "Slash", side: "left" }],
    0,
  );
  presentation.animate(200, true, 320, 400, 48, [{ top: 50, bottom: 150 }]);
  expect(ribbon.style.top).toBe("256px");
  presentation.animate(225, true, 320, 400, 48);
  expect(ribbon.style.top).toBe("256px");
  presentation.animate(250, true, 320, 400, 48, [{ top: 250, bottom: 350 }]);
  expect(ribbon.style.top).toBe("48px");
  expect(measure).toHaveBeenCalledTimes(1);
  presentation.animate(300, true, 390, 400, 48);
  expect(measure).toHaveBeenCalledTimes(2);
  presentation.dispose();
});

it("combines simultaneous knockouts, holds their cue ahead of strikes and clears on a seek", () => {
  const overlay = document.createElement("div"),
    presentation = createWorldCombatPresentation(overlay);
  presentation.show(
    [
      { kind: "knockout", name: "A", detail: "K.O.", side: "left" },
      { kind: "knockout", name: "B", detail: "K.O.", side: "right" },
    ],
    0,
  );
  presentation.show(
    [{ kind: "strike", name: "C", detail: "Slash", side: "right" }],
    100,
  );
  presentation.animate(100, false, 650, 400);
  expect(presentation.isFinishing()).toBe(true);
  expect(overlay.textContent).toContain("A & B2 fighters defeated");
  expect(overlay.textContent).not.toContain("Slash");
  presentation.animate(1400, false, 650, 400);
  expect(presentation.isFinishing()).toBe(false);
  presentation.show(
    [{ kind: "strike", name: "C", detail: "Slash", side: "right" }],
    1500,
  );
  presentation.clear();
  expect(presentation.isPlaying()).toBe(false);
  presentation.animate(100, false, 650, 400);
  expect(
    overlay.querySelector<HTMLElement>("[data-combat-announcement]")?.style.display,
  ).toBe("none");
  presentation.dispose();
});

it("uses the clear space between fighters when both edge positions cover them", () => {
  const overlay = document.createElement("div");
  const presentation = createWorldCombatPresentation(overlay);
  const ribbon = overlay.querySelector<HTMLElement>("[data-combat-announcement]")!;
  Object.defineProperty(ribbon, "offsetHeight", { value: 86 });
  presentation.show(
    [{ kind: "strike", name: "Ninja", detail: "Fireball", side: "left" }],
    0,
  );
  presentation.animate(200, true, 651, 434, 44, [
    { top: 80, bottom: 130 },
    { top: 258, bottom: 305 },
  ]);
  expect(parseFloat(ribbon.style.top)).toBeGreaterThanOrEqual(130);
  expect(parseFloat(ribbon.style.top) + 86).toBeLessThanOrEqual(258);
  presentation.show(
    [{ kind: "knockout", name: "Ninja", detail: "K.O.", side: "left" }],
    300,
  );
  presentation.animate(450, true, 651, 434, 44, [
    { top: 160, bottom: 225 },
    { top: 258, bottom: 305 },
  ]);
  expect(ribbon.textContent).toContain("K.O. · Ninja");
  expect(parseFloat(ribbon.style.top) + 86).toBeLessThanOrEqual(160);
  presentation.dispose();
});
