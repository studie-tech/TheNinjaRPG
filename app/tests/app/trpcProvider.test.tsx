import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as clerk from "@clerk/nextjs";
import type { Clerk } from "@clerk/nextjs/types";
import * as Sentry from "@sentry/nextjs";
import {
  type MutationOptions,
  type QueryClient,
  QueryObserver,
  useQueryClient,
} from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import * as trpcClient from "@trpc/client";
import { type TRPCClient, TRPCClientError } from "@trpc/client";
import { createTRPCReact, getQueryKey } from "@trpc/react-query";
import { toast as sonnerToast } from "sonner";
import superjson from "superjson";
import type { AppRouter } from "@/api/root";
import * as clientModule from "@/app/_trpc/client";
import TrpcClientProvider from "@/app/_trpc/Provider";
import type { UserPatch, UserUpdateOptions } from "@/deltas/profile";
import * as native from "@/hooks/useNativeShell";
import { MetaTrackingConsent } from "@/layout/MetaTrackingConsent";
import { PRIVATE_SPAR_MESSAGE } from "@/libs/battlePrivacy";
import { BOTID_BLOCKED_MESSAGE, BOTID_RELOAD_REQUIRED_MESSAGE } from "@/libs/botid";
import { CONSENT_COOKIE, CONSENT_REVISION } from "@/libs/consentConfig";
import { QUERY_METRICS_HEADER } from "@/libs/queryTelemetry";
import * as toast from "@/libs/toast";
import {
  SESSION_CHANGED_MESSAGE,
  SESSION_EXPIRED_MESSAGE,
  TRPC_ANONYMOUS_HEADER,
} from "@/libs/trpcSession";
import { prepareUserUpdate, updateUserCache } from "@/utils/userCache";
import { shareUserCache } from "@/utils/userCacheSharing";
import { deferred } from "../setup/deferred";
import { actualShowMutationToast } from "../setup/preload";

const testApi = createTRPCReact<AppRouter>();
let queryClient: QueryClient;
const profileObservers: Array<() => void> = [];
const toastMessages = () =>
  sonnerToast
    .getToasts()
    .map((notice) => ("description" in notice ? notice.description : undefined));

const session = (id: string, getToken = async (): Promise<string | null> => id) =>
  ({ id, getToken }) as NonNullable<Clerk["session"]>;

/** Mount the real provider with independent hooks despite persistent module mocks. */
const mountProvider = (activeSession: Clerk["session"], children?: React.ReactNode) => {
  const auth = {
    session: activeSession,
    isSignedIn: Boolean(activeSession),
    addListener: () => () => {},
  };
  vi.spyOn(clerk, "useClerk").mockReturnValue(
    auth as unknown as ReturnType<typeof clerk.useClerk>,
  );
  // Other suites replace this shared module; use fresh tRPC context and client factories.
  Object.assign(vi.spyOn(clientModule, "api" as never), {
    Provider: testApi.Provider,
    createClient: testApi.createClient,
    profile: testApi.profile,
    forum: testApi.forum,
    meta: testApi.meta,
  });
  let trpc!: TRPCClient<AppRouter>;
  const Probe = () => {
    queryClient = useQueryClient();
    trpc = testApi.useUtils().client;
    return null;
  };
  const view = render(
    <TrpcClientProvider cdnCachedQueryPaths={[]}>
      <Probe />
      {children}
    </TrpcClientProvider>,
  );
  return { auth, trpc, unmount: view.unmount };
};

/** Exercise local mutation feedback through the provider's real dispatch lifecycle. */
const mountArenaMutation = (activeSession: NonNullable<Clerk["session"]>) => {
  let attack!: () => Promise<unknown>;
  const onSuccess = vi.fn();
  const onError = vi.fn((error: { message: string }) => {
    toast.showMutationToast({ success: false, message: error.message });
  });
  const ArenaChallenge = () => {
    const mutation = testApi.combat.startArenaBattle.useMutation({
      onSuccess,
      onError,
    });
    attack = () => mutation.mutateAsync({ aiId: "opponent", autoCombat: false });
    return null;
  };
  return {
    ...mountProvider(activeSession, <ArenaChallenge />),
    attack: () => attack(),
    onSuccess,
    onError,
  };
};

beforeEach(() => {
  sonnerToast.dismiss();
  // Restore the real helper even when another suite has installed a toast module mock.
  vi.spyOn(toast, "showMutationToast").mockImplementation(actualShowMutationToast);
});

afterEach(() => {
  cleanup();
  for (const unsubscribe of profileObservers.splice(0)) unsubscribe();
  queryClient?.clear();
  sonnerToast.dismiss();
  delete window.tnrConsent;
  // biome-ignore lint/suspicious/noDocumentCookie: reset the consent cookie consumed by the real component.
  document.cookie = `${CONSENT_COOKIE}=; Max-Age=0; path=/`;
  vi.restoreAllMocks();
});

it.each([false, true])(
  "synchronizes saved marketing consent while signed out without an error toast (granted: %s)",
  async (granted) => {
    const consentId = crypto.randomUUID();
    const decidedAt = new Date(Date.now() - 1000).toISOString();
    window.tnrConsent = { consent: { marketing: granted }, hasResponse: true };
    // biome-ignore lint/suspicious/noDocumentCookie: the stored consent cookie is the input under test.
    document.cookie = `${CONSENT_COOKIE}=${encodeURIComponent(
      JSON.stringify({
        consentId,
        revision: CONSENT_REVISION,
        categories: granted ? ["necessary", "marketing"] : ["necessary"],
        consentTimestamp: decidedAt,
      }),
    )}; path=/`;
    vi.spyOn(clerk, "useUser").mockReturnValue({
      isLoaded: true,
      isSignedIn: false,
      user: null,
    } as ReturnType<typeof clerk.useUser>);
    vi.spyOn(native, "useNativeShell").mockReturnValue(false);
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () =>
        Response.json([{ result: { data: superjson.serialize([]) } }]),
      );
    mountProvider(null, <MetaTrackingConsent pixelId="12345" />);

    await waitFor(() => {
      expect(queryClient.getMutationCache().getAll()[0]?.state.status).toBe("success");
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, request] = fetch.mock.calls[0]!;
    expect(String(url)).toContain("/api/trpc/meta.synchronizeConsent");
    expect(new Headers(request?.headers).get(TRPC_ANONYMOUS_HEADER)).toBe("1");
    expect(request?.body).toContain(consentId);
    expect(request?.body).toContain(`"granted":${granted}`);
    expect(toastMessages()).toEqual([]);
  },
);

