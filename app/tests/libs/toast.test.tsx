import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { toast as sonnerToast } from "sonner";
import * as client from "@/app/_trpc/client";
import { ToastAction } from "@/components/ui/toast";
import * as uiToast from "@/components/ui/use-toast";
import { CONFETTI_SFX_URL } from "@/drizzle/constants";
import * as lazyParsedHtml from "@/layout/LazyParsedHtml";
import { actionStatusMessage } from "@/libs/actionReadiness";
import * as audioPreferences from "@/libs/audioPreferences";
import { BLOODLINE_SWAP_HREF } from "@/libs/bloodline";
import { GAME_LAYOUT_FRAME_ATTRIBUTE } from "@/libs/gameLayouts";
import * as particleOverlay from "@/libs/particleOverlay";
import {
  REWARD_CHOICE_NO_DROPS_MESSAGE,
  REWARD_CHOICE_READY_MESSAGE,
} from "@/libs/rewardChoice";
import { showOverworldInteractionToast } from "@/libs/toast";
import * as audio from "@/utils/audio";
import { PostProcessedRewardSchema } from "@/validators/rewards";
import { deferred } from "../setup/deferred";
import {
  actualShowMutationToast,
  actualShowRewardToast,
  actualTriggerConfetti,
} from "../setup/preload";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";

type ActionProps = {
  altText: string;
  className: string;
  children: ReactElement<{ className: string }>;
  onClick: () => void;
};

const toastCalls = () => {
  const spy = uiToast.toast as unknown as ReturnType<typeof vi.fn>;
  return spy.mock.calls.map(([options]) => options as Record<string, unknown>);
};

