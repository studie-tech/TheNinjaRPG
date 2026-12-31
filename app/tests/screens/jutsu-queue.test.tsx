import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { deferred } from "../setup/deferred";
import {
  answers,
  callsOf,
  closeMyJutsu,
  list,
  listed,
  openMyJutsu,
  owned,
  press,
  pressEscape,
  server,
  show,
} from "../setup/myJutsu";
import { waitOutSecondPress } from "../setup/secondPress";

beforeEach(() => {
  openMyJutsu();
  Object.assign(answers, {
    "jutsu.stopTraining": stopTraining,
    "jutsu.cancelQueuedTraining": ({ queueId }: { queueId: string }) => {
      server.waiting = server.waiting.filter(({ id }) => id !== queueId);
      return { success: true, message: "Removed", userDelta: { money: 1000 } };
    },
  });
});
afterEach(async () => {
  vi.useRealTimers();
  await closeMyJutsu();
});

describe("the training queue", () => {
  it("tells its places, each waiting level and how it works", async () => {
    server.capacity = 6;
    run("quake");
    server.waiting = [wait("gale", 6), wait("mend", 6)];
    await showTrain();
    expect(within(queue()).getByRole("heading").textContent).toBe(
      "Training queue3 of 6",
    );
    expect(within(queue()).getAllByText("Lv 6")).toHaveLength(2);
    expect(within(queue()).getAllByText("free")).toHaveLength(3);
    expect(within(queue()).getByText(/^Level 13 at (\w+ )?\d\d:\d\d$/)).toBeTruthy();

    const help = within(
      within(queue()).getByRole("heading"),
    ).getByRole<HTMLButtonElement>("button", { name: "About the training queue" });
    act(() => help.focus());
    const tip = await screen.findByRole("tooltip");
    expect(tip.textContent).toContain("get the ryo back if you remove it");
    // A press on it leaves the explanation there.
    fireEvent.pointerDown(help);
    fireEvent.click(help);
    expect(screen.getByRole("tooltip")).toBeTruthy();
  });

  it("asks before it gives up the running level and tells a refusal there", async () => {
    run("quake");
    server.waiting = [wait("gale", 6)];
    await showTrain();
    askToStop();
    expect(dialog().textContent).toContain("the ryo paid for it is not refunded");
    pressEscape();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(stopCross());

    askToStop();
    answers["jutsu.stopTraining"] = () => ({ success: false, message: "Not now" });
    await waitOutSecondPress();
    press("Stop training", dialog());
    await waitFor(() =>
      expect(within(dialog()).getByRole("alert").textContent).toBe("Not now"),
    );
    answers["jutsu.stopTraining"] = stopTraining;
    await waitOutSecondPress();
    press("Stop training", dialog());
    await waitFor(() => within(queue()).getByText("Nothing in training"));
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(queue()));
    expect(callsOf("jutsu.stopTraining")).toHaveLength(2);
  });

  it("does not turn the question on the level that starts meanwhile", async () => {
    vi.useFakeTimers();
    run("quake", 60_000);
    const end = Date.now() + 60_000;
    server.waiting = [wait("gale", 6)];
    answers["jutsu.getTrainingQueue"] = () => {
      if (Date.now() >= end && server.waiting.length > 0) {
        server.waiting = [];
        run("gale");
      }
      return { capacity: server.capacity, waiting: server.waiting };
    };
    await show({ isLoaded: false });
    await pass(100);
    press("Train");
    askToStop();
    expect(dialog().textContent).toContain("Quake to level 13");
    await pass(65_000);
    expect(
      screen.getByRole("button", { name: /^Gale, in training to level 6/ }),
    ).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(callsOf("jutsu.stopTraining")).toEqual([]);
  });

  it("holds the crosses while a change is on its way", async () => {
    run("quake");
    server.waiting = [wait("gale", 6)];
    const answer = deferred<void>();
    const cancel = answers["jutsu.cancelQueuedTraining"]!;
    answers["jutsu.cancelQueuedTraining"] = (input) =>
      answer.promise.then(() => cancel(input));
    await showTrain();
    press(/^Remove Gale, level 6/, queue());
    await waitFor(() => expect(stopCross().getAttribute("aria-disabled")).toBe("true"));
    fireEvent.click(stopCross());
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => answer.resolve());
    await waitFor(() =>
      expect(within(queue()).queryByRole("button", { name: /^Gale/ })).toBeNull(),
    );
  });

  it("can be stopped where training cannot be started", async () => {
    server.grounds = { access: false, deniedMessage: "Travel there first." };
    run("quake");
    await show();
    press(/^In training: Quake/);
    const unfolded = await screen.findByRole("dialog", { name: "Training queue" });
    fireEvent.click(
      within(unfolded).getByRole("button", { name: /^Stop training Quake/ }),
    );
    const question = await screen.findByRole("dialog", { name: "Stop jutsu training" });
    await waitOutSecondPress();
    press("Stop training", question);
    await waitFor(() => expect(callsOf("jutsu.stopTraining")).toHaveLength(1));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /^In training/ })).toBeNull(),
    );
    expect(screen.queryByRole("dialog", { name: "Stop jutsu training" })).toBeNull();
  });
});

