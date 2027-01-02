import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { cleanup, renderHook } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import * as tutorialHooks from "@/hooks/tutorial";
import * as questRewardCache from "@/hooks/useQuestRewardCacheUpdate";
import * as logbook from "@/layout/Logbook";
import * as rewardChoice from "@/layout/RewardChoice";
import * as gameLayouts from "@/libs/gameLayouts";
import * as toast from "@/libs/toast";
import { STARTER_QUEST_OBJECTIVES } from "@/libs/tutorial";
import { TUTORIAL_STEPS } from "@/libs/tutorialSteps";
import * as UserContext from "@/utils/UserContext";

type OnSuccess = (
  data: Record<string, unknown>,
  variables: { questId: string; nextObjectiveId?: string },
  context: { userRevision: number; quests: unknown },
) => Promise<void>;

const completeTutorialAction = vi.fn(async () => undefined);
let onSuccess: OnSuccess | undefined;
let onMutate: (input: { questId: string }) => typeof context;
let mutationOptions: { onSuccess: OnSuccess; onMutate: typeof onMutate };
const updateUser = vi.fn(async () => true);
const recoverQuestSupplies = vi.fn(async () => undefined);
const prepareQuestRewardUpdate = vi.fn(() => ({}));
const spies: { mockRestore: () => void }[] = [];

beforeEach(() => {
  completeTutorialAction.mockClear();
  updateUser.mockClear();
  recoverQuestSupplies.mockClear();
  prepareQuestRewardUpdate.mockClear();
  onSuccess = undefined;
  spies.push(
    Object.assign(vi.spyOn(client, "api" as never), {
      quests: {
        checkRewards: {
          useMutation: (options: typeof mutationOptions) => {
            mutationOptions = options;
            onSuccess = options.onSuccess;
            onMutate = options.onMutate;
            return { mutate: vi.fn(), isPending: false };
          },
        },
      },
    }) as never,
    vi.spyOn(tutorialHooks, "useTutorialStep").mockReturnValue({
      currentStep: { id: "dialog", relatedValue: "trials", advanceOn: "questDialog" },
      completeTutorialAction,
    } as never),
    vi.spyOn(UserContext, "useUserInfo").mockReturnValue({
      prepareUserUpdate: () => 1,
      updateUser,
    } as never),
    vi.spyOn(rewardChoice, "useOpenRewardChoice").mockReturnValue(vi.fn() as never),
    vi.spyOn(questRewardCache, "useQuestRewardCacheUpdate").mockReturnValue({
      prepareQuestRewardUpdate,
      recoverQuestSupplies,
      updateQuestRewards: vi.fn(async () => undefined),
    } as never),
    vi.spyOn(toast, "showMutationToast").mockImplementation(() => undefined as never),
  );
});

afterEach(() => {
  cleanup();
  for (const spy of spies.splice(0)) spy.mockRestore();
});

const answer = { questId: "trials", nextObjectiveId: "next" };
const context = { userRevision: 1, quests: {} };

it.each(["reply", "farm", "gathering", "automatic"] as const)(
  "preserves transport feedback and recovers a lost %s result",
  async (kind) => {
    const automatic = kind === "automatic";
    const quests = { farm: kind === "farm", gathering: kind === "gathering" };
    prepareQuestRewardUpdate.mockReturnValueOnce(quests);
    renderHook(() => logbook.useCheckRewards(automatic));
    const report = vi.fn();
    const cache = new QueryClient({
      defaultOptions: { mutations: { onError: report } },
    });
    try {
      const claim = cache.getMutationCache().build(cache, {
        ...mutationOptions,
        mutationFn: async () => {
          throw new Error("lost response");
        },
      });
      await expect(claim.execute(answer)).rejects.toThrow("lost response");
      expect(report).toHaveBeenCalledTimes(1);
      expect(claim.meta?.handlesTransportError).toBe(automatic);
      expect(updateUser).toHaveBeenCalledWith(undefined, { revision: 1 });
      expect(recoverQuestSupplies).toHaveBeenCalledWith(quests);
      expect(completeTutorialAction).not.toHaveBeenCalled();
    } finally {
      cache.clear();
    }
  },
);