it("rejects signed-out game mutations before dispatch or optimistic updates", async () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  const onMutate = vi.fn();
  const { trpc } = mountProvider(null);
  const mutation = queryClient.getMutationCache().build(queryClient, {
    mutationKey: [["home", "toggleSleep"]],
    mutationFn: () => trpc.home.toggleSleep.mutate(),
    onMutate,
  });
  await expect(mutation.execute(undefined)).rejects.toThrow(
    clientModule.SIGN_IN_REQUIRED_MUTATION_MESSAGE,
  );
  expect(fetch).not.toHaveBeenCalled();
  expect(onMutate).not.toHaveBeenCalled();
  expect(mutation.state.status).toBe("error");
  expect(toastMessages()).toEqual([clientModule.SIGN_IN_REQUIRED_MUTATION_MESSAGE]);
});

const recoveryFlows = [
  { file: "RaidBrowser.tsx", procedure: "raids.joinRaidQueue" },
  { file: "RaidBrowser.tsx", procedure: "raids.leaveRaidQueue" },
  { file: "RaidBrowser.tsx", procedure: "raids.startRaidBattle" },
  { file: "RaidBrowser.tsx", procedure: "raids.claimDamageReward" },
  { file: "RaidBrowser.tsx", procedure: "raids.readyToQueue" },
  { file: "Bloodline.tsx", procedure: "bloodline.purchaseBloodline" },
  { file: "Bloodline.tsx", procedure: "bloodline.removeBloodline" },
  { file: "Bloodline.tsx", procedure: "bloodline.roll" },
];

/** Capture production callbacks on the real Provider client to verify recovery feedback. */
const profileRecoveryCallbacks = ({
  file,
  procedure,
}: (typeof recoveryFlows)[number]) => {
  mountProvider(session("a"));
  const key = getQueryKey(testApi.profile.getUser, undefined, "query");
  const initial = {
    userData: { userId: "player", status: "AWAKE", reputationPoints: 30, money: 100 },
    achievementProgress: [{ questId: "preserved" }],
  };
  const authoritative = { ...initial, userData: { ...initial.userData, money: 120 } };
  queryClient.setQueryData(key, initial);
  const read = vi.fn(async () => authoritative);
  const observer = new QueryObserver(queryClient, {
    queryKey: key,
    queryFn: read,
    staleTime: Infinity,
  });
  profileObservers.push(observer.subscribe(() => {}));
  const invalidate = vi.fn(async () => undefined);
  const invalidateBloodright = vi.fn(async () => undefined);
  const utils = {
    bloodright: { get: { invalidate: invalidateBloodright } },
    profile: {
      getUser: {
        invalidate: () => queryClient.invalidateQueries({ queryKey: key, exact: true }),
      },
      getDashboard: { invalidate },
    },
    raids: Object.fromEntries(
      ["getUserRaidQueue", "getActiveRaidTeams", "getRaidDetails"].map((name) => [
        name,
        { invalidate },
      ]),
    ),
  };
  const updateUser = vi.fn((patch: UserPatch | undefined, options: UserUpdateOptions) =>
    updateUserCache(queryClient, key, patch, options),
  );
  const closeModal = vi.fn();
  const source = readFileSync(
    join(import.meta.dirname, "../../src/layout", file),
    "utf8",
  );
  const call = source.indexOf(`api.${procedure}.useMutation(`);
  const indent = source
    .slice(source.lastIndexOf("\n", call) + 1, call)
    .match(/^\s*/)?.[0];
  const callbacks = source
    .slice(call)
    .match(new RegExp(`useMutation\\((\\{[\\s\\S]*?\\n${indent}\\})\\);`))?.[1];
  if (!callbacks) throw new Error(`${procedure} callbacks were not found`);
  const recover =
    file === "RaidBrowser.tsx"
      ? source.match(/const recoverUser = [\s\S]*?\n {2}};/)?.[0]
      : "";
  // Run the production callback options and shared recovery with the real provider defaults.
  const transpiler = new (require("bun").Transpiler)({ loader: "ts" }) as {
    transformSync(source: string): string;
  };
  const factory = transpiler.transformSync(
    `function getOptions() { ${recover}\nreturn (${callbacks}); }`,
  );
  const options = new Function(
    "util",
    "utils",
    "prepareUserUpdate",
    "updateUser",
    "showMutationToast",
    "showRewardToast",
    "setIsOpen",
    "setIsReadyToQueue",
    "props",
    `${factory}\nreturn getOptions();`,
  )(
    utils,
    utils,
    () => prepareUserUpdate(queryClient, key),
    updateUser,
    toast.showMutationToast,
    vi.fn(),
    closeModal,
    vi.fn(),
    { refetch: vi.fn() },
  ) as MutationOptions<unknown, Error, void, number | undefined>;
  return {
    key,
    initial,
    authoritative,
    read,
    options,
    closeModal,
    invalidateBloodright,
  };
};

for (const flow of recoveryFlows) {
  it.each(["rate limit", "lost response"])(
    `${flow.procedure} preserves default feedback and profile recovery after %s`,
    async (failure) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const test = profileRecoveryCallbacks(flow);
      const error =
        failure === "rate limit"
          ? TRPCClientError.from({
              error: {
                message: "Please wait before trying again.",
                code: -32029,
                data: { code: "TOO_MANY_REQUESTS" },
              },
            })
          : TRPCClientError.from(fetchFailure());
      let finishRead!: () => void;
      test.read.mockImplementation(
        () =>
          new Promise((resolve) => {
            finishRead = () => resolve(test.authoritative);
          }),
      );
      const mutation = queryClient.getMutationCache().build(queryClient, {
        ...test.options,
        mutationKey: [flow.procedure.split(".")],
        mutationFn: async () => {
          throw error;
        },
      });
      const result = mutation.execute(undefined).catch((cause) => cause);
      await waitFor(() => expect(test.read).toHaveBeenCalledTimes(1));
      expect(toastMessages()).toEqual([
        failure === "rate limit"
          ? error.message
          : "Could not confirm whether this action completed. Refresh the page to check the result before trying again.",
      ]);
      expect(mutation.state.status).toBe("pending");
      finishRead();
      expect(await result).toBe(error);
      expect(mutation.state.status).toBe("error");
      expect(queryClient.isMutating()).toBe(0);
      expect(queryClient.getQueryData(test.key)).toEqual(test.authoritative);
      expect(test.invalidateBloodright).not.toHaveBeenCalled();
      if (flow.procedure === "bloodline.purchaseBloodline") {
        expect(test.closeModal).toHaveBeenCalledWith(false);
      }
    },
  );

  it(`${flow.procedure} keeps a confirmed patch local without error recovery`, async () => {
    const test = profileRecoveryCallbacks(flow);
    const mutation = queryClient.getMutationCache().build(queryClient, {
      ...test.options,
      mutationKey: [flow.procedure.split(".")],
      mutationFn: async () => ({
        success: true,
        message: "Updated",
        userPatch: { reputationPoints: 20 },
        userDelta: {},
      }),
    });
    await mutation.execute(undefined);
    await waitFor(() =>
      expect(queryClient.getQueryData(test.key)).toMatchObject({
        userData: { reputationPoints: 20, money: 100 },
      }),
    );
    expect(test.read).not.toHaveBeenCalled();
    expect(mutation.state.status).toBe("success");
    expect(test.invalidateBloodright).toHaveBeenCalledTimes(
      flow.procedure.startsWith("bloodline.") ? 1 : 0,
    );
    expect(toastMessages()).toEqual(
      ["raids.claimDamageReward", "raids.readyToQueue", "bloodline.roll"].includes(
        flow.procedure,
      )
        ? ["Updated"]
        : [],
    );
  });
}

