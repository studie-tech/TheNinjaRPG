import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import type { RouterInputs } from "@/app/_trpc/client";
import { JUTSU_LEVEL_CAP, TUTORIAL_JUTSU_ID } from "@/drizzle/constants";
import type { Jutsu } from "@/drizzle/schema";
import * as tutorial from "@/hooks/tutorial";
import {
  focusSpotlightControl,
  getFirstUsableHighlightElement,
} from "@/layout/tutorial/Spotlight";
import { planJutsuTraining } from "@/libs/jutsuTraining";
import { calcJutsuTrainCost } from "@/libs/train";
import { TUTORIAL_JUTSU_PICK_STEP_ID } from "@/libs/tutorial";
import { TUTORIAL_STEPS } from "@/libs/tutorialSteps";
import { useRequireInVillage } from "@/utils/UserContext";
import { swapProperty } from "../setup/browserGlobals";
import { deferred } from "../setup/deferred";
import {
  answers,
  callsOf,
  closeMyJutsu,
  details,
  list,
  listed,
  NARROW,
  openMyJutsu,
  owned,
  press,
  server,
  setWidth,
  show,
  slotNames,
} from "../setup/myJutsu";
import { testApi } from "../setup/trpc";

const userKey = getQueryKey(testApi.profile.getUser, undefined, "query");
const PARTLY = "You started training: Gale, but the further levels could not be queued";
let restoreObserver: () => void;
let ids = 0;

beforeEach(() => {
  openMyJutsu();
  restoreObserver = swapProperty(globalThis, "IntersectionObserver", EndObserver);
  ids = 0;
  server.user.money = 100_000;
  server.catalogue = [[learnable("spark"), learnable("wave")]];
  Object.assign(answers, {
    "jutsu.startTraining": startTraining,
    "jutsu.cancelQueuedTraining": cancelQueued,
    "jutsu.stopTraining": stopTraining,
  });
});
afterEach(async () => {
  vi.useRealTimers();
  await closeMyJutsu();
  restoreObserver();
});

