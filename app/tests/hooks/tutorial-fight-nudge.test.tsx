import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { act, cleanup, renderHook } from "@testing-library/react";
import {
  getFightPointer,
  getFightPress,
  useTutorialFightNudge,
} from "@/hooks/tutorialFightNudge";
import type { TutorialCombatOption } from "@/libs/tutorial";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";

beforeEach(() => {
  installBrowserGlobals({ animationFrame: true });
  document.body.innerHTML = `
    <div id="tutorial-combat-action-timer">
      <span id="ap-bar">30% AP</span>
      <button id="ap-settings" type="button">Settings</button>
    </div>
    <div id="tutorial-combat-field"><canvas id="canvas"></canvas><button id="field-focus" type="button">Focus</button></div>
    <div id="tutorial-combat-action-basicAttack">
      <button id="basic" type="button" aria-pressed="false"><kbd>A</kbd>Basic Attack</button>
      <button id="basic-help" type="button">?</button>
    </div>
    <div id="tutorial-combat-action-meditate">
      <button id="meditate" type="button" aria-pressed="false" aria-disabled="true">
        <span id="meditate-label">Meditate</span>
      </button>
    </div>
    <div id="tutorial-combat-action-move">
      <button id="move" type="button" aria-pressed="true"><kbd>M</kbd>Move</button>
    </div>
  `;
});

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  restoreBrowserGlobals();
});

const byId = (id: string) => document.getElementById(id) as HTMLElement;

describe("getFightPress", () => {
  it("reads a press on an action tile, wherever in its button it lands", () => {
    expect(getFightPress(byId("meditate-label"))).toEqual({
      kind: "action",
      actionId: "meditate",
    });
    expect(getFightPress(byId("basic"))).toEqual({
      kind: "action",
      actionId: "basicAttack",
    });
  });

  it("ignores the selected action and the buttons inside a tile", () => {
    expect(getFightPress(byId("move"))).toBeUndefined();
    expect(getFightPress(byId("basic-help"))).toBeUndefined();
  });

  it("reads the action-point bar but not its buttons", () => {
    expect(getFightPress(byId("ap-bar"))).toEqual({ kind: "actionPoints" });
    expect(getFightPress(byId("ap-settings"))).toBeUndefined();
  });

  it("reads the field but not its buttons or the rest of the page", () => {
    expect(getFightPress(byId("canvas"))).toEqual({ kind: "field" });
    expect(getFightPress(byId("field-focus"))).toBeUndefined();
    expect(getFightPress(document.body)).toBeUndefined();
  });
});

describe("getFightPointer", () => {
  it("reads the highlighted action or tile from a lesson's elements", () => {
    expect(getFightPointer(["tutorial-combat-action-basicAttack"])).toEqual({
      kind: "action",
      actionId: "basicAttack",
    });
    expect(getFightPointer(["tutorial-combat-tile", "tutorial-combat-field"])).toEqual({
      kind: "tile",
    });
    expect(getFightPointer(["tutorial-combat-action-timer"])).toBeUndefined();
    expect(getFightPointer([])).toBeUndefined();
    expect(getFightPointer(undefined)).toBeUndefined();
  });
});