it.each([BOTID_BLOCKED_MESSAGE, BOTID_RELOAD_REQUIRED_MESSAGE])(
  "retains the provider reload action during profile recovery: %s",
  async (message) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const test = profileRecoveryCallbacks(recoveryFlows[0]!);
    const mutation = queryClient.getMutationCache().build(queryClient, {
      ...test.options,
      mutationFn: async () => {
        throw TRPCClientError.from({
          error: {
            message,
            code: -32003,
            data: {
              code:
                message === BOTID_BLOCKED_MESSAGE ? "FORBIDDEN" : "PRECONDITION_FAILED",
            },
          },
        });
      },
    });
    await expect(mutation.execute(undefined)).rejects.toThrow(message);
    expect(test.read).toHaveBeenCalledTimes(1);
    expect(toastMessages()).toEqual([message]);
    expect(toast.showMutationToast).toHaveBeenCalledWith(
      expect.objectContaining({
        action: expect.objectContaining({
          props: expect.objectContaining({ altText: "Reload the page" }),
        }),
      }),
    );
  },
);

it.each([false, true])(
  "refreshes a staff forum seed only if the first profile differs (player view: %s)",
  async (playsAsPlayer) => {
    mountProvider(session("a"));
    const load = vi.fn(async () => ({ playsAsPlayer, canManage: !playsAsPlayer }));
    const context = new QueryObserver(queryClient, {
      queryKey: getQueryKey(testApi.forum.getContext, undefined, "query"),
      initialData: { playsAsPlayer: false, canManage: true },
      queryFn: load,
    });
    profileObservers.push(context.subscribe(() => {}));
    const readProfile = () =>
      queryClient.fetchQuery({
        queryKey: getQueryKey(testApi.profile.getUser, undefined, "query"),
        staleTime: 0,
        queryFn: async () => ({
          userData: { userId: "staff", role: "MODERATOR", playsAsPlayer },
        }),
      });
    await readProfile();
    expect(load).toHaveBeenCalledTimes(playsAsPlayer ? 1 : 0);
    await readProfile();
    expect(load).toHaveBeenCalledTimes(playsAsPlayer ? 1 : 0);
    expect(context.getCurrentResult().data?.canManage).toBe(!playsAsPlayer);
  },
);

it("clears staff data when a profile read discovers a view switch in another tab", async () => {
  mountProvider(session("a"));
  const profile = getQueryKey(testApi.profile.getUser, undefined, "query");
  const auctions = testApi.auction.getAuctionListings;
  const folders = testApi.skillTree.getAllFolders;
  const filteredKeys = [
    getQueryKey(testApi.anbu.getAll, { villageId: "away" }, "query"),
    getQueryKey(testApi.anbu.getRequests, { squadId: "squad" }, "query"),
    getQueryKey(auctions, { listingType: "AUCTION" }, "infinite"),
    getQueryKey(testApi.blackmarket.getRyoOffers, { audience: "Directed" }, "infinite"),
    getQueryKey(folders, { includeHidden: true }, "query"),
    getQueryKey(testApi.forum.getContext, undefined, "query"),
    getQueryKey(testApi.forum.getThreads, { boardId: "forum" }, "infinite"),
    getQueryKey(testApi.ai.getAiRelations, { aiId: "ai" }, "query"),
    getQueryKey(testApi.item.getItemRelations, { itemId: "item" }, "query"),
    getQueryKey(testApi.jutsu.getJutsuRelations, { jutsuId: "jutsu" }, "query"),
    getQueryKey(testApi.bloodright.catalog, {}, "query"),
    getQueryKey(testApi.bloodright.get, undefined, "query"),
    getQueryKey(testApi.coop.quest.overview, undefined, "query"),
    getQueryKey(testApi.profile.getPublicUser, { userId: "other" }, "query"),
    getQueryKey(testApi.item.getEvolutions, { itemId: "item" }, "query"),
    getQueryKey(testApi.jutsu.getEvolutions, { jutsuId: "jutsu" }, "query"),
    getQueryKey(testApi.quests.allianceBuilding, { villageId: "home" }, "query"),
    getQueryKey(testApi.quests.getPetTask, { petId: "pet" }, "query"),
    getQueryKey(testApi.quests.missionHall, { villageId: "home", level: 1 }, "query"),
    getQueryKey(
      testApi.quests.specificQuests,
      { questType: "starter", level: 1 },
      "query",
    ),
    getQueryKey(testApi.travel.getSectorData, { sector: 1 }, "query"),
  ];
  const queue = getQueryKey(
    testApi.forum.administration,
    { query: "", reviewPage: 0 },
    "query",
  );
  const readProfile = (playsAsPlayer: boolean) =>
    queryClient.fetchQuery({
      queryKey: profile,
      staleTime: 0,
      queryFn: async () => ({
        userData: { userId: "staff", villageId: "home", playsAsPlayer },
      }),
    });
  const result = deferred<{ name: string }>();
  const load = vi.fn(() => result.promise);
  const observe = (
    queryKey: readonly unknown[],
    initialData: {
      name: string;
      hidden?: boolean;
      folder?: { hidden: boolean };
      villageId?: string;
    },
  ) => {
    const observer = new QueryObserver(queryClient, {
      queryKey,
      initialData,
      queryFn: load,
    });
    profileObservers.push(observer.subscribe(() => {}));
    return observer;
  };
  const unaffected = [
    getQueryKey(auctions, { onlyMine: true }, "infinite"),
    getQueryKey(auctions, { onlyBidOn: true }, "infinite"),
    getQueryKey(folders, { includeHidden: false }, "query"),
    getQueryKey(folders, undefined, "query"),
  ].map((key) => observe(key, { name: "shared" }));
  const ownProfile = observe(
    getQueryKey(testApi.profile.getPublicUser, { userId: "staff" }, "query"),
    { name: "equipped jutsu" },
  );
  const editors = [
    observe(getQueryKey(testApi.anbu.getAll, { villageId: "home" }, "query"), {
      name: "editing",
    }),
    observe(getQueryKey(testApi.anbu.get, { id: "squad" }, "query"), {
      name: "editing",
      villageId: "home",
    }),
    observe(getQueryKey(testApi.quests.get, { id: "quest" }, "query"), {
      name: "editing",
    }),
    observe(getQueryKey(testApi.skillTree.get, { id: "skill" }, "query"), {
      name: "editing",
      hidden: false,
    }),
  ];
  const observers = [
    ...filteredKeys.map((key) => observe(key, { name: "staff" })),
    observe(getQueryKey(testApi.anbu.get, { id: "other" }, "query"), {
      name: "staff",
      villageId: "away",
    }),
    observe(getQueryKey(testApi.skillTree.get, { id: "hidden" }, "query"), {
      name: "staff",
      hidden: false,
      folder: { hidden: true },
    }),
  ];
  queryClient.setQueryData(queue, ["staff review"]);
  await readProfile(false);
  await readProfile(false);
  expect(load).not.toHaveBeenCalled();
  expect(queryClient.getQueryData(queue)).toEqual(["staff review"]);
  await readProfile(true);
  for (const observer of unaffected)
    expect(observer.getCurrentResult().data?.name).toBe("shared");
  expect(ownProfile.getCurrentResult().data?.name).toBe("equipped jutsu");
  expect(load).toHaveBeenCalledTimes(observers.length + editors.length);
  for (const observer of observers)
    expect(observer.getCurrentResult().data).toBeUndefined();
  expect(queryClient.getQueryData(queue)).toBeUndefined();
  for (const editor of editors)
    expect(editor.getCurrentResult().data?.name).toBe("editing");
  result.resolve({ name: "public" });
  await waitFor(() => {
    for (const observer of [...observers, ...editors])
      expect(observer.getCurrentResult().data?.name).toBe("public");
  });
  // The local switch patches the profile before its own awaited invalidation.
  queryClient.setQueryData(profile, {
    userData: { userId: "staff", playsAsPlayer: false },
  });
  await readProfile(false);
  expect(load).toHaveBeenCalledTimes(observers.length + editors.length);
});