it("keeps a dialog lesson on its step when the server refuses the answer", async () => {
  renderHook(() => logbook.useCheckRewards());
  expect(onSuccess).toBeDefined();
  await onSuccess?.(
    { success: false, message: "Must be awake to finish quests" },
    answer,
    context,
  );
  expect(completeTutorialAction).not.toHaveBeenCalled();
});

it.each([true, false])(
  "reconciles an accepted Logbook answer when recovery leaves progress unknown (applied=%s)",
  async (applied) => {
    renderHook(() => logbook.useCheckRewards());
    updateUser.mockResolvedValueOnce(applied);
    await onSuccess?.(
      { success: true, userRecovery: { userId: "actor" } },
      answer,
      context,
    );
    expect(updateUser).toHaveBeenCalledTimes(applied ? 1 : 2);
    if (!applied)
      expect(updateUser).toHaveBeenLastCalledWith(undefined, {
        revision: context.userRevision,
      });
  },
);

it("moves a dialog lesson on once the server accepts the answer", async () => {
  renderHook(() => logbook.useCheckRewards());
  await onSuccess?.({ success: true, message: "Answered" }, answer, context);
  expect(completeTutorialAction).toHaveBeenCalledTimes(1);
  expect(completeTutorialAction).toHaveBeenCalledWith("questDialog");
});

it("omits the arena summons once the player is answering the scout briefing", () => {
  const lessonStep = TUTORIAL_STEPS.find((step) => step.id === "mission-brief")!;
  vi.spyOn(tutorialHooks, "useTutorialStep").mockReturnValue({ lessonStep } as never);
  spies.push(vi.spyOn(gameLayouts, "isWorldFrame").mockReturnValue(true));
  renderHook(() => logbook.useCheckRewards());
  const questId = String(lessonStep.relatedValue);
  onMutate({ questId });
  expect(prepareQuestRewardUpdate).toHaveBeenCalledWith(
    questId,
    STARTER_QUEST_OBJECTIVES.arena,
  );
  onMutate({ questId: "another" });
  expect(prepareQuestRewardUpdate).toHaveBeenCalledWith("another", undefined);
});

it("keeps other notices when Lemu delivers the victory line in person", async () => {
  const receipt = vi
    .spyOn(toast, "showRewardToast")
    .mockImplementation(() => undefined as never);
  spies.push(receipt);
  renderHook(() => logbook.useCheckRewards());
  await onSuccess?.(
    {
      success: true,
      notifications: ["The smoke clears.", "Inventory full."],
      userQuest: { quest: { name: "Trials" } },
      rewards: { reward_experience: 500 },
    },
    { questId: "trials" },
    { ...context, quests: { spoken: "The smoke clears." } },
  );
  expect(receipt.mock.calls[0]?.[0]).toEqual(["Inventory full."]);
});

it("reports an accepted retry as a hint without celebrating a victory", async () => {
  spies.push(
    vi.spyOn(toast, "showRewardToast").mockImplementation(() => undefined as never),
  );
  renderHook(() => logbook.useCheckRewards());
  await onSuccess?.({ success: true, retryHint: "Look higher." }, answer, context);
  expect(toast.showMutationToast).toHaveBeenCalledWith(
    expect.objectContaining({ title: "Try again", message: "Look higher." }),
  );
  expect(toast.showRewardToast).not.toHaveBeenCalled();
  await onSuccess?.(
    { success: false, message: "Too late.", retryHint: "Look higher." },
    answer,
    context,
  );
  expect(toast.showMutationToast).toHaveBeenLastCalledWith({
    success: false,
    message: "Too late.",
  });
});