beforeEach(() => {
  document.getElementById(particleOverlay.CONFETTI_OVERLAY_ID)?.remove();
  vi.spyOn(uiToast, "toast").mockImplementation(
    (() => "id") as unknown as typeof uiToast.toast,
  );
  vi.spyOn(particleOverlay, "ensureParticleOverlayCanvas").mockReturnValue(null);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("showMutationToast", () => {
  it("skips empty and OK messages", () => {
    actualShowMutationToast({ success: true, message: "OK" });
    actualShowMutationToast({ success: false, message: "" });
    expect(toastCalls()).toEqual([]);
  });

  it("keeps rejections while silencing a visible success", () => {
    actualShowMutationToast(
      { success: true, message: "Equipped" },
      { hideSuccess: true },
    );
    actualShowMutationToast(
      { success: false, message: "Equipment changed" },
      { hideSuccess: true },
    );
    expect(toastCalls()).toHaveLength(1);
    expect(toastCalls()[0]?.description).toBe("Equipment changed");
  });

  it("delivers committed recovery and consumed announcements even when the outcome is local", () => {
    actualShowMutationToast(
      {
        success: true,
        message: "Saved. You woke up.",
        actionNotice: "You woke up.",
        announcements: ["A new quest is available"],
      },
      { hideSuccess: true, hideError: true },
    );
    const calls = toastCalls();
    expect(calls).toHaveLength(2);
    expect(calls[0]?.description).toBe("You woke up.");
    expect(calls[1]?.title).toBe("Notification!");
    expect(JSON.stringify(calls)).not.toContain("Saved.");
  });

  it("leaves a locally displayed failure quiet without losing its recovery notice", () => {
    actualShowMutationToast(
      {
        success: false,
        message: "Invalid choice",
        actionNotice: "Hospital recovery completed.",
      },
      { hideError: true },
    );
    expect(toastCalls()).toHaveLength(1);
    expect(toastCalls()[0]?.description).toBe("Hospital recovery completed.");
    actualShowMutationToast(
      { success: false, message: "Invalid choice" },
      { hideError: true },
    );
    expect(toastCalls()).toHaveLength(1);
  });

  it("retains recovery and undo actions when the ordinary outcome is quiet", () => {
    actualShowMutationToast(
      { success: false, message: actionStatusMessage("HOSPITALIZED") },
      { hideError: true },
    );
    const hospitalAction = toastCalls()[0]?.action as ReactElement<{ altText: string }>;
    expect(hospitalAction.props.altText).toBe("Go to hospital");
    const undo = <ToastAction altText="Undo">Undo</ToastAction>;
    actualShowMutationToast(
      { success: true, message: "Deleted", action: undo },
      { hideSuccess: true },
    );
    expect(toastCalls()[1]?.action).toBe(undo);
  });

  it("confirms a success with a green check", () => {
    actualShowMutationToast({ success: true, message: "Saved", duration: 5 });
    const options = toastCalls()[0]!;
    expect(options).toMatchObject({
      title: "Success",
      description: "Saved",
      duration: 5,
      id: undefined,
      variant: "default",
    });
    const action = (options.action as ReactElement<ActionProps>).props;
    expect(action.altText).toBe("OK");
    expect(action.className).toBe("h-5 bg-green-600 md:h-10");
    expect(action.children.props.className).toBe(
      "my-4 h-4 w-4 text-white md:h-6 md:w-6",
    );
  });

  it("reports a failure with a red mark and no stable id of its own", () => {
    actualShowMutationToast({ success: false, message: "Nope" });
    const options = toastCalls()[0]!;
    expect(options).toMatchObject({
      title: "Error",
      description: "Nope",
      variant: "default",
    });
    const action = (options.action as ReactElement<ActionProps>).props;
    expect(action.className).toBe("h-5 bg-red-600 md:h-10");
  });

  it("prefers the caller's title, id, variant and action", () => {
    const action = <button type="button">Act</button>;
    for (const success of [true, false]) {
      actualShowMutationToast({
        success,
        message: "Custom",
        title: "Title",
        showTitleOnMobile: true,
        id: "stable",
        variant: "destructive",
        action: action as never,
      });
    }
    for (const options of toastCalls()) {
      expect(options).toMatchObject({
        title: "Title",
        classNames: { title: "block!" },
        id: "stable",
        variant: "destructive",
      });
      expect(options.action).toBe(action);
    }
  });
});

describe("showOverworldInteractionToast", () => {
  const receipt = {
    success: true,
    message: "Interaction complete",
    resolved: true,
    userQuest: {
      questId: "tide",
      quest: { name: "High tide", successDescription: "The tide turns." },
    },
  };
  it.each([true, false])(
    "shows a single confirmed ending, including an empty roll (item: %s)",
    (item) => {
      vi.spyOn(lazyParsedHtml, "LazyParsedHtml").mockImplementation(({ html }) => (
        <>{html}</>
      ));
      showOverworldInteractionToast({
        ...receipt,
        rewards: PostProcessedRewardSchema.parse({
          reward_items: item ? ["Cork"] : [],
        }),
        notifications: ["You earned a bow."],
        actionNotice: "Rested.",
      });
      expect(toastCalls()).toHaveLength(1);
      expect(toastCalls()[0]?.title).toBe("Finished: High tide");
      const markup = renderToStaticMarkup(toastCalls()[0]?.description as ReactElement);
      expect(markup).toContain("The tide turns.");
      expect(markup.match(/You earned a bow/g)).toHaveLength(1);
      expect(markup.match(/Rested/g)).toHaveLength(1);
      expect(markup.includes("Cork")).toBe(item);
      expect(markup.includes("Items:")).toBe(item);
      expect(markup).not.toContain("Interaction complete");
    },
  );

  it("keeps a partial receipt, reset and ordinary interaction quiet and reports interruption once", () => {
    showOverworldInteractionToast(receipt);
    showOverworldInteractionToast({ success: true, message: "" });
    showOverworldInteractionToast({
      ...receipt,
      resolved: false,
      rewards: PostProcessedRewardSchema.parse({}),
    });
    expect(toastCalls()).toHaveLength(0);
    showOverworldInteractionToast({ success: false, message: "Approach again." });
    expect(toastCalls()).toHaveLength(1);
    expect(toastCalls()[0]?.description).toBe("Approach again.");
  });
});

describe("showRewardToast", () => {
  const emptyRewards = PostProcessedRewardSchema.parse({});

  it("qualifies a pet award when the response only lists the offered XP", () => {
    actualShowRewardToast(
      [],
      { ...emptyRewards, reward_pet_experience: 300 },
      "Rewards",
    );
    const markup = renderToStaticMarkup(toastCalls()[0]?.description as ReactElement);
    expect(markup).toContain("300 pet XP");
    expect(markup).toContain("if your active companion was ready for battle");
  });

  const renderNotifications = (notifications: string[]) => {
    vi.spyOn(lazyParsedHtml, "LazyParsedHtml").mockImplementation(({ html }) => (
      <>{html}</>
    ));
    actualShowRewardToast(notifications, emptyRewards, "Finished: Loot Quest");
    return renderToStaticMarkup(toastCalls()[0]?.description as ReactElement);
  };

  it("shows a bloodline reward and refreshes swap details and an open history list", async () => {
    Object.assign(vi.spyOn(client, "api" as never), {
      bloodline: testApi.bloodline,
      useUtils: testApi.useUtils,
    });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { staleTime: Infinity } },
    });
    const history = getQueryKey(
      testApi.bloodline.getUserHistoricBloodlines,
      undefined,
      "query",
    );
    const initialHistory = deferred<string[]>();
    const refreshHistory = vi
      .fn(async () => ["Sands of Time"])
      .mockImplementationOnce(() => initialHistory.promise);
    const unsubscribe = new QueryObserver(queryClient, {
      queryKey: history,
      queryFn: refreshHistory,
    }).subscribe(() => {});
    const status = {
      isFree: false,
      isStaffFree: false,
      federalStatus: "NONE",
      serverTime: new Date("2026-01-01T00:00:00Z"),
      availableAt: null,
    };
    queryClient.setQueryData(
      getQueryKey(testApi.bloodline.getSwapInfo, undefined, "query"),
      status,
    );
    const remeasure = vi.spyOn(uiToast, "remeasureToast");
    const trpc = fakeTrpcClient(() => ({
      ...status,
      availableAt: new Date("2026-01-02T03:00:00Z"),
    }));
    actualShowRewardToast(
      [],
      { ...emptyRewards, reward_bloodlines: ["Sands of Time"] },
      "Used scroll",
    );
    const view = render(
      <TrpcTestProviders client={trpc} queryClient={queryClient}>
        {toastCalls()[0]?.description as ReactElement}
      </TrpcTestProviders>,
    );
    try {
      initialHistory.resolve([]);
      expect(view.getByText(/Sands of Time/)).toBeTruthy();
      expect(
        view.getByText("Adding a bloodline to history doesn't equip it."),
      ).toBeTruthy();
      expect(view.getByText("Open bloodline swap").getAttribute("href")).toBe(
        BLOODLINE_SWAP_HREF,
      );
      expect(await view.findByText(/in 1 day, 3 hours/)).toBeTruthy();
      expect(refreshHistory).toHaveBeenCalledTimes(2);
      expect(queryClient.getQueryData(history)).toEqual(["Sands of Time"]);
      expect(toastCalls()).toHaveLength(1);
      expect(toastCalls()[0]?.duration).toBe(15_000);
      expect(remeasure).toHaveBeenCalledTimes(1);
      expect(remeasure).toHaveBeenCalledWith(toastCalls()[0]?.id);
    } finally {
      view.unmount();
      unsubscribe();
      queryClient.clear();
    }
  });

  it("keeps a dismissed reward closed when its details finish loading", () => {
    const id = "dismissed-reward";
    sonnerToast("Used scroll", { id, description: <p>Reward</p> });
    sonnerToast.dismiss(id);
    uiToast.remeasureToast(id);
    expect(sonnerToast.getToasts().some((notice) => notice.id === id)).toBe(false);
  });

  it.each([true, false])(
    "shows a shared ending once and keeps the other objective messages (resolved: %p)",
    (resolved) => {
      vi.spyOn(lazyParsedHtml, "LazyParsedHtml").mockImplementation(({ html }) => (
        <>{html}</>
      ));
      const ending = "The watch gets a hot supper.";
      actualShowRewardToast(
        ["The ferry docks.", ending],
        emptyRewards,
        "Night watch",
        resolved,
        { successDescription: ending },
      );
      const markup = renderToStaticMarkup(toastCalls()[0]?.description as ReactElement);
      expect(markup).toContain("The ferry docks.");
      expect(markup.split(ending)).toHaveLength(2);
      expect(markup.includes("Quest Completed")).toBe(resolved);
      expect(markup.match(/Objective complete/g)).toHaveLength(resolved ? 1 : 2);
    },
  );

  it("groups a final receipt under one heading without hiding choices or distinct updates", () => {
    vi.spyOn(lazyParsedHtml, "LazyParsedHtml").mockImplementation(({ html }) => (
      <>{html}</>
    ));
    const updates = [
      REWARD_CHOICE_READY_MESSAGE,
      "The silk breaks.",
      "The courier is free.",
      "Energy reward: 100 (restored up to capacity).",
    ];
    actualShowRewardToast(updates, emptyRewards, "Finished", true, {
      successDescription: "You return home.",
    });
    const markup = renderToStaticMarkup(toastCalls()[0]?.description as ReactElement);
    expect(markup.match(/Objective complete/g)).toHaveLength(1);
    expect(markup.indexOf("Objective complete")).toBeGreaterThan(
      markup.indexOf(REWARD_CHOICE_READY_MESSAGE),
    );
    for (const line of [...updates, "You return home."]) {
      expect(markup.split(line)).toHaveLength(2);
    }
  });

  it.each([REWARD_CHOICE_NO_DROPS_MESSAGE, REWARD_CHOICE_READY_MESSAGE])(
    "renders reward-choice notice %p without an Objective complete heading",
    (notice) => {
      const markup = renderNotifications([notice]);
      expect(markup).toContain(notice);
      expect(markup).not.toContain("Objective complete");
      expect(toastCalls()[0]?.duration).toBeUndefined();
    },
  );

  it.each([0, 150])(
    "shows a failed quest without a victory or confetti (ryo: %p)",
    (money) => {
      vi.spyOn(lazyParsedHtml, "LazyParsedHtml").mockImplementation(({ html }) => (
        <>{html}</>
      ));
      actualShowRewardToast(
        ["The ferry leaves."],
        { ...emptyRewards, reward_money: money },
        "The case",
        false,
        { failed: true, successDescription: "The ferry returns." },
      );
      const markup = renderToStaticMarkup(toastCalls()[0]?.description as ReactElement);
      expect(markup).toContain("Quest failed");
      expect(markup).toContain("The ferry leaves.");
      expect(markup).not.toContain("Objective complete");
      expect(markup).not.toContain("The ferry returns.");
      expect(markup.includes("Money:")).toBe(money > 0);
      expect(particleOverlay.ensureParticleOverlayCanvas).not.toHaveBeenCalled();
    },
  );

  it("keeps the Objective complete heading for objective descriptions alongside reward-choice notices", () => {
    const markup = renderNotifications([
      "You defeated the bandit leader.",
      REWARD_CHOICE_NO_DROPS_MESSAGE,
    ]);
    expect(markup.match(/Objective complete/g)).toHaveLength(1);
    expect(markup).toContain("You defeated the bandit leader.");
    expect(markup).toContain(REWARD_CHOICE_NO_DROPS_MESSAGE);
  });
});