it("shares equal Dates across every query, including imperative reads", async () => {
  mountProvider(session("a"));
  const key = getQueryKey(testApi.profile.getUser, undefined, "query");
  expect(queryClient.defaultQueryOptions({ queryKey: key }).structuralSharing).toBe(
    shareUserCache,
  );
  const dashboardKey = getQueryKey(testApi.profile.getDashboard, undefined, "query");
  expect(
    queryClient.defaultQueryOptions({ queryKey: dashboardKey }).structuralSharing,
  ).toBe(shareUserCache);
  const dashboard = { rows: [{ createdAt: new Date(2000) }] };
  queryClient.setQueryData(dashboardKey, dashboard);
  await queryClient.fetchQuery({
    queryKey: dashboardKey,
    staleTime: 0,
    queryFn: async () => structuredClone(dashboard),
  });
  expect(queryClient.getQueryData(dashboardKey)).toBe(dashboard);
  const initial = {
    userData: { updatedAt: new Date(1000) },
    achievementProgress: [{ startedAt: new Date(1000) }],
  };
  queryClient.setQueryData(key, initial);
  await queryClient.fetchQuery({
    queryKey: key,
    staleTime: 0,
    queryFn: async () => structuredClone(initial),
  });
  expect(queryClient.getQueryData(key)).toBe(initial);
});

it("leaves a same-session mutation successful", async () => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    Response.json([{ result: { data: superjson.serialize({ success: true }) } }]),
  );
  const { attack, onSuccess, onError } = mountArenaMutation(session("a"));
  await act(async () => {
    await expect(attack()).resolves.toEqual({ success: true });
  });
  expect(queryClient.isMutating()).toBe(0);
  expect(onSuccess).toHaveBeenCalledTimes(1);
  expect(onError).not.toHaveBeenCalled();
  expect(toastMessages()).toEqual([]);
});

it("sends captured profile causes through the provider without replacing session headers", async () => {
  const requests: Headers[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    requests.push(new Headers(init?.headers));
    return Response.json([
      { result: { data: superjson.serialize({ userData: { money: 100 } }) } },
    ]);
  });
  let refresh!: () => Promise<void>;
  const Player = () => {
    testApi.profile.getUser.useQuery(undefined, { retry: false });
    const utils = testApi.useUtils();
    refresh = () => utils.profile.getUser.invalidate();
    return null;
  };
  mountProvider(session("a"), <Player />);
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  await act(async () => {
    await refresh();
  });
  expect(
    requests.map(
      (headers) =>
        JSON.parse(headers.get(QUERY_METRICS_HEADER)!)["profile.getUser"].trigger,
    ),
  ).toEqual(["initial", "invalidation"]);
  expect(requests.every((headers) => headers.get("Authorization") === "Bearer a")).toBe(
    true,
  );
});

