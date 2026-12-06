import { describe, expect, it, vi } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import type { UserPatch, UserUpdateOptions } from "@/deltas/profile";
import type {
  AchievementProgress,
  UserWithRelations,
} from "@/server/api/routers/profile";
import { prepareUserUpdate, updateUserCache } from "@/utils/userCache";

const key = [["profile", "getUser"], { type: "query" }];
const flows = [
  {
    file: "screens/points/StoreCheckout.tsx",
    procedure: "paypal.captureStoreOrder",
  },
];

/** Run production purchase callbacks against the shared revision-aware cache updater. */
const setup = (
  file: string,
  procedure: string,
  progress: AchievementProgress[],
  props: object = {},
) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const profile = {
    userData: {
      userId: "buyer",
      money: 100,
      reputationPoints: 0,
      reputationPointsTotal: 0,
      federalStatus: "NONE",
      userQuests: [],
      questData: [],
    } as unknown as NonNullable<UserWithRelations>,
    achievementProgress: progress,
  };
  client.setQueryData(key, profile);
  const getUser = vi.fn(async () => profile);
  const observer = new QueryObserver(client, {
    queryKey: key,
    queryFn: getUser,
    staleTime: Infinity,
  });
  const unsubscribe = observer.subscribe(() => {});
  const leaf = { invalidate: vi.fn(async () => undefined) };
  const utils = {
    profile: {
      getUser: { invalidate: () => client.invalidateQueries({ queryKey: key }) },
    },
    paypal: {
      getRecentRepsCount: leaf,
      getPaypalTransactions: leaf,
      getStoreBundles: leaf,
    },
    stripe: { getPayments: leaf, getPendingCheckouts: leaf, getSubscriptions: leaf },
    item: { getUserItems: leaf, getUserItemsWithVariants: leaf },
  };
  const updateUser = vi.fn((patch: UserPatch | undefined, options: UserUpdateOptions) =>
    updateUserCache(client, key, patch, options),
  );
  const showMutationToast = vi.fn();
  const source = readFileSync(join(import.meta.dirname, "../../src", file), "utf8");
  const call = source.indexOf(`api.${procedure}.useMutation(`);
  const indent = source
    .slice(source.lastIndexOf("\n", call) + 1, call)
    .match(/^\s*/)?.[0];
  const callbacks = source
    .slice(call)
    .match(new RegExp(`useMutation\\((\\{[\\s\\S]*?\\n${indent}\\})\\);`))?.[1];
  if (!callbacks) throw new Error(`${procedure} callbacks were not found in ${file}`);
  // Execute production callbacks so dropping response metadata cannot hide behind a manual merge.
  const options = new Function(
    "utils",
    "prepareUserUpdate",
    "updateUser",
    "showMutationToast",
    "setMessage",
    "setSessionId",
    "sendGTMEvent",
    "props",
    "refreshStoreDelivery",
    `return (${callbacks});`,
  )(
    utils,
    () => prepareUserUpdate(client, key),
    updateUser,
    showMutationToast,
    vi.fn(),
    vi.fn(),
    vi.fn(),
    props,
    leaf.invalidate,
  ) as {
    onMutate: () => number | undefined;
    onSuccess: (
      data: unknown,
      input: unknown,
      revision: number | undefined,
    ) => Promise<void>;
  };
  return {
    client,
    getUser,
    updateUser,
    options,
    profile,
    showMutationToast,
    value: () => client.getQueryData<typeof profile>(key),
    close: () => {
      unsubscribe();
      client.clear();
    },
  };
};

