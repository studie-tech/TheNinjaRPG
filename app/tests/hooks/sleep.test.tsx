import { afterEach, expect, it, vi } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { httpBatchLink } from "@trpc/client";
import type { ReactNode } from "react";
import superjson from "superjson";
import * as clientModule from "@/app/_trpc/client";
import { useMinigameSleep, useSleepToggle } from "@/hooks/sleep";
import { useTowerDefenseRun } from "@/hooks/useTowerDefenseRun";
import type { UserWithRelations } from "@/server/api/routers/profile";
import * as userContext from "@/utils/UserContext";
import { prepareUserUpdate, updateUserCache } from "@/utils/userCache";
import { deferred } from "../setup/deferred";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

it("reconciles a delayed sleep response instead of replacing a newer hospitalization", async () => {
  const key = ["profile"];
  const profile = (status: "AWAKE" | "ASLEEP" | "HOSPITALIZED") => ({
    userData: { status } as NonNullable<UserWithRelations>,
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(key, profile("AWAKE"));
  const observer = new QueryObserver(client, {
    queryKey: key,
    staleTime: Infinity,
    queryFn: async () => profile("HOSPITALIZED"),
  });
  const unsubscribe = observer.subscribe(() => {});
  let finish!: () => void;
  const { promise: dispatched, resolve: started } = deferred<void>();
  // Fresh hooks preserve mutation lifecycles after other suites replace the shared API.
  Object.assign(vi.spyOn(clientModule, "api" as never), { home: testApi.home });
  const trpc = testApi.createClient({
    links: [
      httpBatchLink({
        url: "http://localhost/api/trpc",
        transformer: superjson,
        fetch: async () => {
          started();
          await new Promise<void>((resolve) => {
            finish = resolve;
          });
          return Response.json([
            {
              result: {
                data: superjson.serialize({
                  success: true,
                  message: "Asleep",
                  newStatus: "ASLEEP",
                }),
              },
            },
          ]);
        },
      }),
    ],
  });
  const user = {
    prepareUserUpdate: () => prepareUserUpdate(client, key),
    updateUser: (patch, mutation) => updateUserCache(client, key, patch, mutation),
  } as ReturnType<typeof userContext.useUserInfo>;
  vi.spyOn(userContext, "useUserInfo").mockReturnValue(user);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <TrpcTestProviders client={trpc} queryClient={client}>
      {children}
    </TrpcTestProviders>
  );
  const { result } = renderHook(() => useSleepToggle(), { wrapper });
  act(() => result.current.toggleSleep());
  await dispatched;
  client.setQueryData(key, profile("HOSPITALIZED"));
  await act(async () => finish());
  await waitFor(() => expect(result.current.isTogglingSleep).toBe(false));
  expect(client.getQueryData<ReturnType<typeof profile>>(key)).toEqual(
    profile("HOSPITALIZED"),
  );
  unsubscribe();
  client.clear();
});

/** Real mutation hooks with a controllable sleep response and a revision-aware profile patch. */
const minigameSetup = (
  profile: { status: "AWAKE" | "ASLEEP"; rank: "STUDENT" | "GENIN" | "CHUNIN" } | null,
  sleepResponse = { success: true, message: "", newStatus: "ASLEEP" },
) => {
  const calls: string[] = [];
  const sleep = deferred<typeof sleepResponse>();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  Object.assign(vi.spyOn(clientModule, "api" as never), {
    home: testApi.home,
    towerDefense: testApi.towerDefense,
    useUtils: testApi.useUtils,
  });
  vi.spyOn(userContext, "useUserDataSelector").mockReturnValue({
    data: profile,
  } as never);
  vi.spyOn(userContext, "useUserInfo").mockReturnValue({
    prepareUserUpdate: () => undefined,
    updateUser: async (patch: unknown) => {
      expect(patch).toEqual({ status: "ASLEEP" });
      calls.push("profile patched");
    },
  } as never);
  const trpc = fakeTrpcClient((path, input) => {
    calls.push(path);
    if (path === "home.toggleSleep") {
      expect(input).toEqual({ status: "ASLEEP" });
      return sleep.promise;
    }
    if (path === "towerDefense.startRun")
      return {
        success: true,
        token: "token",
        config: { seed: "seed", startWave: 1, bestWave: 0, level: 20, dojo: {} },
      };
    throw new Error(`Unexpected call: ${path}`);
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <TrpcTestProviders client={trpc} queryClient={client}>
      {children}
    </TrpcTestProviders>
  );
  return { calls, sleep, sleepResponse, wrapper, client };
};

it.each(["AWAKE", "ASLEEP"] as const)(
  "confirms sleep and patches a cached %s profile before starting Tower Defense",
  async (status) => {
    const setup = minigameSetup({ status, rank: "CHUNIN" });
    const { result } = renderHook(() => useTowerDefenseRun("player"), {
      wrapper: setup.wrapper,
    });
    let starting: Promise<unknown> | undefined;
    await act(async () => {
      starting = result.current.start(1);
    });
    expect(setup.calls).toEqual(["home.toggleSleep"]);
    await act(async () => {
      setup.sleep.resolve(setup.sleepResponse);
      await starting;
    });
    expect(setup.calls).toEqual([
      "home.toggleSleep",
      "profile patched",
      "towerDefense.startRun",
    ]);
    expect(result.current.phase).toBe("playing");
    setup.client.clear();
  },
);

it("keeps the lobby and starts no run when sleep is refused", async () => {
  const setup = minigameSetup(
    { status: "AWAKE", rank: "CHUNIN" },
    { success: false, message: "Return home", newStatus: "ASLEEP" },
  );
  const { result } = renderHook(() => useTowerDefenseRun("player"), {
    wrapper: setup.wrapper,
  });
  await act(async () => {
    setup.sleep.resolve(setup.sleepResponse);
    await result.current.start(1);
  });
  expect(setup.calls).toEqual(["home.toggleSleep"]);
  expect(result.current.phase).toBe("lobby");
  setup.client.clear();
});

it.each([
  { profile: null, challenge: false },
  { profile: { status: "AWAKE", rank: "STUDENT" }, challenge: false },
  { profile: { status: "AWAKE", rank: "GENIN" }, challenge: false },
  { profile: { status: "AWAKE", rank: "CHUNIN" }, challenge: true },
] as const)(
  "keeps guest, beginner and quest-challenge entry available: %j",
  async ({ profile, challenge }) => {
    const setup = minigameSetup(profile);
    const { result } = renderHook(() => useMinigameSleep(), { wrapper: setup.wrapper });
    await act(async () => {
      expect(await result.current.sleepBeforeMinigame(challenge)).toMatchObject({
        success: true,
      });
    });
    expect(setup.calls).toEqual([]);
    setup.client.clear();
  },
);