it("coalesces a retired account's late batch while every query and mutation settles as failed", async () => {
  const releases = holdBatchedFetch({ success: true, newStatus: "ASLEEP" });
  const { auth, trpc } = mountProvider(session("a"));
  const queries = [
    () => trpc.war.getWarPointClaims.query(),
    () => trpc.war.getWarCampNotices.query(),
    () => trpc.profile.getDashboard.query(),
    () => trpc.bank.getPendingInterest.query(),
    () => trpc.gameAsset.getSceneAssets.query({ assetIds: [] }),
  ];
  const pendingQueries = queries.map((queryFn, i) =>
    queryClient.fetchQuery({
      queryKey: ["late", i],
      queryFn: queryFn as () => Promise<unknown>,
      retry: false,
    }),
  );
  const onSuccess = vi.fn();
  const mutation = queryClient.getMutationCache().build(queryClient, {
    mutationKey: [["home", "toggleSleep"]],
    mutationFn: () => trpc.home.toggleSleep.mutate(),
    onSuccess,
  });
  const settled = Promise.allSettled([...pendingQueries, mutation.execute(undefined)]);
  await waitFor(() => expect(releases).toHaveLength(2));
  expect(queryClient.isFetching()).toBe(5);
  expect(mutation.state.status).toBe("pending");
  auth.session = session("b");
  for (const release of releases) release();
  const results = await settled;
  expect(results).toHaveLength(6);
  for (const result of results) {
    expect(result.status).toBe("rejected");
    if (result.status === "rejected")
      expect(result.reason.message).toBe(SESSION_CHANGED_MESSAGE);
  }
  expect(queryClient.isFetching()).toBe(0);
  for (const query of queryClient.getQueryCache().getAll()) {
    expect(query.state).toMatchObject({
      status: "error",
      fetchStatus: "idle",
      data: undefined,
    });
  }
  expect(mutation.state.status).toBe("error");
  expect(onSuccess).not.toHaveBeenCalled();
  expect(toastMessages()).toEqual([SESSION_CHANGED_MESSAGE]);
});

it("coalesces expired-session failures before dispatch", async () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  const { trpc } = mountProvider(session("a", async () => null));
  const results = await Promise.allSettled(
    Array.from({ length: 5 }, (_, i) =>
      queryClient.fetchQuery({
        queryKey: ["expired", i],
        queryFn: () => trpc.profile.getUser.query(),
        retry: false,
      }),
    ),
  );
  expect(results.every((result) => result.status === "rejected")).toBe(true);
  expect(fetch).not.toHaveBeenCalled();
  expect(queryClient.isFetching()).toBe(0);
  expect(toastMessages()).toEqual([SESSION_EXPIRED_MESSAGE]);
});

it("coalesces a local mutation error after unmount with a retired account's late query batch", async () => {
  const releases = holdBatchedFetch({ success: true, battleId: "battle-a" });
  const { auth, trpc, unmount, attack, onSuccess, onError } = mountArenaMutation(
    session("a"),
  );
  let settled!: Promise<PromiseSettledResult<unknown>[]>;
  act(() => {
    settled = Promise.allSettled([
      queryClient.fetchQuery({
        queryKey: ["late-local", "dashboard"],
        queryFn: () => trpc.profile.getDashboard.query(),
        retry: false,
      }),
      queryClient.fetchQuery({
        queryKey: ["late-local", "notices"],
        queryFn: () => trpc.war.getWarCampNotices.query(),
        retry: false,
      }),
      attack(),
    ]);
  });
  await waitFor(() => expect(releases).toHaveLength(2));
  auth.session = session("b");
  unmount();
  for (const release of releases) release();
  const results = await settled;
  expect(results.map((result) => result.status)).toEqual([
    "rejected",
    "rejected",
    "rejected",
  ]);
  for (const result of results) {
    if (result.status === "rejected")
      expect(result.reason.message).toBe(SESSION_CHANGED_MESSAGE);
  }
  expect(queryClient.isFetching()).toBe(0);
  expect(queryClient.getMutationCache().getAll()[0]?.state.status).toBe("error");
  expect(onSuccess).not.toHaveBeenCalled();
  expect(onError).toHaveBeenCalledTimes(1);
  expect(toastMessages()).toEqual([SESSION_CHANGED_MESSAGE]);
});

it("coalesces expired-session notices from a query and a local mutation handler", async () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  const { trpc, attack, onSuccess, onError } = mountArenaMutation(
    session("a", async () => null),
  );
  let results!: PromiseSettledResult<unknown>[];
  await act(async () => {
    results = await Promise.allSettled([
      queryClient.fetchQuery({
        queryKey: ["expired-local"],
        queryFn: () => trpc.profile.getUser.query(),
        retry: false,
      }),
      attack(),
    ]);
  });
  expect(results.map((result) => result.status)).toEqual(["rejected", "rejected"]);
  expect(fetch).not.toHaveBeenCalled();
  expect(queryClient.isFetching()).toBe(0);
  expect(queryClient.getMutationCache().getAll()[0]?.state.status).toBe("error");
  expect(onSuccess).not.toHaveBeenCalled();
  expect(onError).toHaveBeenCalledTimes(1);
  expect(toastMessages()).toEqual([SESSION_EXPIRED_MESSAGE]);
});

it.each([SESSION_CHANGED_MESSAGE, SESSION_EXPIRED_MESSAGE])(
  "preserves explicit toast IDs for %s",
  (message) => {
    for (const id of ["first-session-notice", "second-session-notice"]) {
      toast.showMutationToast({ success: false, message, id });
    }
    expect(sonnerToast.getToasts().map((notice) => notice.id)).toEqual([
      "first-session-notice",
      "second-session-notice",
    ]);
  },
);

it("keeps success messages and ReactNode error messages as separate notices", () => {
  const message = <span>{SESSION_CHANGED_MESSAGE}</span>;
  for (let i = 0; i < 2; i++) {
    toast.showMutationToast({ success: true, message: SESSION_CHANGED_MESSAGE });
    toast.showMutationToast({ success: false, message });
  }
  expect(toastMessages()).toEqual([
    SESSION_CHANGED_MESSAGE,
    message,
    SESSION_CHANGED_MESSAGE,
    message,
  ]);
});

it("keeps ordinary action failures as separate notices", async () => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    Response.json([
      {
        error: superjson.serialize({
          message: "Please wait before trying again.",
          code: -32029,
          data: { code: "TOO_MANY_REQUESTS" },
        }),
      },
    ]),
  );
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { trpc } = mountProvider(session("a"));
  for (let i = 0; i < 2; i++) {
    const mutation = queryClient.getMutationCache().build(queryClient, {
      mutationKey: [["home", "toggleSleep"]],
      mutationFn: () => trpc.home.toggleSleep.mutate(),
    });
    await expect(mutation.execute(undefined)).rejects.toThrow(
      "Please wait before trying again.",
    );
    expect(mutation.state.status).toBe("error");
  }
  expect(toastMessages()).toEqual([
    "Please wait before trying again.",
    "Please wait before trying again.",
  ]);
});