describe.each(flows)("$procedure purchase confirmation", ({ file, procedure }) => {
  it("delivers consumed feedback before awaiting canonical recovery", async () => {
    const test = setup(file, procedure, []);
    let finish!: () => void;
    test.updateUser.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          finish = () => resolve(false);
        }),
    );
    const announcements = ["Started new quest: Purchase Child Mission"];
    try {
      const pending = test.options.onSuccess(
        { success: true, message: "Delivered", announcements },
        undefined,
        undefined,
      );
      expect(test.showMutationToast).toHaveBeenCalledWith(
        expect.objectContaining({ announcements }),
        { hideSuccess: true, hideError: true },
      );
      finish();
      await pending;
      expect(test.showMutationToast).toHaveBeenCalledTimes(1);
    } finally {
      test.close();
    }
  });
  it("refetches the canonical profile after delivery when confirmation cannot supply a patch", async () => {
    const test = setup(file, procedure, []);
    try {
      await test.options.onSuccess(
        {
          success: true,
          message: "Delivered",
          userPatch: undefined,
          userDelta: undefined,
        },
        undefined,
        test.options.onMutate(),
      );
      expect(test.updateUser).toHaveBeenCalledTimes(1);
      expect(test.getUser).toHaveBeenCalledTimes(1);
    } finally {
      test.close();
    }
  });
  it.each([false, true])(
    "updates published achievement progress without a profile read (existing progress: %s)",
    async (hasProgress) => {
      const progress = {
        questId: "reputation-achievement",
        completed: 1,
      } as AchievementProgress;
      const test = setup(
        file,
        procedure,
        hasProgress ? [{ ...progress, completed: 0 }] : [],
      );
      const tracker = {
        id: progress.questId,
        goals: [{ id: "reputation-goal", value: 5, done: true }],
      };
      try {
        await test.options.onSuccess(
          {
            success: true,
            message: "Delivered",
            userPatch: {
              reputationPoints: 5,
              reputationPointsTotal: 5,
              questData: [tracker],
              userQuests: [],
            },
            userDelta: {},
            achievementProgress: [progress],
          },
          undefined,
          test.options.onMutate(),
        );
        expect(test.value()?.userData).toMatchObject({
          money: 100,
          reputationPoints: 5,
          reputationPointsTotal: 5,
          questData: [tracker],
          userQuests: [],
        });
        // Published achievements join their catalogue definition from this separate cache field.
        expect(test.value()?.achievementProgress).toEqual([progress]);
        expect(test.updateUser).toHaveBeenCalledTimes(1);
        expect(test.getUser).not.toHaveBeenCalled();
        expect(test.client.getQueryState(key)?.isInvalidated).toBe(false);
      } finally {
        test.close();
      }
    },
  );

  it("preserves progress when a narrow confirmation has no achievement metadata", async () => {
    const progress = [
      { questId: "reputation-achievement", completed: 0 } as AchievementProgress,
    ];
    const test = setup(file, procedure, progress);
    try {
      await test.options.onSuccess(
        {
          success: true,
          message: "Delivered",
          userPatch: { federalStatus: "GOLD" },
          userDelta: {},
        },
        undefined,
        test.options.onMutate(),
      );
      expect(test.value()?.userData.federalStatus).toBe("GOLD");
      expect(test.value()?.achievementProgress).toEqual(progress);
      expect(test.getUser).not.toHaveBeenCalled();
    } finally {
      test.close();
    }
  });
});

it("applies a newly delivered scalar purchase once without a profile read", async () => {
  const test = setup(
    "screens/points/StoreCheckout.tsx",
    "paypal.captureStoreOrder",
    [],
  );
  try {
    await test.options.onSuccess(
      {
        success: true,
        message: "Delivered",
        userPatch: {},
        userDelta: { money: 50, reputationPoints: 73, reputationPointsTotal: 73 },
      },
      undefined,
      test.options.onMutate(),
    );
    expect(test.value()?.userData).toMatchObject({
      money: 150,
      reputationPoints: 73,
      reputationPointsTotal: 73,
    });
    expect(test.getUser).not.toHaveBeenCalled();
  } finally {
    test.close();
  }
});