describe("World Centric feedback", () => {
  beforeEach(() => {
    document.documentElement.setAttribute(GAME_LAYOUT_FRAME_ATTRIBUTE, "sector");
  });
  afterEach(() => {
    document.documentElement.removeAttribute(GAME_LAYOUT_FRAME_ATTRIBUTE);
  });

  it("uses a compact receipt and leaves out the global dismissal action", () => {
    actualShowRewardToast(
      [],
      PostProcessedRewardSchema.parse({ reward_exp: 500, reward_money: 150 }),
      "Shrine Steps",
    );
    const notice = toastCalls()[0]!;
    expect(notice.title).toBe("Shrine Steps");
    expect(notice.action).toBeUndefined();
    const receipt = renderToStaticMarkup(notice.description as ReactElement);
    expect(receipt).toContain("+500 XP");
    expect(receipt).toContain("+150 ryo");
    expect(particleOverlay.ensureParticleOverlayCanvas).not.toHaveBeenCalled();
  });

  it("preserves recovery actions, stable ids and explicit reading times", () => {
    const action = <ToastAction altText="Retry">Retry</ToastAction>;
    actualShowMutationToast({
      success: false,
      message: "Failed to save.",
      id: "save",
      duration: 12000,
      action,
    });
    expect(toastCalls()[0]).toMatchObject({
      variant: "destructive",
      description: "Failed to save.",
      id: "save",
      duration: 12000,
      action,
    });
  });

  it("skips the level-up sound and particle canvas even with effects enabled", async () => {
    vi.spyOn(audioPreferences, "getAudioPreference").mockReturnValue(true);
    const play = vi
      .spyOn(audio, "playPreloadedAudio")
      .mockResolvedValue(undefined as never);
    await actualTriggerConfetti({ fanfare: true });
    expect(play).not.toHaveBeenCalled();
    expect(particleOverlay.ensureParticleOverlayCanvas).not.toHaveBeenCalled();
  });
});

describe("triggerConfetti", () => {
  const spyOnSound = () => {
    vi.spyOn(audio, "savedSfxVolume").mockReturnValue(0.5);
    vi.spyOn(audioPreferences, "getAudioPreference").mockReturnValue(true);
    return vi.spyOn(audio, "playPreloadedAudio").mockResolvedValue(undefined as never);
  };

  // The sound starts before the particles load; the test page has no canvas for them.
  it("plays the fanfare at 10% of the player's sound effect volume when asked", async () => {
    const play = spyOnSound();
    const pending = actualTriggerConfetti({ fanfare: true });
    expect(play).toHaveBeenCalledWith(CONFETTI_SFX_URL, expect.closeTo(0.05));
    await pending;
    expect(document.getElementById(particleOverlay.CONFETTI_OVERLAY_ID)).toBeNull();
  });

  it("celebrates silently otherwise", async () => {
    const play = spyOnSound();
    await actualTriggerConfetti();
    expect(play).not.toHaveBeenCalled();
    expect(document.getElementById(particleOverlay.CONFETTI_OVERLAY_ID)).toBeNull();
  });
});