it("does not retry a rate-limited query back into the same limiter window", async () => {
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    Response.json([
      {
        error: superjson.serialize({
          message:
            "Too many requests for this page. Please wait a moment and try again.",
          code: -32029,
          data: { code: "TOO_MANY_REQUESTS" },
        }),
      },
    ]),
  );
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { trpc } = mountProvider(session("a"));
  // Observers carry the provider's retry default; imperative reads never retry.
  const observer = new QueryObserver(queryClient, {
    queryKey: getQueryKey(testApi.misc.getSetting, { name: "x" }, "query"),
    queryFn: () => trpc.misc.getSetting.query({ name: "x" }),
    retryDelay: 0,
  });
  await new Promise<void>((resolve) => {
    const unsubscribe = observer.subscribe((result) => {
      if (result.status !== "error") return;
      unsubscribe();
      resolve();
    });
  });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it.each([
  [true, []],
  [false, [PRIVATE_SPAR_MESSAGE]],
])(
  "leaves a private battle's refusal to a screen that explains it (explains: %s)",
  async (explains, expected) => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json([
        {
          error: superjson.serialize({
            message: PRIVATE_SPAR_MESSAGE,
            code: -32001,
            data: { code: "UNAUTHORIZED" },
          }),
        },
      ]),
    );
    vi.spyOn(console, "error").mockImplementation(() => {});
    const capture = vi.spyOn(Sentry, "captureException");
    const { trpc } = mountProvider(session("a"));
    const observer = new QueryObserver(queryClient, {
      queryKey: getQueryKey(
        testApi.combat.getBattleReplay,
        { battleId: "private" },
        "query",
      ),
      queryFn: () => trpc.combat.getBattleReplay.query({ battleId: "private" }),
      meta: explains ? { explainsPrivateBattle: true } : undefined,
    });
    await new Promise<void>((resolve) => {
      const unsubscribe = observer.subscribe((result) => {
        if (result.status !== "error") return;
        unsubscribe();
        resolve();
      });
    });
    expect(toastMessages()).toEqual(expected);
    expect(capture).not.toHaveBeenCalled();
  },
);

it("keeps imperative reads free of React Query retries", async () => {
  // The transport link never retries BAD_REQUEST, so each call here is one React Query attempt.
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    Response.json([
      {
        error: superjson.serialize({
          message: "Bad input",
          code: -32600,
          data: { code: "BAD_REQUEST" },
        }),
      },
    ]),
  );
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { trpc } = mountProvider(session("a"));
  const read = (name: string, retry?: number) =>
    queryClient.fetchQuery({
      queryKey: getQueryKey(testApi.misc.getSetting, { name }, "query"),
      queryFn: () => trpc.misc.getSetting.query({ name }),
      retryDelay: 0,
      ...(retry === undefined ? {} : { retry }),
    });
  await expect(read("y")).rejects.toThrow("Bad input");
  expect(fetch).toHaveBeenCalledTimes(1);
  // An explicit caller retry still applies.
  await expect(read("z", 1)).rejects.toThrow("Bad input");
  expect(fetch).toHaveBeenCalledTimes(3);
});

/**
 * Holds every batched fetch until the test calls its release, then answers each
 * procedure in the batch with `data`. Returns the pending releases in arrival order.
 */
const holdBatchedFetch = (data: unknown) => {
  const releases: Array<() => void> = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const count = new URL(String(input), "http://localhost").pathname
      .split("/")
      .at(-1)!
      .split(",").length;
    await new Promise<void>((resolve) => releases.push(resolve));
    return Response.json(
      Array.from({ length: count }, () => ({
        result: { data: superjson.serialize(data) },
      })),
    );
  });
  return releases;
};

it("sends a skipBatch read on its own while reads issued beside it share one batch", async () => {
  const urls: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    urls.push(url);
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer a");
    const data = { result: { data: superjson.serialize({ ok: true }) } };
    const paths = url.split("?")[0]!.split("/").pop()!.split(",");
    return Response.json(url.includes("batch=1") ? paths.map(() => data) : data);
  });
  const { trpc } = mountProvider(session("a"));
  await Promise.all([
    trpc.misc.getSetting.query({ name: "a" }),
    trpc.misc.getSetting.query({ name: "b" }),
    trpc.gameAsset.getCharacterSceneCatalog.query(undefined, {
      context: { skipBatch: true },
    }),
  ]);
  expect(urls).toHaveLength(2);
  const alone = urls.find((url) => url.includes("gameAsset.getCharacterSceneCatalog"))!;
  expect(alone).not.toContain("batch=1");
  expect(alone).not.toContain("misc.getSetting");
  expect(urls.find((url) => url !== alone)).toContain(
    "misc.getSetting,misc.getSetting?batch=1",
  );
});

const fetchFailure = (message = "Failed to fetch") => {
  const error = new TypeError(message);
  error.stack = `${message}\n    at fetch (fetch:1:1)`;
  return error;
};

it.each([
  "Failed to fetch",
  '"Offline" is not valid JSON',
  '"<!DOCTYPE "... is not valid JSON',
  "Unexpected end of JSON input",
  "Failed to execute 'json' on 'Response': Unexpected end of JSON input",
])(
  "settles a mutation with uncertain-outcome feedback and no retry for %s",
  async (message) => {
    let rejectFetch!: (error: Error) => void;
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(
      () =>
        new Promise<Response>((_resolve, reject) => {
          rejectFetch = reject;
        }),
    );
    const capture = vi.spyOn(Sentry, "captureException");
    const onSuccess = vi.fn();
    let change!: () => Promise<unknown>;
    const EventAction = () => {
      const mutation = testApi.misc.setEventGameSetting.useMutation({ onSuccess });
      change = () =>
        mutation.mutateAsync({
          setting: "regenGainMultiplier",
          multiplier: "2",
          days: 1,
        });
      return (
        <button type="button" disabled={mutation.isPending}>
          {mutation.isPending ? "Changing setting" : "Change setting"}
        </button>
      );
    };
    mountProvider(session("a"), <EventAction />);
    let settled!: Promise<PromiseSettledResult<unknown>[]>;
    act(() => {
      settled = Promise.allSettled([change()]);
    });
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.getByRole("button").textContent).toBe("Changing setting"),
    );
    expect(toastMessages()).toEqual([]);
    await act(async () => {
      rejectFetch(fetchFailure(message));
      await settled;
    });
    await waitFor(() =>
      expect(screen.getByRole<HTMLButtonElement>("button").disabled).toBe(false),
    );
    expect(queryClient.getMutationCache().getAll()[0]?.state.status).toBe("error");
    expect(screen.getByRole("button").textContent).toBe("Change setting");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(toastMessages()).toEqual([
      "Could not confirm whether this action completed. Refresh the page to check the result before trying again.",
    ]);
    expect(capture).not.toHaveBeenCalled();
  },
);