describe("the list to train", () => {
  it("lists what is below the cap", async () => {
    server.rows[2]!.level = JUTSU_LEVEL_CAP;
    await showTrain();
    // Titan asks for a level the player does not have.
    expect(listed()).toEqual([
      ["In your loadout", "quake", "fireball"],
      ["Gets stronger", "gale"],
    ]);
  });

  it("starts a level at the shown time and price", async () => {
    await showTrain();
    const gale = await open("Gale");
    const price = cost("gale", 5);
    // Rank D: one minute and seven more per level.
    expect(trainButton().getAttribute("aria-label")).toBe(
      `Train to level 6, 36 min, ${price.toLocaleString("en-US")} ryo`,
    );
    fireEvent.click(trainButton());
    await waitFor(() => expect(goal(gale)).toStartWith("6 at "));
    expect(callsOf("jutsu.startTraining")).toEqual([{ jutsuId: "gale", levels: 1 }]);
    // For a moment the button only says so, and a second press buys nothing.
    const started = within(gale).getByRole("button", { name: "Training started" });
    fireEvent.click(started);
    expect(callsOf("jutsu.startTraining")).toHaveLength(1);
    // The details stay for more levels, which now wait behind this one.
    await waitFor(
      () =>
        expect(trainButton().getAttribute("aria-label")).toStartWith(
          "Train to level 7",
        ),
      { timeout: 4000 },
    );
    expect(news()).toBe("You started training: Gale");
    expect(screen.getByRole("status").textContent).toBe("You started training: Gale");
    expect(inQueue(/^Gale, in training/)).toBeTruthy();
    expect(money()).toBe(100_000 - price);
  });

  it("buys several levels at once within the free places, then goes back to one", async () => {
    await showTrain();
    const gale = await open("Gale");
    const levels = within(gale).getByRole("group", { name: "Levels at once" });
    const more = within(levels).getByRole("button", { name: "One level more" });
    fireEvent.click(more);
    fireEvent.click(more);
    expect(more.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(more);
    const price = cost("gale", 5) + cost("gale", 6) + cost("gale", 7);
    // 36, 43 and 50 minutes.
    expect(trainButton().getAttribute("aria-label")).toBe(
      `Train to level 8, 2h 9m, ${price.toLocaleString("en-US")} ryo`,
    );
    expect(gale.textContent).toContain("To level 8");
    expect(changes(gale)).toEqual(["better: 38"]);
    fireEvent.click(trainButton());
    // The last of its levels says what all of them bring, and waits for those before it.
    await waitFor(() =>
      expect(training(gale)).toStartWith("Waiting for training, level 8 at "),
    );
    expect(callsOf("jutsu.startTraining")).toEqual([{ jutsuId: "gale", levels: 3 }]);
    expect(money()).toBe(100_000 - price);
    // Nothing is free, so there is nothing to choose.
    expect(within(gale).getByText("Queue is full")).toBeTruthy();
    expect(gale.textContent).toContain("To level 9");
    expect(changes(gale)).toEqual(["better: 39"]);
    expect(within(gale).queryByRole("group", { name: "Levels at once" })).toBeNull();
    fireEvent.click(inQueue(/^Remove Gale, level 8/));
    await waitFor(
      () =>
        expect(trainButton().getAttribute("aria-label")).toStartWith(
          "Train to level 8",
        ),
      { timeout: 4000 },
    );
    expect(within(gale).queryByRole("group", { name: "Levels at once" })).toBeNull();
  });

  it("tells in the details when only a part of the levels could be queued", async () => {
    answers["jutsu.startTraining"] = (
      input: RouterInputs["jutsu"]["startTraining"],
    ) => ({
      ...startTraining({ ...input, levels: 1 }),
      message: PARTLY,
      isPartial: true,
    });
    await showTrain();
    press("Owned");
    const gale = await open("Gale");
    press("Train", gale);
    press("One level more", gale);
    fireEvent.click(startButton());
    await waitFor(() => expect(goal(gale)).toStartWith("6 at "));
    expect(within(gale).getByRole("alert").textContent).toBe(PARTLY);
    // The level is started, so the bar has done its part.
    expect(screen.queryByRole("button", { name: /^Start training/ })).toBeNull();
    expect(screen.getAllByText(PARTLY)).toHaveLength(1);
    // A start that did everything says so with the level alone.
    answers["jutsu.startTraining"] = startTraining;
    press("Train", gale);
    await waitFor(() => expect(startButton().disabled).toBe(false));
    fireEvent.click(startButton());
    await waitFor(() => expect(goal(gale)).toStartWith("7 at "));
    expect(within(gale).queryByRole("alert")).toBeNull();
  });

  it("tells an answer outside the details away from the queue, naming its jutsu once", async () => {
    await showTrain();
    for (const [answer, told] of [
      [{ success: true, message: "You started training: Gale" }, undefined],
      [{ success: true, message: PARTLY, isPartial: true }, undefined],
      [{ success: false, message: "Asleep" }, "Gale: Asleep"],
    ] as const) {
      const start = deferred<object>();
      answers["jutsu.startTraining"] = () => start.promise;
      const gale = await open("Gale");
      await waitFor(() => expect(trainButton().disabled).toBe(false));
      fireEvent.click(trainButton());
      press("Close", gale);
      await act(async () =>
        start.resolve({
          ...answer,
          userPatch: {},
          data: { money: 1, questData: null },
        }),
      );
      await waitFor(() => expect(news()).toBe(told ?? answer.message));
      expect(queueRow().textContent).not.toContain(answer.message);
      server.user.money = 100_000;
    }
  });

  it("shows the levels it is starting until that is answered", async () => {
    const answer = deferred<{ success: boolean; message: string }>();
    answers["jutsu.startTraining"] = () => answer.promise;
    await showTrain();
    const gale = await open("Gale");
    press("One level more", gale);
    fireEvent.click(trainButton());
    await waitFor(() => expect(callsOf("jutsu.startTraining")).toHaveLength(1));
    const more = within(gale).getByRole("button", { name: "One level more" });
    expect(more.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(more);
    expect(trainButton().getAttribute("aria-label")).toStartWith("Train to level 7");
    await act(async () => answer.resolve({ success: false, message: "No" }));
    fireEvent.click(more);
    expect(trainButton().getAttribute("aria-label")).toStartWith("Train to level 8");
  });

  it("leads on in the order it was opened in, also once a training has started", async () => {
    server.rows = ["gale", "wind", "mist"].map((id) => owned(id));
    server.jutsuIds = [];
    server.favorites = [];
    await showTrain();
    const mist = await open("Mist");
    expect(place()).toBe("3 of 3");
    await waitFor(() => expect(trainButton().disabled).toBe(false));
    fireEvent.click(trainButton());
    await waitFor(() => expect(goal(mist)).toStartWith("6 at "));
    // What trains stands first in the list behind.
    expect(listed()).toEqual([["Gets stronger", "mist", "gale", "wind"]]);
    expect(place()).toBe("3 of 3");
    press("Previous jutsu");
    expect(place()).toBe("2 of 3");
    expect(!!details("Wind")).toBe(true);
    // Opened anew, it goes by the list as it is now.
    await open("Mist");
    expect(place()).toBe("1 of 3");
  });

  it("says why a level cannot be bought, on both sides of each limit", async () => {
    const price = cost("gale", 5);
    server.user.money = price - 1;
    await showTrain();
    await open("Gale");
    expect(trainButton().ariaLabel).toContain("Need 1 more ryo");
    expect(trainButton().disabled).toBe(true);
    // The missing ryo does not take the values of the next level away.
    expect(changes(details("Gale")!)).toEqual(["better: 36"]);

    await again({ money: price });
    await open("Gale");
    expect(trainButton().disabled).toBe(false);

    server.waiting = [wait("mend", 6)];
    await again();
    await open("Gale");
    expect(trainButton().disabled).toBe(false);
    server.waiting = [wait("mend", 6), wait("mend", 7), wait("mend", 8)];
    await again();
    await open("Gale");
    expect(trainButton().ariaLabel).toContain("Queue is full");

    server.waiting = [wait("gale", JUTSU_LEVEL_CAP)];
    server.rows.find((row) => row.jutsuId === "gale")!.level = JUTSU_LEVEL_CAP - 1;
    await again();
    fireEvent.click(inQueue(/^Gale, level/));
    expect(
      within(details("Gale")!).getByText(
        `Already set to reach level ${JUTSU_LEVEL_CAP}`,
      ),
    ).toBeTruthy();
    expect(changes(details("Gale")!)).toEqual([]);
    expect(trainButton().disabled).toBe(true);
  });

  it("offers no training at the cap", async () => {
    server.rows[2]!.level = JUTSU_LEVEL_CAP;
    await show();
    await open("Mend");
    expect(details("Mend")).toBeTruthy();
    expect(findTrainButton()).toBeUndefined();
  });

  it("leads players without jutsu to what they can learn", async () => {
    server.rows = [];
    server.jutsuIds = [];
    await showTrain();
    press("See what you can learn");
    await waitFor(() => expect(listed()).toEqual([["To learn", "spark", "wave"]]));
  });

  const FINISHED = /^None of your jutsu can be trained further now/;
  it("tells a finished list from one the filters emptied", async () => {
    for (const row of server.rows) row.level = JUTSU_LEVEL_CAP;
    await showTrain();
    expect(within(list()).getByText(FINISHED)).toBeTruthy();
    press("Bloodline");
    expect(within(list()).getByText("No jutsu matches.")).toBeTruthy();
    press("Clear", list());
    expect(within(list()).getByText(FINISHED)).toBeTruthy();
  });
});

describe("where training starts", () => {
  it("is not offered away from the grounds, unlike leaving the queue", async () => {
    server.grounds = {
      access: false,
      deniedMessage: "The Training Grounds is in Leaf. Travel there first.",
    };
    run("quake");
    server.waiting = [wait("gale", 6), wait("spark", 1)];
    await show();
    expect(useRequireInVillage).toHaveBeenCalledWith("/traininggrounds", {
      stayWhenDenied: true,
    });
    expect(screen.getByRole("heading", { name: "Owned jutsu" })).toBeTruthy();
    for (const name of ["Train", "To learn"])
      expect(screen.queryByRole("button", { name })).toBeNull();
    const gale = await open("Gale");
    expect(within(gale).queryByRole("button", { name: /^Train/ })).toBeNull();
    // When it is done can still be read, and that it has not begun.
    expect(training(gale)).toStartWith("Waiting for training, level 6 at ");
    press("Close", gale);
    // The chip unfolds the whole queue, also what is not learned yet.
    press(/^In training: Quake/);
    const queue = await screen.findByRole("dialog", { name: "Training queue" });
    press(/^Remove Gale, level 6, from the queue/, queue);
    await waitFor(() => expect(callsOf("jutsu.cancelQueuedTraining")).toHaveLength(1));
    await waitFor(() =>
      expect(
        within(queue)
          .getByRole("button", { name: /^Remove .*, level 1, from the queue/ })
          .getAttribute("aria-disabled"),
      ).toBe("false"),
    );
    press(/^Remove .*, level 1, from the queue/, queue);
    await waitFor(() => expect(callsOf("jutsu.cancelQueuedTraining")).toHaveLength(2));
    press(/^Quake, in training/, queue);
    await waitFor(() => expect(!!details("Quake")).toBe(true));
    expect(training(details("Quake")!)).toStartWith("In training, level 13 at ");
  });

  it("opens a waiting jutsu that is not learned, where nothing can be done with it", async () => {
    server.grounds = { access: false, deniedMessage: "Travel there first." };
    server.waiting = [wait("spark", 1)];
    await show();
    press(/^Training queue|^In training|waiting/i);
    const queue = await screen.findByRole("dialog", { name: "Training queue" });
    press(/^Spark, level 1/, queue);
    await waitFor(() => expect(!!details("Spark")).toBe(true));
    const spark = details("Spark")!;
    expect(goal(spark)).toStartWith("1 at ");
    expect(
      within(spark)
        .getAllByRole("button")
        .map((button) => button.ariaLabel ?? button.textContent),
    ).toEqual(["Favorite", "Close"]);
  });

  it("waits without a reason while the place is being checked", async () => {
    server.grounds = { access: false };
    await showTrain();
    const gale = await open("Gale");
    expect(trainButton().disabled).toBe(true);
    expect(trainButton().ariaLabel).toContain("36 min");
    expect(within(gale).queryByText(/Travel/)).toBeNull();
  });
});

describe("the queue", () => {
  it("shows the running level, the waiting ones and the free places", async () => {
    server.capacity = 5;
    run("quake");
    server.waiting = [wait("gale", 6), wait("gale", 7)];
    await showTrain();
    expect(
      within(queueRow()).getByRole("button", {
        name: /^Quake, in training to level 13, done at (\w+ )?\d\d:\d\d$/,
      }),
    ).toBeTruthy();
    expect(waitingNames()).toEqual(["Gale, level 6", "Gale, level 7"]);
    expect(within(queueRow()).getAllByText("free")).toHaveLength(2);
  });

  it("opens the jutsu of a picture and gives the focus back to it", async () => {
    server.waiting = [wait("gale", 6)];
    await showTrain();
    const picture = within(queueRow()).getByRole("button", { name: /^Gale, level 6/ });
    fireEvent.click(picture);
    expect(goal(details("Gale")!)).toStartWith("6 at ");
    press("Close", details("Gale")!);
    expect(!!details("Gale")).toBe(false);
    expect(document.activeElement).toBe(picture);
    expect(callsOf("jutsu.cancelQueuedTraining")).toEqual([]);
  });

  it("takes a level out for its ryo and hands the focus to the next one", async () => {
    server.capacity = 5;
    run("quake");
    server.waiting = [wait("gale", 6), wait("mend", 6)];
    await showTrain();
    const answer = deferred<void>();
    const cancel = answers["jutsu.cancelQueuedTraining"]!;
    answers["jutsu.cancelQueuedTraining"] = (input) =>
      answer.promise.then(() => cancel(input));
    const [first, second] = crosses();
    first!.focus();
    fireEvent.click(first!);
    fireEvent.click(second!);
    expect(second!.getAttribute("aria-disabled")).toBe("true");
    await act(async () => answer.resolve());
    await waitFor(() => expect(waitingNames()).toEqual(["Mend, level 6"]));
    expect(callsOf("jutsu.cancelQueuedTraining")).toEqual([{ queueId: "wait-0" }]);
    expect(document.activeElement).toBe(crosses()[0]!);
    await waitFor(() => expect(money()).toBe(101_000));
    expect(news()).toEndWith("1,000 ryo refunded");
    await waitFor(() =>
      expect(crosses()[0]!.getAttribute("aria-disabled")).toBe("false"),
    );
    fireEvent.click(crosses()[0]!);
    await waitFor(() => expect(waitingNames()).toEqual([]));
    expect(document.activeElement).toBe(queueRow());
  });

  it("explains a refusal at the open jutsu, else on the page", async () => {
    answers["jutsu.startTraining"] = () => ({ success: false, message: "Asleep" });
    await showTrain();
    const gale = await open("Gale");
    fireEvent.click(trainButton());
    await waitFor(() => within(gale).getByRole("alert"));
    expect(within(gale).getByRole("alert").textContent).toBe("Asleep");
    expect(news()).toBe("");
    // Read once, it goes with the details.
    press("Close", gale);
    expect(screen.queryByText("Asleep")).toBeNull();

    const answer = deferred();
    answers["jutsu.startTraining"] = async () => {
      await answer.promise;
      return { success: false, message: "Still asleep" };
    };
    await open("Gale");
    fireEvent.click(trainButton());
    press("Close", details("Gale")!);
    await act(async () => answer.resolve());
    await waitFor(() => expect(news()).toBe("Gale: Still asleep"));
    // A change of the loadout is the news now.
    press("Owned");
    await open("Gale");
    press("Equip");
    await waitFor(() => expect(slotNames()).toContain("Gale"));
    expect(screen.queryByText("Gale: Still asleep")).toBeNull();
  });

  it("reads everything again when an answer is lost", async () => {
    const start = answers["jutsu.startTraining"]!;
    answers["jutsu.startTraining"] = (input) => {
      start(input);
      throw new Error("lost");
    };
    await showTrain();
    const gale = await open("Gale");
    fireEvent.click(trainButton());
    await waitFor(() => within(gale).getByRole("alert"));
    await waitFor(() => expect(goal(gale)).toStartWith("6 at "));
  });

  it("offers a failed queue again and trains nothing meanwhile", async () => {
    const read = answers["jutsu.getTrainingQueue"]!;
    answers["jutsu.getTrainingQueue"] = () => {
      throw new Error("down");
    };
    await showTrain();
    await waitFor(() =>
      within(queueRow()).getByText("Your training queue could not be read."),
    );
    const gale = await open("Gale");
    expect(trainButton().disabled).toBe(true);
    expect(
      within(gale).getByText("Your training queue could not be read."),
    ).toBeTruthy();
    answers["jutsu.getTrainingQueue"] = read;
    fireEvent.click(inQueue("Try again"));
    await waitFor(() => expect(trainButton().disabled).toBe(false));
  });

  it("says for two seconds that a level waits now, and takes no press meanwhile", async () => {
    vi.useFakeTimers();
    run("quake", 600_000);
    await show({ isLoaded: false });
    await pass(100);
    press("Train");
    fireEvent.click(tile("Gale"));
    await pass(400);
    fireEvent.click(trainButton());
    await pass(100);
    const added = screen.getByRole("button", { name: "Added to the queue" });
    await pass(1800);
    fireEvent.click(added);
    expect(callsOf("jutsu.startTraining")).toHaveLength(1);
    await pass(300);
    expect(screen.queryByRole("button", { name: "Added to the queue" })).toBeNull();
    fireEvent.click(trainButton());
    await pass(100);
    expect(callsOf("jutsu.startTraining")).toHaveLength(2);
  });

  it("goes on with the next level once when the running one ends", async () => {
    vi.useFakeTimers();
    const end = Date.now() + 60_000;
    run("quake", 60_000);
    server.waiting = [wait("gale", 6)];
    // The server starts the next level when the queue is read after the end.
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
    expect(waitingNames()).toEqual(["Gale, level 6"]);
    expect(callsOf("jutsu.getTrainingQueue")).toHaveLength(1);
    expect(tile("Quake").getAttribute("aria-label")).toStartWith("Quake, level 12");
    await pass(59_000);
    expect(callsOf("jutsu.getTrainingQueue")).toHaveLength(1);
    await pass(5_000);
    expect(callsOf("jutsu.getTrainingQueue")).toHaveLength(2);
    expect(
      within(queueRow()).getByRole("button", { name: /^Gale, in training/ }),
    ).toBeTruthy();
    expect(waitingNames()).toEqual([]);
    expect(tile("Quake").getAttribute("aria-label")).toStartWith("Quake, level 13");
  });

  it("reads the queue again when a training ended since it was read", async () => {
    vi.useFakeTimers();
    run("quake", 60_000);
    const client = await show({ isLoaded: false });
    await pass(100);
    // The page is left before the end and visited again after it, over the same caches.
    cleanup();
    await pass(120_000);
    expect(callsOf("jutsu.getTrainingQueue")).toHaveLength(1);
    await show({ isLoaded: false, client });
    await pass(5_000);
    expect(callsOf("jutsu.getTrainingQueue")).toHaveLength(2);
  });

  it("forgets a success after a while", async () => {
    await showTrain();
    vi.useFakeTimers();
    fireEvent.click(tile("Gale"));
    fireEvent.click(trainButton());
    await pass(100);
    expect(news()).toBe("You started training: Gale");
    await pass(5_800);
    expect(news()).toBe("You started training: Gale");
    await pass(200);
    expect(news()).toBe("");
  });
});

describe("training and the loadout", () => {
  it("wait for each other", async () => {
    queries = await show();
    const gale = await open("Gale");
    const equip = within(gale).getByRole<HTMLButtonElement>("button", {
      name: "Equip",
    });
    const training = deferred<void>();
    const start = answers["jutsu.startTraining"]!;
    answers["jutsu.startTraining"] = (input) =>
      training.promise.then(() => start(input));
    press("Train", gale);
    await waitFor(() => expect(startButton().disabled).toBe(false));
    fireEvent.click(startButton());
    await waitFor(() => expect(equip.disabled).toBe(true));
    await act(async () => training.resolve());
    await waitFor(() => expect(equip.disabled).toBe(false));

    const loadout = deferred<void>();
    const arrange = answers["jutsu.arrangeLoadout"]!;
    answers["jutsu.arrangeLoadout"] = (input) =>
      loadout.promise.then(() => arrange(input));
    fireEvent.click(equip);
    press("Train", gale);
    await waitFor(() => expect(startButton().disabled).toBe(true));
    // The success of the training is old news.
    expect(screen.queryByText("You started training: Gale")).toBeNull();
    await act(async () => loadout.resolve());
    await waitFor(() => expect(startButton().disabled).toBe(false));
  });
});

describe("the list to learn", () => {
  it("learns a jutsu, which goes on as an owned and equipped one", async () => {
    await showLearn();
    expect(tile("Spark").getAttribute("aria-label")).toBe("Spark");
    const spark = await open("Spark");
    expect(within(spark).queryByRole("button", { name: "Equip" })).toBeNull();
    expect(within(spark).queryByRole("group", { name: "Actions" })).toBeNull();
    // It is learned at the first level, whose values these are.
    expect(within(spark).getByText("Learn at level 1")).toBeTruthy();
    expect(changes(spark)).toEqual([]);
    expect(within(spark).queryByText(/^Level/)).toBeNull();
    fireEvent.click(within(spark).getByRole("button", { name: /^Learn, 1 min/ }));
    await waitFor(() => expect(goal(spark)).toStartWith("1 at "));
    expect(details("Spark")).toBe(spark);
    // More levels can wait behind the first, and its place in the list is remembered.
    expect(within(spark).getByText(/1 of 2/)).toBeTruthy();
    await waitFor(
      () => expect(trainButton().ariaLabel).toStartWith("Train to level 2"),
      { timeout: 4000 },
    );
    expect(listed()).toEqual([["To learn", "wave"]]);
    expect(callsOf("jutsu.getAll")).toHaveLength(1);
    press("Close", spark);
    press("Owned");
    await waitFor(() => expect(slotNames()).toEqual(["Quake", "Fireball", "Spark"]));
  });

  it("closes the details of a jutsu that is forgotten", async () => {
    answers["jutsu.forget"] = () => {
      server.rows = server.rows.filter((row) => row.jutsuId !== "gale");
      return { success: true, message: "Forgotten" };
    };
    await show();
    const gale = await open("Gale");
    press("Forget Gale", gale);
    const question = await screen.findByRole("dialog", { name: "Forget Jutsu" });
    press("Forget jutsu", question);
    await waitFor(() => expect(!!details("Gale")).toBe(false));
  });

  it("reads the catalogue only once it is shown, within the ranks in reach", async () => {
    server.favorites = ["gale", "wave"];
    await show();
    expect(callsOf("jutsu.getAll")).toEqual([]);
    await showLearn({ isOpen: true });
    expect(callsOf("jutsu.getAll")).toEqual([
      {
        limit: 100,
        hideAi: true,
        // Gale is a favorite as well, but owned.
        favoriteIds: ["wave"],
        trainingIds: [],
        rank: ["STUDENT", "GENIN"],
        direction: "forward",
      },
    ]);
    // The default is the catalogue's alone.
    press("Owned");
    expect(listed().flat()).toContain("mend");
    expect(screen.getByRole("button", { name: "Filter" })).toBeTruthy();
  });

  it("goes past pages without anything to learn", async () => {
    server.catalogue = [[server.rows[0]!.jutsu], [learnable("spark")], []];
    await showLearn();
    await waitFor(() => expect(listed()).toEqual([["To learn", "spark"]]));
    await waitFor(() => expect(callsOf("jutsu.getAll")).toHaveLength(3));
    expect(within(list()).queryByText("No jutsu matches.")).toBeNull();
  });

  it("counts open-ended and offers a later page again that failed", async () => {
    server.catalogue = [[learnable("spark")], [learnable("wave")]];
    const read = answers["jutsu.getAll"]!;
    answers["jutsu.getAll"] = (input: { cursor?: number }) => {
      if (input.cursor) throw new Error("down");
      return read(input as never);
    };
    await showLearn();
    await waitFor(() => within(list()).getByText("More jutsu could not be loaded."));
    expect(within(list()).getByRole("heading").textContent).toBe("To learn1+");
    answers["jutsu.getAll"] = read;
    press("Try again", list());
    await waitFor(() => expect(listed()).toEqual([["To learn", "spark", "wave"]]));
    expect(within(list()).getByRole("heading").textContent).toBe("To learn2");
  });

  it("leads from one to the next up to the last loaded one, and on once more are there", async () => {
    server.catalogue = [[learnable("spark"), learnable("wave")], [learnable("ember")]];
    const more = deferred<void>();
    const read = answers["jutsu.getAll"]!;
    answers["jutsu.getAll"] = (input: { cursor?: number }) =>
      input.cursor
        ? more.promise.then(() => read(input as never))
        : read(input as never);
    await showLearn();
    await open("Spark");
    const shown = () => [
      document.querySelector("[data-jutsu-details] h2")?.textContent,
      document
        .querySelector("[data-jutsu-details] [aria-live]")
        ?.textContent?.replace(/^.*, /, ""),
    ];
    // Nor does the start lead to an end that is none.
    press("Previous jutsu");
    expect(shown()).toEqual(["Spark", "1 of 2+"]);
    press("Next jutsu");
    expect(shown()).toEqual(["Wave", "2 of 2+"]);
    press("Next jutsu");
    expect(shown()).toEqual(["Wave", "2 of 2+"]);
    expect(callsOf("jutsu.getAll")).toHaveLength(2);
    await act(async () => more.resolve());
    await waitFor(() => expect(shown()).toEqual(["Wave", "2 of 3"]));
    press("Next jutsu");
    expect(shown()).toEqual(["Ember", "3 of 3"]);
    // Now that is the end, which leads back to the start.
    press("Next jutsu");
    expect(shown()).toEqual(["Spark", "1 of 3"]);
    press("Previous jutsu");
    expect(shown()).toEqual(["Ember", "3 of 3"]);
  });

  it("knows the end of the owned ones while the catalogue has more", async () => {
    server.catalogue = [[learnable("spark")], [learnable("wave")]];
    const read = answers["jutsu.getAll"]!;
    answers["jutsu.getAll"] = (input: { cursor?: number }) => {
      if (input.cursor) throw new Error("down");
      return read(input as never);
    };
    await showLearn();
    await waitFor(() => within(list()).getByText("More jutsu could not be loaded."));
    press("Owned");
    await open("Mend");
    expect(place()).toMatch(/^\d of \d$/);
    const count = Number(place()!.at(-1));
    for (let step = 0; step < count; step++) press("Next jutsu");
    expect(!!details("Mend")).toBe(true);
  });

  it("asks for the next page also from the only jutsu that is loaded", async () => {
    server.catalogue = [[learnable("spark")], [learnable("wave")]];
    const read = answers["jutsu.getAll"]!;
    answers["jutsu.getAll"] = (input: { cursor?: number }) => {
      if (input.cursor) throw new Error("down");
      return read(input as never);
    };
    await showLearn();
    await waitFor(() => within(list()).getByText("More jutsu could not be loaded."));
    await open("Spark");
    expect(place()).toBe("1 of 1+");
    answers["jutsu.getAll"] = read;
    press("Next jutsu");
    await waitFor(() => expect(place()).toBe("1 of 2"));
    press("Next jutsu");
    expect(!!details("Wave")).toBe(true);
  });

  it("keeps its order when a jutsu becomes a favorite", async () => {
    answers["pvpRank.updateRankedLoadout"] = ({ favoriteJutsuIds }: typeof input) => {
      server.favorites = favoriteJutsuIds;
      return { success: true, message: "Saved" };
    };
    const input = { favoriteJutsuIds: [""] };
    await showLearn();
    const wave = await open("Wave");
    expect(place()).toBe("2 of 2");
    press("Favorite", wave);
    await waitFor(() => expect(listed().flat()).toEqual(["To learn", "wave", "spark"]));
    expect(place()).toBe("2 of 2");
  });

  it("goes on from a learned jutsu through what was loaded since", async () => {
    server.catalogue = [[learnable("spark"), learnable("wave")], [learnable("ember")]];
    const more = deferred<void>();
    const read = answers["jutsu.getAll"]!;
    answers["jutsu.getAll"] = (input: { cursor?: number }) =>
      input.cursor
        ? more.promise.then(() => read(input as never))
        : read(input as never);
    await showLearn();
    const wave = await open("Wave");
    fireEvent.click(await waitFor(() => findLearnButton(wave)));
    await waitFor(() => expect(goal(wave)).toStartWith("1 at "));
    await waitFor(() => expect(listed()).toEqual([["To learn", "spark"]]));
    expect(place()).toBe("2 of 2+");
    press("Next jutsu");
    expect(!!details("Wave")).toBe(true);
    await act(async () => more.resolve());
    await waitFor(() => expect(place()).toBe("2 of 3"));
    press("Next jutsu");
    expect(!!details("Ember")).toBe(true);
    // The learned one is in this list no more.
    expect(place()).toBe("2 of 2");
  });

  it("narrows by category and filter together on the server", async () => {
    await showLearn();
    press("Bloodline");
    await waitFor(() => expect(lastCatalogue().jutsuType).toEqual(["BLOODLINE"]));
    press("Taijutsu");
    await waitFor(() => expect(lastCatalogue().classification).toBe("Taijutsu"));
    press("Filter");
    press("B", await screen.findByRole("group", { name: "Jutsu rank" }));
    await waitFor(() => expect(lastCatalogue().rarity).toBe("B"));
    expect(lastCatalogue().classification).toBe("Taijutsu");
  });

  it("locks nothing that can be learned, but says what its use asks for", async () => {
    server.catalogue = [
      [learnable("spark"), learnable("ember", { requiredSkillId: "fire-arts" })],
    ];
    await showLearn();
    expect(tile("Ember").getAttribute("aria-label")).not.toContain("cannot be used");
    const ember = await open("Ember");
    expect(
      within(ember).getByText("Activate the required skill to use this jutsu."),
    ).toBeTruthy();
    expect(trainButton().disabled).toBe(false);
  });

  it("opens a waiting jutsu that is in no list, with a way to read it again", async () => {
    const storm = learnable("storm");
    server.waiting = [wait("storm", 1)];
    answers["jutsu.get"] = () => {
      throw new Error("down");
    };
    await showTrain();
    fireEvent.click(inQueue(/^Storm/));
    await waitFor(() => screen.getByText("This jutsu could not be loaded."));
    answers["jutsu.get"] = () => storm;
    press("Try again");
    await waitFor(() => details("Storm"));
    await waitFor(() => expect(goal(details("Storm")!)).toStartWith("1 at "));
    expect(trainButton().getAttribute("aria-label")).toStartWith("Train to level 2");
  });

  it("offers a waiting jutsu again while the owned ones could not be read", async () => {
    server.waiting = [wait("gale", 6)];
    const read = answers["jutsu.getUserJutsus"]!;
    answers["jutsu.getUserJutsus"] = () => {
      throw new Error("down");
    };
    await show({ isLoaded: false });
    press("Train");
    fireEvent.click(await screen.findByRole("button", { name: /^Gale, level 6/ }));
    await waitFor(() => screen.getByText("This jutsu could not be loaded."));
    answers["jutsu.getUserJutsus"] = read;
    press("Try again");
    await waitFor(() => expect(!!details("Gale")).toBe(true));
    expect(goal(details("Gale")!)).toStartWith("6 at ");
    expect(callsOf("jutsu.get")).toEqual([]);
  });

  it("finds a jutsu by its name on phones", async () => {
    setWidth(NARROW);
    await showLearn();
    press("Search");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "wav" } });
    await waitFor(() => expect(lastCatalogue().name).toBe("wav"));
    await waitFor(() => expect(listed()).toEqual([["To learn", "wave"]]));
  });
});

