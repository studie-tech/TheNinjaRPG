import { afterEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import type { SilentBladeHud } from "@/hooks/useSilentBladeRun";
import { SilentBladeOverlay, SmokeButton } from "@/layout/SilentBladeHud";
import { sbNoTraining } from "@/libs/silentBlade/content";

afterEach(cleanup);

it("leaves Space to focused controls and returns it to smoke on pointer play", () => {
  const smoke = vi.fn();
  const view = render(
    <>
      <button type="button">Intel</button>
      <input />
      <canvas />
      <SmokeButton count={2} onSmoke={smoke} />
    </>,
  );
  const intel = view.getByText("Intel");
  intel.focus();
  expect(fireEvent.keyDown(intel, { key: " " })).toBe(true);
  expect(fireEvent.keyDown(view.getByRole("textbox"), { key: " " })).toBe(true);
  const handled = new window.KeyboardEvent("keydown", {
    key: " ",
    bubbles: true,
    cancelable: true,
  });
  handled.preventDefault();
  window.dispatchEvent(handled);
  expect(smoke).not.toHaveBeenCalled();

  // Steering prevents the pointer's default focus change.
  fireEvent.pointerDown(view.container.querySelector("canvas")!);
  expect(fireEvent.keyDown(intel, { key: " " })).toBe(false);
  fireEvent.keyDown(intel, { key: " ", repeat: true });
  expect(smoke).toHaveBeenCalledTimes(1);
});

it("keeps the alarm count when the guards lose sight of the player", () => {
  const overlay = (changes: Partial<SilentBladeHud>) => (
    <SilentBladeOverlay
      hud={{
        config: {
          level: { kind: "contract", region: "horizon", index: 0 },
          training: sbNoTraining(),
        },
        region: "horizon",
        challenge: undefined,
        started: true,
        seconds: 5,
        par: 30,
        deadline: null,
        modifiers: [],
        hearts: 3,
        maxHearts: 3,
        smokes: 1,
        substitutions: 0,
        targetsLeft: 1,
        targets: 1,
        alarms: 0,
        hidden: false,
        hunters: 0,
        suspicion: 0,
        ...changes,
      }}
      paused={false}
      soundOn={false}
      isFullscreen={false}
      announcement={null}
      onPause={() => {}}
    />
  );
  const view = render(overlay({}));
  expect(view.getByText("Unseen")).toBeTruthy();
  view.rerender(overlay({ alarms: 1, hunters: 1 }));
  expect(view.getByText("Spotted")).toBeTruthy();
  expect(view.getByText("1 alarm")).toBeTruthy();
  view.rerender(overlay({ alarms: 2 }));
  expect(view.getByText("2 alarms")).toBeTruthy();
  expect(view.queryByText("Unseen")).toBeNull();
});