it("leaves transport feedback to a caller's onError without a duplicate notice", async () => {
  vi.spyOn(globalThis, "fetch").mockRejectedValue(fetchFailure());
  const { attack, onError } = mountArenaMutation(session("a"));
  await act(async () => {
    await expect(attack()).rejects.toThrow("Failed to fetch");
  });
  expect(onError).toHaveBeenCalledTimes(1);
  expect(toastMessages()).toEqual(["Failed to fetch"]);
});

it("settles a browser response JSON rejection without metadata or a mutation retry", async () => {
  const response = new Response("", { status: 200 });
  const readJson = response.json.bind(response);
  vi.spyOn(response, "json").mockImplementation(async () => {
    try {
      return await readJson();
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      error.message =
        "Failed to execute 'json' on 'Response': Unexpected end of JSON input";
      error.stack = `${error.name}: ${error.message}\n at httpRequest (http://localhost:3442/_next/static/chunks/node_modules_%40trpc_client_dist_x.js:680:28)\n at async Object.fetch (http://localhost:3442/_next/static/chunks/node_modules_%40trpc_client_dist_x.js:252:33)`;
      throw error;
    }
  });
  let resolveFetch!: (response: Response) => void;
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(
    () =>
      new Promise<Response>((resolve) => {
        resolveFetch = resolve;
      }),
  );
  const capture = vi.spyOn(Sentry, "captureException");
  const onSuccess = vi.fn();
  let change!: () => Promise<unknown>;
  const EventAction = () => {
    const mutation = testApi.misc.setEventGameSetting.useMutation({ onSuccess });
    change = () =>
      mutation.mutateAsync({
        setting: "regenGainMultiplier",
        multiplier: "2",
        days: 1,
      });
    return (
      <button type="button" disabled={mutation.isPending}>
        Change setting
      </button>
    );
  };
  mountProvider(session("a"), <EventAction />);
  let settled!: Promise<PromiseSettledResult<unknown>[]>;
  act(() => {
    settled = Promise.allSettled([change()]);
  });
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  await waitFor(() =>
    expect(screen.getByRole<HTMLButtonElement>("button").disabled).toBe(true),
  );
  await act(async () => {
    resolveFetch(response);
    await settled;
  });
  await waitFor(() =>
    expect(screen.getByRole<HTMLButtonElement>("button").disabled).toBe(false),
  );
  const state = queryClient.getMutationCache().getAll()[0]!.state;
  expect(state.status).toBe("error");
  expect(state.error).toBeInstanceOf(TRPCClientError);
  const error = state.error as TRPCClientError<AppRouter>;
  expect(error.cause).toBeInstanceOf(SyntaxError);
  expect(error.data).toBeUndefined();
  expect(error.meta?.response).toBeUndefined();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(onSuccess).not.toHaveBeenCalled();
  expect(toastMessages()).toEqual([
    "Could not confirm whether this action completed. Refresh the page to check the result before trying again.",
  ]);
  expect(capture).not.toHaveBeenCalled();
});

it.each([502, 503, 504, 200])(
  "settles a non-tRPC %s response with transport feedback and no mutation retry",
  async (status) => {
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        // Gateways can return JSON null; a truncated successful response is an empty body.
        new Response(status === 200 ? "" : "null", { status }),
    );
    const capture = vi.spyOn(Sentry, "captureException");
    const onSuccess = vi.fn();
    const { trpc } = mountProvider(session("a"));
    const mutation = queryClient.getMutationCache().build(queryClient, {
      mutationKey: [["home", "toggleSleep"]],
      mutationFn: () => trpc.home.toggleSleep.mutate(),
      onSuccess,
    });
    await expect(mutation.execute(undefined)).rejects.toBeInstanceOf(TRPCClientError);
    expect(mutation.state.status).toBe("error");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(capture).not.toHaveBeenCalled();
    expect(toastMessages()).toEqual([
      "Could not confirm whether this action completed. Refresh the page to check the result before trying again.",
    ]);
  },
);

it.each([
  "Unexpected end of JSON input",
  "JSON.parse: unexpected end of data at line 1 column 1 of the JSON data",
])("reports a structured server parse failure: %s", async (message) => {
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    Response.json(
      [
        {
          error: superjson.serialize({
            message,
            code: -32603,
            data: { code: "INTERNAL_SERVER_ERROR" },
          }),
        },
      ],
      { status: 500 },
    ),
  );
  const capture = vi.spyOn(Sentry, "captureException").mockReturnValue("event");
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { trpc } = mountProvider(session("a"));
  const mutation = queryClient.getMutationCache().build(queryClient, {
    mutationKey: [["home", "toggleSleep"]],
    mutationFn: () => trpc.home.toggleSleep.mutate(),
  });
  await expect(mutation.execute(undefined)).rejects.toThrow(message);
  expect(mutation.state.status).toBe("error");
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(capture).toHaveBeenCalledTimes(1);
  expect(toastMessages()).toEqual([message]);
});

it.each([true, false])(
  "preserves catch-based recovery without hiding server errors: transport=%s",
  async (transport) => {
    const capture = vi.spyOn(Sentry, "captureException").mockReturnValue("event");
    vi.spyOn(console, "error").mockImplementation(() => {});
    mountProvider(session("a"));
    const error = transport
      ? TRPCClientError.from(fetchFailure())
      : TRPCClientError.from({
          error: {
            message: "Server failed",
            code: -32603,
            data: { code: "INTERNAL_SERVER_ERROR" },
          },
        });
    const mutation = queryClient.getMutationCache().build(queryClient, {
      mutationKey: [["item", "consume"]],
      meta: { handlesTransportError: true },
      mutationFn: async () => {
        throw error;
      },
    });
    try {
      await mutation.execute(undefined);
    } catch {
      if (transport)
        toast.showMutationToast({
          success: false,
          message: "Refresh your inventory to check the result.",
        });
    }
    expect(mutation.state.status).toBe("error");
    expect(toastMessages()).toEqual([
      transport ? "Refresh your inventory to check the result." : "Server failed",
    ]);
    expect(capture).toHaveBeenCalledTimes(transport ? 0 : 1);
  },
);