describe.each([
  { file: "layout/StripePayments.tsx", procedure: "stripe.resolveSession" },
  {
    file: "screens/points/PaypalShopScreen.tsx",
    procedure: "paypal.resolveTransaction",
  },
])("$procedure receipt recovery", ({ file, procedure }) => {
  it("reconciles provider outcomes with one canonical profile read", async () => {
    const test = setup(file, procedure, []);
    try {
      await test.options.onSuccess(
        { success: true, message: "Delivered" },
        undefined,
        undefined,
      );
      expect(test.getUser).toHaveBeenCalledTimes(1);
      expect(test.updateUser).not.toHaveBeenCalled();
    } finally {
      test.close();
    }
  });
});

it("reconciles partial transaction delivery after an unsuccessful lookup", async () => {
  const test = setup(
    "screens/points/PaypalShopScreen.tsx",
    "paypal.resolveTransaction",
    [],
  );
  try {
    await test.options.onSuccess(
      { success: false, message: "One receipt failed after another delivered" },
      undefined,
      undefined,
    );
    expect(test.getUser).toHaveBeenCalledTimes(1);
  } finally {
    test.close();
  }
});

describe("paypal.resolveSubscription receipt recovery", () => {
  it.each(["matching", "missing", "changed"] as const)(
    "keeps the buyer profile and revision for a confirmed gift with %s revision",
    async (baseline) => {
      const onSuccess = vi.fn();
      // The selected recipient can change while PayPal approval is open.
      const test = setup(
        "screens/points/PaypalShopScreen.tsx",
        "paypal.resolveSubscription",
        [],
        { userId: "buyer", buyerId: "buyer", onSuccess },
      );
      const revision = baseline === "missing" ? undefined : test.options.onMutate();
      if (baseline === "changed")
        test.client.setQueryData(key, {
          ...test.profile,
          userData: { ...test.profile.userData, money: 90 },
        });
      const before = test.value();
      const beforeRevision = prepareUserUpdate(test.client, key);
      try {
        await test.options.onSuccess(
          { success: true, message: "Subscription synchronized", userPatch: {} },
          undefined,
          revision,
        );
        expect(test.updateUser).toHaveBeenCalledTimes(1);
        expect(test.getUser).not.toHaveBeenCalled();
        expect(test.value()).toBe(before);
        expect(prepareUserUpdate(test.client, key)).toBe(beforeRevision);
        expect(onSuccess).toHaveBeenCalledTimes(1);
        expect(test.showMutationToast).toHaveBeenCalledTimes(1);
      } finally {
        test.close();
      }
    },
  );

  it.each([true, false])(
    "reconciles self coverage from canonical floors with a captured revision=%s",
    async (hasRevision) => {
      const onSuccess = vi.fn();
      const test = setup(
        "screens/points/PaypalShopScreen.tsx",
        "paypal.resolveSubscription",
        [],
        { userId: "other", buyerId: "buyer", onSuccess },
      );
      try {
        await test.options.onSuccess(
          { success: true, message: "Subscription synchronized", userPatch: undefined },
          undefined,
          hasRevision ? test.options.onMutate() : undefined,
        );
        expect(test.updateUser).toHaveBeenCalledTimes(1);
        expect(test.getUser).toHaveBeenCalledTimes(1);
        expect(onSuccess).toHaveBeenCalledTimes(1);
      } finally {
        test.close();
      }
    },
  );

  it("shows a rejected lookup without reconciling the profile or completing approval", async () => {
    const onSuccess = vi.fn();
    const test = setup(
      "screens/points/PaypalShopScreen.tsx",
      "paypal.resolveSubscription",
      [],
      { onSuccess },
    );
    try {
      const result = {
        success: false,
        message: "This subscription belongs to another account.",
      };
      await test.options.onSuccess(result, undefined, undefined);
      expect(test.showMutationToast).toHaveBeenCalledWith(result);
      expect(test.updateUser).not.toHaveBeenCalled();
      expect(test.getUser).not.toHaveBeenCalled();
      expect(onSuccess).not.toHaveBeenCalled();
    } finally {
      test.close();
    }
  });
});
