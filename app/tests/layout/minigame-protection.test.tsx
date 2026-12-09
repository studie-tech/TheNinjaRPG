import { afterEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { MinigameSession } from "@/hooks/useMinigameSession";
import { MinigameProtection } from "@/layout/MinigameProtection";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

const session = (values: Partial<MinigameSession>) =>
  ({
    isAvailable: true,
    state: "hidden",
    reason: undefined,
    isReconnecting: false,
    isEntering: false,
    isLeaving: false,
    canResume: true,
    canLeave: true,
    track: vi.fn(),
    resume: vi.fn(async () => undefined),
    leave: vi.fn(async () => undefined),
    end: vi.fn(async () => undefined),
    beginTurn: vi.fn(),
    finishTurn: vi.fn(),
    ...values,
  }) as MinigameSession;

it("shows nothing while hidden", () => {
  render(<MinigameProtection minigame={session({ state: "hidden" })} />);
  expect(screen.queryByTestId("minigame-protection")).toBeNull();
});

it("offers Leave while protected, disabled while an enter is pending", () => {
  const minigame = session({ state: "protected" });
  const { rerender } = render(<MinigameProtection minigame={minigame} />);
  expect(screen.getByRole("status").textContent).toBe("Protected from attacks");
  fireEvent.click(screen.getByRole("button", { name: "Leave" }));
  expect(minigame.leave).toHaveBeenCalledTimes(1);
  rerender(<MinigameProtection minigame={{ ...minigame, canLeave: false }} />);
  expect(
    (screen.getByRole("button", { name: "Leave" }) as HTMLButtonElement).disabled,
  ).toBe(true);
});

it("names the reason and offers Resume when not protected", () => {
  const minigame = session({ state: "unprotected", reason: "noWarCamp" });
  render(<MinigameProtection minigame={minigame} />);
  expect(screen.getByRole("status").textContent).toBe(
    "Not protected here: a war camp is active in this sector",
  );
  fireEvent.click(screen.getByRole("button", { name: "Resume protection" }));
  expect(minigame.resume).toHaveBeenCalledTimes(1);
});

it("shows reconnecting and disables Resume unless the player can resume", () => {
  render(
    <MinigameProtection
      minigame={session({ state: "paused", isReconnecting: true, canResume: false })}
    />,
  );
  expect(screen.getByRole("status").textContent).toBe(
    "Protection paused: reconnecting",
  );
  expect(
    (screen.getByRole("button", { name: "Resume protection" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
});
