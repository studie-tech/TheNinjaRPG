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
  presentation.animate(200, true, 320, 400, 48, [{ top: 50, bottom: 150 }], 64);
  expect(ribbon.style.top).toBe("256px");
  presentation.animate(225, true, 320, 400, 48, [], 64);
  expect(ribbon.style.top).toBe("256px");
  presentation.animate(250, true, 320, 400, 48, [{ top: 250, bottom: 350 }], 64);
  expect(ribbon.style.top).toBe("48px");
  expect(measure).toHaveBeenCalledTimes(1);
  presentation.animate(300, true, 390, 844, 156, [{ top: 165, bottom: 415 }], 289);
  expect(ribbon.style.top).toBe("475px");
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
  presentation.animate(
    200,
    true,
    651,
    434,
    44,
    [
      { top: 80, bottom: 130 },
      { top: 258, bottom: 305 },
    ],
    64,
  );
  expect(parseFloat(ribbon.style.top)).toBeGreaterThanOrEqual(130);
  expect(parseFloat(ribbon.style.top) + 86).toBeLessThanOrEqual(258);
  presentation.show(
    [{ kind: "knockout", name: "Ninja", detail: "K.O.", side: "left" }],
    300,
  );
  presentation.animate(
    450,
    true,
    651,
    434,
    44,
    [
      { top: 160, bottom: 225 },
      { top: 258, bottom: 305 },
    ],
    64,
  );
  expect(ribbon.textContent).toContain("K.O. · Ninja");
  expect(parseFloat(ribbon.style.top) + 86).toBeLessThanOrEqual(160);
  presentation.dispose();
});

it("fits a live knockout below the feet while damage is floating above the fighters", () => {
  const overlay = document.createElement("div");
  const presentation = createWorldCombatPresentation(overlay);
  const ribbon = overlay.querySelector<HTMLElement>("[data-combat-announcement]")!;
  Object.defineProperty(ribbon, "offsetHeight", { value: 84 });
  presentation.show(
    [{ kind: "knockout", name: "Fighter", detail: "K.O.", side: "left" }],
    0,
  );
  presentation.animate(40, false, 960, 415, 0, [
    { top: 26, bottom: 112 },
    { top: 91, bottom: 295 },
  ]);
  expect(parseFloat(ribbon.style.top)).toBeGreaterThanOrEqual(295);
  expect(parseFloat(ribbon.style.top) + 84).toBeLessThan(415);
  presentation.dispose();
});

it("collapses a full knockout that reaches the lesson dock or the top controls", () => {
  const overlay = document.createElement("div");
  const presentation = createWorldCombatPresentation(overlay);
  const ribbon = overlay.querySelector<HTMLElement>("[data-combat-announcement]")!;
  Object.defineProperty(ribbon, "offsetHeight", { value: 59 });
  presentation.show(
    [{ kind: "knockout", name: "Fighter", detail: "K.O.", side: "left" }],
    0,
  );
  presentation.animate(200, true, 390, 844, 156, [], 137);
  expect(ribbon.firstElementChild?.textContent).toBe("Fighter");
  presentation.animate(250, true, 390, 844, 156, [], 289);
  expect(ribbon.firstElementChild?.textContent).toBe("K.O. · Fighter");
  expect(parseFloat(ribbon.style.top) + 59).toBeLessThanOrEqual(844 - 289);
  presentation.animate(300, true, 390, 550, 210, [], 90);
  expect(ribbon.firstElementChild?.textContent).toBe("K.O. · Fighter");
  expect(parseFloat(ribbon.style.top)).toBeGreaterThanOrEqual(210);
  presentation.dispose();
});

it("keeps a short field readable and restores the full announcement on resize", () => {
  const overlay = document.createElement("div");
  const presentation = createWorldCombatPresentation(overlay);
  const ribbon = overlay.querySelector<HTMLElement>("[data-combat-announcement]")!;
  presentation.show(
    [{ kind: "strike", name: "Fighter", detail: "Punch", side: "left" }],
    0,
  );
  presentation.animate(10, false, 354, 150);
  expect(ribbon.firstElementChild?.textContent).toBe("Punch · Fighter");
  expect(ribbon.children[1]).toHaveProperty("style.display", "none");
  presentation.animate(20, false, 354, 390);
  expect(ribbon.firstElementChild?.textContent).toBe("Fighter");
  expect(ribbon.children[1]).toHaveProperty("style.display", "-webkit-box");
  presentation.dispose();
});