describe("the first-jutsu lesson", () => {
  const complete = vi.fn(async (): Promise<void> => undefined);
  let step: { id: string } | undefined;
  beforeEach(() => {
    complete.mockClear();
    step = { id: TUTORIAL_JUTSU_PICK_STEP_ID };
    vi.spyOn(tutorial, "useTutorialStep").mockImplementation(
      () => ({ currentStep: step, completeTutorialAction: complete }) as never,
    );
    server.catalogue = [
      [learnable("spark"), learnable(TUTORIAL_JUTSU_ID, { name: "Sonic Slash" })],
    ];
  });

  it("opens at To learn with its jutsu first, whatever the filters say", async () => {
    await show({ isLoaded: false });
    await waitFor(() =>
      expect(listed()).toEqual([
        ["Your first jutsu", TUTORIAL_JUTSU_ID],
        ["To learn", "spark"],
      ]),
    );
    expect(marks()).toEqual([`tutorial-combat-action-${TUTORIAL_JUTSU_ID}`]);
    press("Genjutsu");
    await waitFor(() =>
      expect(listed()).toEqual([["Your first jutsu", TUTORIAL_JUTSU_ID]]),
    );
    press("Owned");
    expect(marks()).toEqual(["tutorial-jutsu-learn"]);
  });

  it("leads back from another jutsu, whose details cover its own", async () => {
    await show({ isLoaded: false });
    await waitFor(() => tile("Spark"));
    await open("Spark");
    expect(marks()).toContain("tutorial-jutsu-close");
    fireEvent.click(document.getElementById("tutorial-jutsu-close")!);
    expect(!!details("Spark")).toBe(false);
    await open("Sonic Slash");
    expect(marks()).not.toContain("tutorial-jutsu-close");
  });

  it("leads back to its own jutsu in Train when that is owned already", async () => {
    setWidth(NARROW);
    server.rows = [...server.rows, owned(TUTORIAL_JUTSU_ID, { name: "Sonic Slash" })];
    await showTrain();
    await open("Gale");
    expect(marks()).toContain("tutorial-jutsu-close");
  });

  it("holds other jutsu back and closes once its own is learned", async () => {
    await show({ isLoaded: false });
    await waitFor(() => tile("Spark"));
    const spark = await open("Spark");
    expect(within(spark).getByText("Learn Sonic Slash first")).toBeTruthy();
    expect(marks()).not.toContain("tutorial-traininggrounds-trainJutsu-proceed");
    await open("Sonic Slash");
    const learn = document.getElementById(
      "tutorial-traininggrounds-trainJutsu-proceed",
    )!;
    expect(learn.getAttribute("aria-label")).toStartWith("Learn, 1 min");
    complete.mockImplementation(async () => {
      step = undefined;
    });
    fireEvent.click(learn);
    await waitFor(() => expect(!!details("Sonic Slash")).toBe(false));
    expect(complete).toHaveBeenCalledWith("trainJutsu");
    // Back at the page's own list; the way to Train stands for the queue there.
    expect(marks()).toEqual(["tutorial-jutsu-queue"]);
    press("Train");
    expect(marks()).toEqual(["tutorial-jutsu-queue"]);
    expect(queueRow().id).toBe("tutorial-jutsu-queue");
  });

  it("keeps the focus on each control the lesson points at, which leads on", async () => {
    // The test DOM measures nothing.
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      () => new DOMRect(0, 0, 40, 40),
    );
    const ids = TUTORIAL_STEPS.find(({ id }) => id === TUTORIAL_JUTSU_PICK_STEP_ID)!
      .elementIds!;
    const pressFocused = async (id: string) => {
      const control = getFirstUsableHighlightElement(ids)!;
      expect(control?.id).toBe(id);
      focusSpotlightControl(control);
      await act(() => new Promise<void>((done) => setTimeout(done, 20)));
      expect((document.activeElement as HTMLElement).id).toBe(id);
      fireEvent.click(document.activeElement!);
    };
    setWidth(NARROW);
    await show({ isLoaded: false });
    await waitFor(() => tile("Spark"));
    press("Train");
    await pressFocused("tutorial-jutsu-learn");
    await waitFor(() => tile("Spark"));
    await open("Spark");
    // The dialog covers the list.
    await pressFocused("tutorial-jutsu-close");
    expect(!!details("Spark")).toBe(false);
    await pressFocused(`tutorial-combat-action-${TUTORIAL_JUTSU_ID}`);
    expect(!!details("Sonic Slash")).toBe(true);
    await pressFocused("tutorial-traininggrounds-trainJutsu-proceed");
    await waitFor(() => expect(complete).toHaveBeenCalledWith("trainJutsu"));
  });

  it("leads through both presses where its jutsu is owned already", async () => {
    server.rows = [...server.rows, owned(TUTORIAL_JUTSU_ID, { name: "Sonic Slash" })];
    await show();
    await open("Sonic Slash");
    const marked = () => {
      const found = document.querySelectorAll<HTMLButtonElement>(
        "#tutorial-traininggrounds-trainJutsu-proceed",
      );
      expect(found).toHaveLength(1);
      return found[0]!;
    };
    expect(marked().textContent).toBe("Train");
    fireEvent.click(marked());
    expect(marked().textContent).toBe("Start training");
    await waitFor(() => expect(marked().disabled).toBe(false));
    fireEvent.click(marked());
    await waitFor(() => expect(complete).toHaveBeenCalledWith("trainJutsu"));
  });
});