describe("the groups to train", () => {
  it("part what gets stronger from what stays the same, and sign the loadout", async () => {
    const flat = {
      effects: [],
      chakraCostReducePerLvl: 0,
      staminaCostReducePerLvl: 0,
      healthCostReducePerLvl: 0,
    };
    server.rows = [
      owned("fireball", { equipped: true }),
      owned("quake", { ...flat, equipped: true }),
      owned("gale"),
      owned("mend", flat),
    ];
    await showTrain();
    expect(listed()).toEqual([
      ["In your loadout", "quake", "fireball"],
      ["Gets stronger", "gale"],
      ["Stays the same", "mend"],
    ]);
    const signs = (selector: string) =>
      [...list().querySelectorAll<HTMLElement>(`${selector} [data-jutsu-sign]`)].map(
        (sign) => sign.dataset.jutsuSign,
      );
    expect(signs("h2")).toEqual(["up", "same"]);
    expect(
      within(list()).getByRole("heading", { name: /^Stays the same/ }).textContent,
    ).toBe("Stays the same1 · training changes nothing");
  });
});

const showTrain = async () => {
  await show();
  press("Train");
  await waitFor(() => expect(list().textContent).not.toContain("Loading jutsu"));
  await waitFor(() => expect(queue().getAttribute("aria-busy")).toBe("false"));
};
const queue = () =>
  screen.getByRole("region", { name: "Training queue", hidden: true });
const stopCross = () => queue().querySelector<HTMLElement>("[data-jutsu-queue-stop]")!;
const askToStop = () => {
  stopCross().focus();
  fireEvent.click(stopCross());
};
const dialog = () => screen.getByRole("dialog", { name: "Stop jutsu training" });

const run = (jutsuId: string, lengthMs = 3_600_000) => {
  server.rows = server.rows.map((row) =>
    row.jutsuId === jutsuId
      ? {
          ...row,
          level: row.level + 1,
          trainingStartedAt: new Date(),
          finishTraining: new Date(Date.now() + lengthMs),
        }
      : row,
  );
};
let ids = 0;
const wait = (jutsuId: string, level: number) => ({
  id: `wait-${ids++}`,
  jutsuId,
  name: jutsuId,
  image: null,
  reservedRyo: 1000,
  level,
  durationSeconds: 3600,
  startsAt: new Date(Date.now() + 3_600_000),
  finishesAt: new Date(Date.now() + 7_200_000),
});
const stopTraining = () => {
  server.rows = server.rows.map((row) =>
    row.finishTraining ? { ...row, level: row.level - 1, finishTraining: null } : row,
  );
  return { success: true, message: "You stopped training" };
};
/** Lets time pass under fake timers, with the requests and renders that fall into it. */
const pass = async (ms: number) => {
  const settle = async () => {
    for (let turn = 0; turn < 10; turn++) {
      await act(async () => {
        vi.advanceTimersByTime(0);
        for (let step = 0; step < 20; step++) await Promise.resolve();
      });
    }
  };
  await settle();
  act(() => void vi.advanceTimersByTime(ms));
  await settle();
};
