import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import { calcJutsuTrainCost } from "@/libs/train";
import { flushRadixFocus } from "../setup/browserGlobals";
import { deferred } from "../setup/deferred";
import {
  alerts,
  answers,
  bar,
  callsOf,
  closeMyJutsu,
  list,
  listed,
  NARROW,
  openMyJutsu,
  openTile,
  owned,
  press,
  pressEscape,
  server,
  setWidth,
  show,
} from "../setup/myJutsu";
import { testApi } from "../setup/trpc";

const queueKey = getQueryKey(testApi.jutsu.getTrainingQueue);
const rowsKey = getQueryKey(testApi.jutsu.getUserJutsus);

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
    expect(tip.textContent).toContain(
      "removing one before it starts gives its ryo back",
    );
    // A press on it leaves the explanation there.
    fireEvent.pointerDown(help);
    fireEvent.click(help);
    expect(screen.getByRole("tooltip")).toBeTruthy();
    act(() => help.blur());
    const picture = within(queue()).getByRole("button", { name: /^gale, level 6/i });
    act(() => picture.focus());
    await waitFor(() =>
      expect(screen.getByRole("tooltip").textContent).toBe(
        "Gale, level 6. Remove it to get 1,000 ryo back.",
      ),
    );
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
    press("Stop training", dialog());
    await waitFor(() =>
      expect(within(dialog()).getByRole("alert").textContent).toBe("Not now"),
    );
    answers["jutsu.stopTraining"] = stopTraining;
    press("Stop training", dialog());
    await waitFor(() => within(queue()).getByText("Nothing in training"));
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(queue()));
    expect(callsOf("jutsu.stopTraining")).toHaveLength(2);
  });

  it("forgets a refusal with its question, which tells it alone", async () => {
    run("quake");
    server.waiting = [wait("gale", 6)];
    await showTrain();
    askToStop();
    answers["jutsu.stopTraining"] = () => ({ success: false, message: "Not now" });
    press("Stop training", dialog());
    await waitFor(() => expect(alerts()).toEqual(["Not now"]));
    expect(dialog().textContent).toContain("Not now");
    pressEscape();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(alerts()).toEqual([]);
    askToStop();
    expect(alerts()).toEqual([]);
    pressEscape();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // What another cross came to is no answer to the question either.
    answers["jutsu.cancelQueuedTraining"] = () => ({ success: false, message: "Late" });
    press(/^Remove Gale/, queue());
    await waitFor(() => expect(alerts()).toEqual(["Gale: Late"]));
    await waitFor(() =>
      expect(stopCross().getAttribute("aria-disabled")).toBe("false"),
    );
    askToStop();
    expect(dialog().textContent).not.toContain("Late");
  });

  it("does not answer the question about the next level with the last one's refusal", async () => {
    run("quake");
    server.waiting = [wait("gale", 6)];
    // It ends in the moment in which the player gives it up.
    answers["jutsu.stopTraining"] = () => {
      server.rows = server.rows.map((row) => ({ ...row, finishTraining: null }));
      server.waiting = [];
      run("gale");
      return { success: false, message: "Not training any jutsu" };
    };
    await showTrain();
    askToStop();
    press("Stop training", dialog());
    await waitFor(() => within(queue()).getByText(/^Level 6 at/));
    expect(!!screen.queryByRole("dialog")).toBe(false);
    askToStop();
    expect(dialog().textContent).toContain("Gale to level 6");
    expect(dialog().querySelector("[role=alert]")).toBeNull();
  });

  it("names a refused level that is neither owned nor in a list", async () => {
    server.waiting = [wait("storm", 1)];
    answers["jutsu.cancelQueuedTraining"] = () => ({ success: false, message: "No" });
    await showTrain();
    press(/^Remove Storm/, queue());
    await waitFor(() => expect(alerts()).toEqual(["Storm: No"]));
  });

  it.each([660, NARROW])(
    "tells right under it what became of a waiting level (%ipx)",
    async (width) => {
      setWidth(width);
      run("quake");
      server.waiting = [wait("gale", 6), wait("mend", 6)];
      const cancel = answers["jutsu.cancelQueuedTraining"]!;
      answers["jutsu.cancelQueuedTraining"] = () => ({
        success: false,
        message: "That queued training already started",
      });
      await showTrain();
      press(/^Remove Gale/, queue());
      const told = await within(queue()).findByRole("alert");
      expect(told.textContent).toBe("Gale: That queued training already started");
      expect(alerts()).toHaveLength(1);
      // Read there, it is over with the list.
      press("Owned");
      expect(alerts()).toEqual([]);
      press("Train");
      expect(alerts()).toEqual([]);
      answers["jutsu.cancelQueuedTraining"] = cancel;
      press(/^Remove Gale/, queue());
      await waitFor(() => within(queue()).getByText("Removed"));
      expect(screen.getAllByText("Removed")).toHaveLength(
        // The status line speaks it.
        2,
      );
    },
  );

  it("tells a late refusal in the details that were opened meanwhile", async () => {
    server.waiting = [wait("gale", 6)];
    const answer = deferred<{ success: boolean; message: string }>();
    answers["jutsu.cancelQueuedTraining"] = () => answer.promise;
    await showTrain();
    press(/^Remove Gale/, queue());
    const mend = await openTile("Mend");
    await act(async () => answer.resolve({ success: false, message: "Too late" }));
    await waitFor(() => expect(alerts()).toEqual(["Gale: Too late"]));
    expect(within(mend).getByText("Gale: Too late")).toBeTruthy();
    press("Close", mend);
    expect(alerts()).toEqual([]);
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

  it.each([
    ["the read that shows it", true],
    ["another read, such as the one of the sidebar", false],
  ])(
    "stays unfolded away from the grounds while %s starts the next level",
    async (_reader, hasStarted) => {
      vi.useFakeTimers();
      server.grounds = { access: false, deniedMessage: "Travel there first." };
      run("quake", 60_000);
      const end = Date.now() + 60_000;
      server.waiting = [wait("gale", 6), wait("mend", 6)];
      answers["jutsu.getTrainingQueue"] = () => {
        const isDue = Date.now() >= end && server.waiting.length > 1;
        if (isDue) {
          server.waiting = server.waiting.slice(1);
          run("gale");
        }
        return {
          capacity: server.capacity,
          waiting: server.waiting,
          hasStarted: isDue && hasStarted,
        };
      };
      await show({ isLoaded: false });
      await pass(100);
      press(/^In training: Quake/);
      await pass(10);
      const readRows = answers["jutsu.getUserJutsus"]!;
      const read = deferred<void>();
      answers["jutsu.getUserJutsus"] = (input) =>
        read.promise.then(() => readRows(input));
      await pass(65_000);
      expect(server.waiting).toHaveLength(1);
      // The level has left the queue and does not show at its jutsu yet.
      expect(waitingNames()).toEqual(["Gale, level 6", "Mend, level 6"]);
      expect(
        !!screen.queryByRole("button", {
          name: /^In training: 2 waiting/,
          hidden: true,
        }),
      ).toBe(true);
      read.resolve();
      await pass(100);
      expect(
        !!within(queue()).queryByRole("button", {
          name: /^Gale, in training to level 6/,
        }),
      ).toBe(true);
      expect(waitingNames()).toEqual(["Mend, level 6"]);
    },
  );

  it.each([
    ["with a further level of the same jutsu behind it", "gale", 6],
    ["of a jutsu that is not learned yet", "storm", 1],
  ])(
    "shows a started level once when the jutsu are read before the queue, %s",
    async (_case, jutsuId, level) => {
      vi.useFakeTimers();
      run("quake");
      server.waiting = [
        wait(jutsuId, level),
        wait(jutsuId, level + 1),
        wait("mend", 6),
      ];
      const queries = await show({ isLoaded: false });
      await pass(100);
      press("Train");
      const name = server.waiting[0]!.name;
      const behind = [`${name}, level ${level + 1}`, "Mend, level 6"];
      expect(waitingNames()).toEqual([`${name}, level ${level}`, ...behind]);

      // Another reader starts the next level, and only the jutsu are read again.
      stopTraining();
      server.waiting = server.waiting.slice(1);
      if (level === 1) server.rows = [...server.rows, owned(jutsuId, { level: 0 })];
      run(jutsuId);
      const read = async (queryKey: typeof queueKey) => {
        await pass(1000);
        await act(
          async () => void queries.invalidateQueries({ queryKey, exact: false }),
        );
        await pass(100);
      };
      const isRunning = () =>
        !!within(queue()).queryByRole("button", {
          name: new RegExp(`^${name}, in training to level ${level},`),
        });
      await read(rowsKey);
      expect(isRunning()).toBe(true);
      expect(waitingNames()).toEqual(behind);

      // The queue is read as well, and a further read of the jutsu would take its time.
      answers["jutsu.getUserJutsus"] = () => deferred<void>().promise;
      await read(queueKey);
      expect(isRunning()).toBe(true);
      expect(waitingNames()).toEqual(behind);
    },
  );

  it("keeps a waiting level whose jutsu a battle has raised as high", async () => {
    vi.useFakeTimers();
    server.capacity = 5;
    run("quake");
    const lines = [wait("gale", 6), wait("mend", 6)];
    // Like the server, which counts the waiting levels from the stored one.
    const numbered = () => ({
      capacity: server.capacity,
      waiting: lines.map((job) => ({
        ...job,
        level: server.rows.find((row) => row.jutsuId === job.jutsuId)!.level + 1,
      })),
    });
    answers["jutsu.getTrainingQueue"] = numbered;
    const queries = await show({ isLoaded: false });
    await pass(100);
    press("Train");
    const gale = await openTile("Gale");
    const offer = () => within(gale).getByRole("button", { name: /^Train to level/ });
    expect(offer().getAttribute("aria-label")).toStartWith("Train to level 7,");

    server.rows = server.rows.map((row) =>
      row.jutsuId === "gale" ? { ...row, level: 6 } : row,
    );
    const readRows = async () => {
      await pass(1000);
      await act(
        async () => void queries.invalidateQueries({ queryKey: rowsKey, exact: false }),
      );
      await pass(100);
    };
    // A read that fails is not repeated until the jutsu are read again.
    answers["jutsu.getTrainingQueue"] = () => {
      throw new Error("down");
    };
    await readRows();
    await pass(1000);
    expect(callsOf("jutsu.getTrainingQueue")).toHaveLength(2);
    expect(waitingNames()).toEqual(["Gale, level 6", "Mend, level 6"]);

    const read = deferred<void>();
    answers["jutsu.getTrainingQueue"] = () => read.promise.then(numbered);
    await readRows();
    expect(callsOf("jutsu.getTrainingQueue")).toHaveLength(3);
    expect(waitingNames()).toEqual(["Gale, level 6", "Mend, level 6"]);

    await act(async () => read.resolve());
    await pass(1000);
    expect(waitingNames()).toEqual(["Gale, level 7", "Mend, level 6"]);
    const price = calcJutsuTrainCost(owned("gale").jutsu, 7);
    expect(offer().getAttribute("aria-label")).toMatch(
      new RegExp(`^Train to level 8, .*, ${price} ryo$`),
    );
    expect(callsOf("jutsu.getTrainingQueue")).toHaveLength(3);
  });

  it("reads the queue again when a battle raised the jutsu in training to a waiting level", async () => {
    vi.useFakeTimers();
    run("gale");
    server.waiting = [wait("gale", 7)];
    const queries = await show({ isLoaded: false });
    await pass(100);
    press("Train");
    expect(waitingNames()).toEqual(["Gale, level 7"]);
    server.rows = server.rows.map((row) =>
      row.jutsuId === "gale" ? { ...row, level: 7 } : row,
    );
    server.waiting = [{ ...server.waiting[0]!, level: 8 }];
    await pass(1000);
    await act(
      async () => void queries.invalidateQueries({ queryKey: rowsKey, exact: false }),
    );
    await pass(100);
    expect(callsOf("jutsu.getTrainingQueue")).toHaveLength(2);
    expect(waitingNames()).toEqual(["Gale, level 8"]);
  });

  it("shows no level again that was taken out, also when the queue cannot be read", async () => {
    server.capacity = 5;
    run("quake");
    server.waiting = [wait("gale", 6), wait("mend", 6), wait("gale", 7)];
    await showTrain();
    const readQueue = answers["jutsu.getTrainingQueue"]!;
    const read = deferred<void>();
    answers["jutsu.getTrainingQueue"] = () =>
      read.promise.then(() => {
        throw new Error("down");
      });
    press(/^Remove Gale, level 6/, queue());
    await waitFor(() =>
      expect(waitingNames()).toEqual(["Mend, level 6", "Gale, level 7"]),
    );
    await act(async () => read.resolve());
    await waitFor(() =>
      expect(stopCross().getAttribute("aria-disabled")).toBe("false"),
    );
    expect(waitingNames()).toEqual(["Mend, level 6", "Gale, level 7"]);
    press(/^Remove Mend/, queue());
    await waitFor(() => expect(callsOf("jutsu.cancelQueuedTraining")).toHaveLength(2));
    await waitFor(() =>
      expect(stopCross().getAttribute("aria-disabled")).toBe("false"),
    );
    expect(waitingNames()).toEqual(["Gale, level 7"]);
    expect(within(queue()).getAllByText("free")).toHaveLength(3);
    answers["jutsu.getTrainingQueue"] = readQueue;
  });

  it("reads the jutsu again for a level that left the queue by another device", async () => {
    vi.useFakeTimers();
    run("quake");
    server.waiting = [wait("gale", 6)];
    const queries = await show({ isLoaded: false });
    await pass(100);
    press("Train");
    const before = callsOf("jutsu.getUserJutsus").length;
    server.waiting = [];
    await pass(1000);
    await act(
      async () => void queries.invalidateQueries({ queryKey: queueKey, exact: false }),
    );
    await pass(100);
    expect(callsOf("jutsu.getUserJutsus").length).toBeGreaterThan(before);
    expect(waitingNames()).toEqual([]);
  });

  it("shows at once that the player took a level out", async () => {
    run("quake");
    server.waiting = [wait("gale", 6), wait("mend", 6)];
    await showTrain();
    const readRows = answers["jutsu.getUserJutsus"]!;
    const read = deferred<void>();
    answers["jutsu.getUserJutsus"] = (input) =>
      read.promise.then(() => readRows(input));
    press(/^Remove Gale/, queue());
    await waitFor(() => expect(waitingNames()).toEqual(["Mend, level 6"]));
    await act(async () => read.resolve());
    await waitFor(() =>
      expect(stopCross().getAttribute("aria-disabled")).toBe("false"),
    );
  });

  it.each([
    ["right away", false],
    ["after a refusal", true],
  ])(
    "keeps the focus when the level ends by itself under its question, %s",
    async (_case, isRefused) => {
      vi.useFakeTimers();
      run("quake", 60_000);
      const end = Date.now() + 60_000;
      server.waiting = [wait("gale", 6)];
      answers["jutsu.stopTraining"] = () => ({ success: false, message: "Not now" });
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
      await pass(10);
      if (isRefused) {
        press("Stop training", dialog());
        await pass(10);
        expect(alerts()).toEqual(["Not now"]);
      }
      await pass(65_000);
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(document.activeElement === queue()).toBe(true);
    },
  );

  it("names a refused level also once that has left the queue", async () => {
    run("quake");
    server.waiting = [wait("storm", 1)];
    // Another tab took it out before.
    answers["jutsu.cancelQueuedTraining"] = () => {
      server.waiting = [];
      return { success: false, message: "No such training" };
    };
    await showTrain();
    press(/^Remove Storm/, queue());
    await waitFor(() => expect(waitingNames()).toEqual([]));
    expect(alerts()).toEqual(["Storm: No such training"]);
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
    const queries = await show();
    press(/^In training: Quake/);
    const unfolded = await screen.findByRole("dialog", { name: "Training queue" });
    fireEvent.click(
      within(unfolded).getByRole("button", { name: /^Stop training Quake/ }),
    );
    const question = await screen.findByRole("dialog", { name: "Stop jutsu training" });
    press("Stop training", question);
    await waitFor(() => expect(callsOf("jutsu.stopTraining")).toHaveLength(1));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /^In training/ })).toBeNull(),
    );
    expect(screen.queryByRole("dialog", { name: "Stop jutsu training" })).toBeNull();
    // Nothing is left to unfold, and the chip with the focus is gone.
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement === list()).toBe(true));
    await waitFor(() => within(bar()).getByText("You stopped training"));
    run("gale");
    await act(async () => void (await queries.refetchQueries()));
    await waitFor(() => screen.getByRole("button", { name: /^In training: Gale/ }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("stays folded once the player has been at the grounds", async () => {
    const away = { access: false, deniedMessage: "Travel there first." };
    server.grounds = away;
    run("quake");
    const queries = await show();
    // The page looks where the player is once something it reads has changed.
    const travel = async (grounds: typeof server.grounds) => {
      server.grounds = grounds;
      server.rows = server.rows.map((row) => ({
        ...row,
        experience: row.experience + 1,
      }));
      await act(async () => void (await queries.refetchQueries()));
    };
    press(/^In training: Quake/);
    await screen.findByRole("dialog", { name: "Training queue" });
    await travel({ access: true });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(!!screen.queryByRole("button", { name: "Train" })).toBe(true);
    await travel(away);
    await waitFor(() => screen.getByRole("button", { name: /^In training: Quake/ }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("unfolds away from the grounds with the focus on itself", async () => {
    server.grounds = { access: false, deniedMessage: "Travel there first." };
    run("quake");
    await show();
    const chip = screen.getByRole("button", { name: /^In training: Quake/ });
    fireEvent.click(chip);
    await screen.findByRole("dialog", { name: "Training queue" });
    await act(() => flushRadixFocus());
    expect(document.activeElement === queue()).toBe(true);
    expect(screen.queryByRole("tooltip")).toBeNull();
    fireEvent.click(chip);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("tells away from the grounds why a waiting level was not taken out", async () => {
    server.grounds = { access: false, deniedMessage: "Travel there first." };
    run("quake");
    server.waiting = [wait("gale", 6)];
    answers["jutsu.cancelQueuedTraining"] = () => ({
      success: false,
      message: "That queued training already started",
    });
    await show();
    const chip = () => screen.getByRole("button", { name: /^In training: Quake/ });
    fireEvent.click(chip());
    const unfolded = await screen.findByRole("dialog", { name: "Training queue" });
    press(/^Remove Gale/, unfolded);
    const told = await within(unfolded).findByRole("alert");
    expect(told.textContent).toBe("Gale: That queued training already started");
    expect(alerts()).toHaveLength(1);
    pressEscape();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(alerts()).toEqual([]);

    // Folded up before the answer, it stands at the loadout.
    const answer = deferred<{ success: boolean; message: string }>();
    answers["jutsu.cancelQueuedTraining"] = () => answer.promise;
    fireEvent.click(chip());
    press(
      /^Remove Gale/,
      await screen.findByRole("dialog", { name: "Training queue" }),
    );
    pressEscape();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await act(async () => answer.resolve({ success: false, message: "Too late" }));
    await waitFor(() => within(bar()).getByText("Gale: Too late"));
    expect(alerts()).toEqual(["Gale: Too late"]);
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
      ["Doesn't get stronger", "mend"],
    ]);
    const signs = (selector: string) =>
      [...list().querySelectorAll<HTMLElement>(`${selector} [data-jutsu-sign]`)].map(
        (sign) => sign.dataset.jutsuSign,
      );
    expect(signs("h2")).toEqual(["up", "same"]);
    expect(
      within(list()).getByRole("heading", { name: /^Doesn't get stronger/ })
        .textContent,
    ).toBe("Doesn't get stronger1");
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
/** The levels in line, by the crosses that take them out. */
const waitingNames = () =>
  [...queue().querySelectorAll("[data-jutsu-queue-remove]")].map((cross) =>
    cross.getAttribute("aria-label")!.replace(/^Remove (.*, level \d+), .*$/, "$1"),
  );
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
  name: jutsuId.charAt(0).toUpperCase() + jutsuId.slice(1),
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