/** Sees everything it observes, and says so a moment later, as browsers do. */
class EndObserver {
  private timers = new Map<Element, ReturnType<typeof setTimeout>>();
  constructor(private report: (entries: { isIntersecting: boolean }[]) => void) {}
  observe(target: Element) {
    const tell = () => act(() => this.report([{ isIntersecting: true }]));
    this.timers.set(target, setTimeout(tell, 0));
  }
  unobserve(target: Element) {
    clearTimeout(this.timers.get(target));
    this.timers.delete(target);
  }
  disconnect() {
    for (const target of this.timers.keys()) this.unobserve(target);
  }
}

/** A jutsu of the catalogue that is not owned: "spark" is Spark. */
const learnable = (id: string, jutsu: Partial<Jutsu> = {}) => owned(id, jutsu).jutsu;

const wait = (jutsuId: string, level: number) => {
  const id = `wait-${ids++}`;
  const finishesAt = new Date(Date.now() + 3_600_000 * (ids + 1));
  return {
    id,
    jutsuId,
    name: jutsuId.charAt(0).toUpperCase() + jutsuId.slice(1),
    image: null,
    reservedRyo: 1000,
    level,
    durationSeconds: 3600,
    startsAt: new Date(finishesAt.getTime() - 3_600_000),
    finishesAt,
  };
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

/** The server has the next level of an owned jutsu in training. */
const run = (jutsuId: string, ms = 1_800_000) => {
  server.rows = server.rows.map((row) =>
    row.jutsuId === jutsuId
      ? {
          ...row,
          level: row.level + 1,
          trainingStartedAt: new Date(),
          finishTraining: new Date(Date.now() + ms),
        }
      : row,
  );
};

/** What the server does with an order: priced and queued by the shared rules. */
const startTraining = ({
  jutsuId,
  levels = 1,
}: RouterInputs["jutsu"]["startTraining"]) => {
  const jutsu =
    server.rows.find((row) => row.jutsuId === jutsuId)?.jutsu ??
    server.catalogue.flat().find((entry) => entry.id === jutsuId)!;
  const running = server.rows.find((row) => row.finishTraining);
  const row = server.rows.find((entry) => entry.jutsuId === jutsuId);
  const plan = planJutsuTraining({
    jutsu,
    user: server.user as never,
    students: [],
    storedLevel: row?.level,
    levels,
    capacity: server.capacity,
    activeFinish: running?.finishTraining,
    waiting: server.waiting,
  });
  const isLearned = !row;
  if (isLearned) {
    server.rows = [
      ...server.rows,
      { ...owned(jutsuId, { equipped: true }), jutsu, level: 0 },
    ];
    server.jutsuIds = [...server.jutsuIds, jutsuId];
  }
  if (!running) run(jutsuId);
  for (let index = running ? 0 : 1; index < levels; index++)
    server.waiting = [...server.waiting, wait(jutsuId, plan.fromLevel + index + 1)];
  server.user.money = (server.user.money as number) - plan.ryo;
  return {
    success: true,
    message: `You started training: ${jutsu.name}`,
    userPatch: { money: server.user.money },
    data: { money: server.user.money, questData: null },
    equip: isLearned
      ? { equipped: true, jutsuId, loadout: { id: "main", jutsuIds: server.jutsuIds } }
      : undefined,
  };
};

const cancelQueued = ({ queueId }: { queueId: string }) => {
  server.waiting = server.waiting.filter(({ id }) => id !== queueId);
  server.user.money = (server.user.money as number) + 1000;
  return {
    success: true,
    message: "Queued training cancelled, 1,000 ryo refunded",
    userDelta: { money: 1000 },
  };
};

const stopTraining = () => {
  server.rows = server.rows.map((row) =>
    row.finishTraining ? { ...row, level: row.level - 1, finishTraining: null } : row,
  );
  return { success: true, message: "You stopped training" };
};

const cost = (jutsuId: string, level: number) =>
  calcJutsuTrainCost(
    server.rows.find((row) => row.jutsuId === jutsuId)!.jutsu,
    level,
    server.user as never,
    [],
  );

let queries: Awaited<ReturnType<typeof show>>;
const money = () =>
  queries.getQueryData<{ userData: { money: number } }>(userKey)?.userData.money;

const showTrain = async () => {
  queries = await show();
  press("Train");
  await waitFor(() => expect(list().textContent).not.toContain("Loading jutsu"));
  await waitFor(() => expect(queueRow().getAttribute("aria-busy")).toBe("false"));
};
/** The page opened afresh, as after a reload. */
const again = async (user: Record<string, unknown> = {}) => {
  cleanup();
  Object.assign(server.user, user);
  await showTrain();
};
const showLearn = async ({ isOpen = false } = {}) => {
  if (!isOpen) queries = await show();
  press("To learn");
  await waitFor(() => expect(callsOf("jutsu.getAll").length).toBeGreaterThan(0));
  await waitFor(() => expect(list().textContent).not.toContain("Loading jutsu"));
};
const lastCatalogue = () => callsOf("jutsu.getAll").at(-1) as Record<string, unknown>;

const tile = (name: string) =>
  within(list()).getByRole("button", { name: new RegExp(`^${name}(,|$)`) });
const open = async (name: string) => {
  const other = document.querySelector<HTMLElement>("[data-jutsu-details]");
  if (other) press("Close", other);
  await waitFor(() => tile(name));
  fireEvent.click(tile(name));
  return details(name)!;
};
// The details are a dialog, which hides the page behind it from roles.
const queueRow = () =>
  screen.getByRole("region", { name: "Training queue", hidden: true });
const inQueue = (name: string | RegExp) =>
  within(queueRow()).getByRole("button", { name, hidden: true });
/** What the page tells of the last change. */
const news = () =>
  document.querySelector('[data-jutsu-window] :is([role=alert], p[aria-hidden="true"])')
    ?.textContent ?? "";
/** What an opened jutsu says of its training: the last level that is paid for, and when. */
const training = (panel: HTMLElement) =>
  within(panel).queryByText(/^(In|Waiting for) training, level/)?.parentElement
    ?.textContent ?? "";
const goal = (panel: HTMLElement) => training(panel).replace(/^.*, level /, "");
/** What the next level changes. */
const changes = (panel: HTMLElement) =>
  within(panel)
    .queryAllByText(/^(better|worse|cheaper|more):$/)
    .map((word) => word.parentElement!.textContent!.replace(/^[▲▼] /, ""));
const waitingNames = () =>
  crosses().map((cross) =>
    cross.getAttribute("aria-label")!.replace(/^Remove (.*, level \d+), .*$/, "$1"),
  );
const crosses = () => [
  ...queueRow().querySelectorAll<HTMLElement>("[data-jutsu-queue-remove]"),
];
const findTrainButton = () =>
  screen
    .getAllByRole<HTMLButtonElement>("button")
    .find((button) =>
      /^(Train|Learn)( to level \d+)?(,|$)/.test(button.ariaLabel ?? ""),
    );
const findLearnButton = (panel: HTMLElement) =>
  within(panel).getByRole<HTMLButtonElement>("button", { name: /^Learn, \d/ });
/** Where the opened jutsu stands among the others. */
const place = () =>
  document
    .querySelector("[data-jutsu-details] [aria-live]")
    ?.textContent?.replace(/^.*, /, "");
const trainButton = () => findTrainButton()!;
/** The one in the bar that opens over the other buttons of an owned jutsu. */
const startButton = () =>
  screen.getByRole<HTMLButtonElement>("button", { name: /^Start training/ });
/** What a lesson can point at, each once. */
const marks = () =>
  [...document.querySelectorAll('[id^="tutorial-"]')].map((element) => element.id);
