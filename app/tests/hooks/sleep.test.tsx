import { afterEach, expect, it, vi } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { httpBatchLink } from "@trpc/client";
import type { ReactNode } from "react";
import superjson from "superjson";
import * as clientModule from "@/app/_trpc/client";
import { useSleepToggle } from "@/hooks/sleep";
import * as toast from "@/libs/toast";
import type { UserWithRelations } from "@/server/api/routers/profile";
import * as userContext from "@/utils/UserContext";
import { prepareUserUpdate, updateUserCache } from "@/utils/userCache";
import { deferred } from "../setup/deferred";
import { TrpcTestProviders, testApi } from "../setup/trpc";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const checkSleepResponse = async (
  scenario: "success" | "hospitalized" | "changed" | "reconciled",
) => {
  const key = ["profile"];
  const profile = (status: "AWAKE" | "ASLEEP" | "HOSPITALIZED") => ({
    userData: { userId: "sleeper", status } as NonNullable<UserWithRelations>,
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(key, profile("AWAKE"));
  const observer = new QueryObserver(client, {
    queryKey: key,
    staleTime: Infinity,
    queryFn: async () => profile(scenario === "reconciled" ? "ASLEEP" : "HOSPITALIZED"),
  });
  const unsubscribe = observer.subscribe(() => {});
  const notice = vi.spyOn(toast, "showMutationToast").mockImplementation(() => {});
  const refreshUser = vi.fn(async () => {
    client.setQueryData(key, profile("ASLEEP"));
    return true;
  });
  let requestBody: RequestInit["body"];
  let finish!: () => void;
  const { promise: dispatched, resolve: started } = deferred<void>();
  // Fresh hooks preserve mutation lifecycles after other suites replace the shared API.
  Object.assign(vi.spyOn(clientModule, "api" as never), { home: testApi.home });
  const trpc = testApi.createClient({
    links: [
      httpBatchLink({
        url: "http://localhost/api/trpc",
        transformer: superjson,
        fetch: async (_url, init) => {
          requestBody = init?.body;
          started();
          await new Promise<void>((resolve) => {
            finish = resolve;
          });
          return Response.json([
            {
              result: {
                data: superjson.serialize(
                  scenario === "changed"
                    ? {
                        success: false,
                        message: "Your status changed. Refresh and try again.",
                        statusChanged: true,
                      }
                    : { success: true, message: "Asleep", newStatus: "ASLEEP" },
                ),
              },
            },
          ]);
        },
      }),
    ],
  });
  const user = {
    userId: "sleeper",
    prepareUserUpdate: () => prepareUserUpdate(client, key),
    updateUser: (patch, mutation) => updateUserCache(client, key, patch, mutation),
    refreshUser,
  } as ReturnType<typeof userContext.useUserInfo>;
  vi.spyOn(userContext, "useUserInfo").mockReturnValue(user);
  vi.spyOn(userContext, "useUserDataRef").mockReturnValue({
    get current() {
      return client.getQueryData<ReturnType<typeof profile>>(key)?.userData;
    },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <TrpcTestProviders client={trpc} queryClient={client}>
      {children}
    </TrpcTestProviders>
  );
  const { result } = renderHook(() => useSleepToggle(), { wrapper });
  act(() => result.current.toggleSleep("AWAKE"));
  await dispatched;
  expect(JSON.parse(String(requestBody))).toEqual({
    0: { json: { expectedStatus: "AWAKE" } },
  });
  await act(async () => {
    if (scenario === "hospitalized") client.setQueryData(key, profile("HOSPITALIZED"));
    if (scenario === "reconciled") client.setQueryData(key, profile("AWAKE"));
    finish();
  });
  await waitFor(() => {
    expect(result.current.isTogglingSleep).toBe(false);
    expect(client.getQueryData<ReturnType<typeof profile>>(key)).toEqual(
      profile(scenario === "hospitalized" ? "HOSPITALIZED" : "ASLEEP"),
    );
    if (scenario === "hospitalized") expect(notice).not.toHaveBeenCalled();
    else if (scenario === "changed") {
      expect(refreshUser).toHaveBeenCalledTimes(1);
      expect(notice).toHaveBeenCalledWith(expect.objectContaining({ success: false }), {
        hideSuccess: true,
      });
    } else
      expect(notice).toHaveBeenCalledWith(expect.objectContaining({ title: "Asleep" }));
  });
  unsubscribe();
  client.clear();
};

it("announces sleep when the response is current", () => checkSleepResponse("success"));
it("reconciles delayed sleep without announcing it after a newer hospitalization", () =>
  checkSleepResponse("hospitalized"));
it("announces sleep when a refresh confirms it after the cache revision changes", () =>
  checkSleepResponse("reconciled"));
it("refreshes the profile when the sleep action was based on an outdated status", () =>
  checkSleepResponse("changed"));