describe("useTutorialFightNudge", () => {
  const options: TutorialCombatOption[] = [
    {
      id: "basicAttack",
      name: "Basic Attack",
      type: "basic",
      range: 1,
      isUsable: true,
    },
    { id: "meditate", name: "Meditate", type: "basic", range: 0, isUsable: false },
    { id: "move", name: "Move", type: "basic", range: 1, isUsable: true },
  ];
  const guide = { version: 3, isPlayersTurn: true, distanceToEnemy: 1, options };
  const selectBasicAttack = {
    id: "combat-fight",
    title: "In reach: attack!",
    action: "Select Basic Attack.",
    elementIds: ["tutorial-combat-action-basicAttack"],
  };
  const mount = () =>
    renderHook<
      ReturnType<typeof useTutorialFightNudge>,
      Parameters<typeof useTutorialFightNudge>[0]
    >(useTutorialFightNudge, { initialProps: { guide, step: selectBasicAttack } });
  const click = (id: string) => act(() => byId(id).click());
  const nextFrame = () =>
    act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  const press = (key: string) =>
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    });

  it("answers a dimmed action at once and again on the next press", () => {
    const { result } = mount();
    expect(result.current).toBeUndefined();
    click("meditate-label");
    expect(result.current).toEqual({
      key: 1,
      text: "Meditate needs more Action Points than you have left.",
    });
    click("canvas");
    expect(result.current).toEqual({ key: 2, text: "Not the field yet." });
  });

  it("stays quiet for the highlighted action", () => {
    const { result } = mount();
    click("basic");
    expect(result.current).toBeUndefined();
  });

  it("answers an action's battle hotkey like a tap on it", () => {
    const { result } = mount();
    press("A");
    expect(result.current).toBeUndefined();
    act(() => {
      byId("move").setAttribute("aria-pressed", "false");
    });
    press("m");
    expect(result.current).toEqual({ key: 1, text: "Not Move yet." });
  });

  it("ignores a hotkey typed into a field or held down", () => {
    const { result } = mount();
    act(() => {
      byId("move").setAttribute("aria-pressed", "false");
    });
    const input = document.createElement("input");
    document.body.append(input);
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "m", bubbles: true }));
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "m", repeat: true }));
    });
    expect(result.current).toBeUndefined();
  });

  it("clears the answer once the lesson or battle moves on", async () => {
    const { result, rerender } = mount();
    click("meditate-label");
    await nextFrame();
    expect(result.current?.text).toBe(
      "Meditate needs more Action Points than you have left.",
    );
    rerender({ guide: { ...guide, version: 4 }, step: selectBasicAttack });
    expect(result.current).toBeUndefined();
  });

  it("keeps the answer beside the lesson its own press leads to", async () => {
    const { result, rerender } = mount();
    click("canvas");
    rerender({
      guide,
      step: {
        ...selectBasicAttack,
        title: "Pick your target",
        action: "Tap your opponent.",
      },
    });
    await nextFrame();
    expect(result.current).toEqual({ key: 1, text: "Not the field yet." });
    rerender({ guide: { ...guide, version: 4 }, step: selectBasicAttack });
    expect(result.current).toBeUndefined();
  });

  it("answers a strike tapped out of reach before the guided turn", () => {
    const { result } = renderHook(() =>
      useTutorialFightNudge({
        guide: {
          ...guide,
          distanceToEnemy: 2,
          selectedActionId: "basicAttack",
          isIntro: true,
        },
        step: {
          id: "combat-turns",
          title: "Action Points",
          elementIds: ["tutorial-combat-action-timer"],
        },
      }),
    );
    click("ap-bar");
    click("meditate-label");
    expect(result.current).toBeUndefined();
    click("canvas");
    expect(result.current).toEqual({
      key: 1,
      text: "Basic Attack reaches 1 tile, but your opponent is 2 tiles away. Move closer first.",
    });
  });

  it("does nothing outside a guided fight", () => {
    const { result } = renderHook(() =>
      useTutorialFightNudge({ guide: undefined, step: selectBasicAttack }),
    );
    click("meditate-label");
    expect(result.current).toBeUndefined();
  });

  it("discards an answer whose frame is cancelled when the guided fight ends", () => {
    const { result, rerender } = mount();
    click("canvas");
    expect(result.current).toEqual({ key: 1, text: "Not the field yet." });
    rerender({ guide: undefined, step: selectBasicAttack });
    expect(result.current).toBeUndefined();
    rerender({ guide: { ...guide, version: 4 }, step: selectBasicAttack });
    expect(result.current).toBeUndefined();
    click("canvas");
    expect(result.current?.text).toBe("Not the field yet.");
    click("canvas");
    expect(result.current?.key).toBe(2);
  });
});
