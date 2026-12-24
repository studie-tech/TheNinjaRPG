import { afterEach, expect, it, vi } from "bun:test";
import {
  QueryClient,
  QueryClientProvider,
  type UseMutationOptions,
  useMutation,
} from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import * as client from "@/app/_trpc/client";
import { useCosmetics } from "@/hooks/useCosmetics";
import * as inventory from "@/hooks/useInventoryCacheUpdate";
import * as queryCache from "@/hooks/useQueryCacheUpdate";
import { mockUserContextValue } from "../setup/userContext";

type Wardrobe = client.RouterOutputs["cosmetic"]["get"];
type Input = client.RouterInputs["cosmetic"]["select"];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("builds each step of a bulk removal on the wardrobe the step before left", async () => {
  const slot = (name: string) =>
    ({
      slot: name,
      itemId: `${name}-look`,
      variantId: null,
      item: {},
      variant: null,
    }) as unknown as Wardrobe["slots"][number];
  // The render's copy never changes between the steps, as no render happens in between.
  const rendered = {
    owned: [],
    slots: [slot("HEAD"), slot("LEGS")],
    unlocks: [],
  } as unknown as Wardrobe;
  let cached = rendered;
  vi.spyOn(queryCache, "useQueryCacheUpdate").mockReturnValue({
    prepareUpdate: () => ({ key: [], revision: 1 }),
    updateCache: async (update: (old: Wardrobe) => Wardrobe | undefined) => {
      cached = update(cached) ?? cached;
      return true;
    },
  } as never);
  vi.spyOn(inventory, "useInventoryCacheUpdate").mockReturnValue({} as never);
  mockUserContextValue({
    prepareUserUpdate: () => 1,
    updateUser: async () => undefined,
  } as never);
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({
      cosmetic: { get: { getData: () => cached, invalidate: vi.fn() } },
    }),
    cosmetic: {
      get: {
        useQuery: () => ({ data: rendered }),
        _def: () => ({ path: ["cosmetic", "get"] }),
      },
      make: { useMutation: () => ({ mutate: vi.fn() }) },
      select: {
        useMutation: (options: UseMutationOptions<unknown, Error, Input, unknown>) =>
          useMutation({
            ...options,
            mutationFn: async () => ({ success: true, message: "Cosmetic removed" }),
          }),
      },
    },
  });
  const queryClient = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useCosmetics(), { wrapper });
  await act(async () => {
    await result.current.select.mutateAsync({ slot: "HEAD", itemId: null });
    await result.current.select.mutateAsync({ slot: "LEGS", itemId: null });
  });
  expect(cached.slots).toEqual([]);
});