it.each([
  { failure: "non-JSON 503", local: true },
  { failure: "non-JSON 503", local: false },
  { failure: "TypeError", local: true },
  { failure: "structured", local: true },
])(
  "reports $failure while respecting local retry feedback ($local)",
  async ({ failure, local }) => {
    const capture = vi.spyOn(Sentry, "captureException").mockReturnValue("event");
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      if (failure === "TypeError") throw new TypeError("Connection interrupted");
      if (failure === "structured")
        return Response.json(
          [
            {
              error: superjson.serialize({
                message: "Server failed",
                code: -32603,
                data: { code: "INTERNAL_SERVER_ERROR" },
              }),
            },
          ],
          { status: 500 },
        );
      return new Response("Service unavailable", { status: 503 });
    });
    const { trpc } = mountProvider(session("a"));
    const mutation = queryClient.getMutationCache().build(queryClient, {
      mutationKey: [["profile", "updateTutorialStep"]],
      meta: { handlesTransportError: true, handlesUnstructuredError: local },
      mutationFn: () =>
        trpc.profile.updateTutorialStep.mutate({ step: 1, fingerprint: "order" }),
    });
    await expect(mutation.execute(undefined)).rejects.toBeInstanceOf(TRPCClientError);
    expect(capture).toHaveBeenCalledTimes(1);
    const { error } = mutation.state;
    if (!(error instanceof Error)) throw error;
    expect(toastMessages()).toEqual(
      local && failure !== "structured" ? [] : [error.message],
    );
  },
);

it.each([true, false])(
  "reports only exhausted query retries: recover=%s",
  async (recover) => {
    // Exercise the real retry link and policy without waiting through its backoff.
    const retryLink = trpcClient.retryLink;
    const delays: number[] = [];
    vi.spyOn(trpcClient, "retryLink").mockImplementation((options) =>
      retryLink({
        ...options,
        retryDelayMs: (attempt) => {
          delays.push(options.retryDelayMs?.(attempt) ?? 0);
          return 0;
        },
      }),
    );
    const capture = vi.spyOn(Sentry, "captureException");
    let attempts = 0;
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      attempts++;
      // No cache error callback (and no toast) while retryLink is still trying.
      expect(toastMessages()).toEqual([]);
      if (recover && attempts === 2) {
        return Response.json([
          { result: { data: superjson.serialize({ success: true }) } },
        ]);
      }
      throw fetchFailure();
    });
    const { trpc } = mountProvider(session("a"));
    const settled = await Promise.allSettled([
      queryClient.fetchQuery({
        queryKey: ["transport-query"],
        queryFn: () => trpc.profile.getUser.query(),
        // Let the real retryLink exhaust its policy without adding TanStack's own retries.
        retry: false,
      }),
    ]);
    expect(fetch).toHaveBeenCalledTimes(recover ? 2 : 3);
    expect(delays).toEqual(recover ? [2_000] : [2_000, 4_000]);
    expect(settled[0]?.status).toBe(recover ? "fulfilled" : "rejected");
    expect(queryClient.isFetching()).toBe(0);
    expect(toastMessages()).toEqual(
      recover
        ? []
        : [
            "Could not load the latest data. Check your connection and refresh the page.",
          ],
    );
    expect(capture).not.toHaveBeenCalled();
  },
);

it.each([
  {
    name: "a query's server error",
    data: { code: "INTERNAL_SERVER_ERROR" },
    fetches: 3,
  },
  { name: "a query's error without data", fetches: 3 },
  { name: "a query's rejected input", data: { code: "BAD_REQUEST" }, fetches: 1 },
  { name: "a query's error with empty data", data: {}, fetches: 1 },
  {
    name: "a query's transient message despite its code",
    message: "Failed to fetch",
    data: { code: "BAD_REQUEST" },
    fetches: 3,
  },
  { name: "a changed session", message: SESSION_CHANGED_MESSAGE, fetches: 1 },
  { name: "an expired session", message: SESSION_EXPIRED_MESSAGE, fetches: 1 },
  {
    name: "a mutation's server error",
    data: { code: "INTERNAL_SERVER_ERROR" },
    mutation: true,
    fetches: 1,
  },
  { name: "a mutation's error without data", mutation: true, fetches: 1 },
])("sends $name $fetches time(s)", async ({ message, data, mutation, fetches }) => {
  const retryLink = trpcClient.retryLink;
  vi.spyOn(trpcClient, "retryLink").mockImplementation((options) =>
    retryLink({ ...options, retryDelayMs: () => 0 }),
  );
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(Sentry, "captureException").mockImplementation(() => "");
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    Response.json([
      {
        error: superjson.serialize({
          message: message ?? "Server failed",
          code: -32603,
          ...(data ? { data } : {}),
        }),
      },
    ]),
  );
  const { trpc } = mountProvider(session("a"));
  await expect(
    mutation ? trpc.home.toggleSleep.mutate() : trpc.profile.getUser.query(),
  ).rejects.toBeInstanceOf(TRPCClientError);
  expect(fetch).toHaveBeenCalledTimes(fetches);
});

it.each([
  { code: "INTERNAL_SERVER_ERROR", fetches: 3 },
  { code: "NOT_FOUND", fetches: 1 },
  { code: "FORBIDDEN", fetches: 1 },
  { code: "BAD_REQUEST", fetches: 1 },
])(
  "settles an observed query's $code after $fetches request(s)",
  async ({ code, fetches }) => {
    // Observers carry the provider's defaults, so only the transport layer may retry.
    const retryLink = trpcClient.retryLink;
    vi.spyOn(trpcClient, "retryLink").mockImplementation((options) =>
      retryLink({ ...options, retryDelayMs: () => 0 }),
    );
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(Sentry, "captureException").mockImplementation(() => "");
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json([
        {
          error: superjson.serialize({
            message: "Failed",
            code: -32603,
            data: { code },
          }),
        },
      ]),
    );
    const { trpc } = mountProvider(session("a"));
    const observer = new QueryObserver(queryClient, {
      queryKey: getQueryKey(testApi.misc.getSetting, { name: code }, "query"),
      queryFn: () => trpc.misc.getSetting.query({ name: code }),
      retryDelay: 0,
    });
    await new Promise<void>((resolve) => {
      const unsubscribe = observer.subscribe((result) => {
        if (result.status !== "error") return;
        unsubscribe();
        resolve();
      });
    });
    expect(fetch).toHaveBeenCalledTimes(fetches);
  },
);

it("leaves endpoint recovery feedback to the feature callback", async () => {
  const notice = "This action checked you out of the hospital for free.";
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json([
      {
        result: {
          data: superjson.serialize({
            success: true,
            message: notice,
            actionNotice: notice,
          }),
        },
      },
    ]),
  );
  const { attack } = mountArenaMutation(session("a"));
  await act(async () => {
    await attack();
  });
  expect(toastMessages()).toEqual([]);
  expect(queryClient.isMutating()).toBe(0);
});
