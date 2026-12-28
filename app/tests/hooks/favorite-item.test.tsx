import { afterEach, expect, it, vi } from "bun:test";
import {
  QueryClient,
  QueryClientProvider,
  type UseMutationOptions,
  useMutation,
} from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { getMutationKey } from "@trpc/react-query";
import type { ReactNode } from "react";
import * as client from "@/app/_trpc/client";
import { useFavoriteItem } from "@/hooks/useFavoriteItem";
import * as inventory from "@/hooks/useInventoryCacheUpdate";
import * as toast from "@/libs/toast";
import { deferred } from "../setup/deferred";
import { testApi } from "../setup/trpc";

type Result = client.RouterOutputs["item"]["setFavorite"];
type Input = client.RouterInputs["item"]["setFavorite"];
type Row = { id: string; isFavorite: boolean };

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** The favorite hook over one in-memory inventory view, answering with `respond`. */
const renderFavorite = (respond: (input: Input) => Promise<Result>) => {
  let rows: Row[] = [
    { id: "blade", isFavorite: false },
    { id: "potion", isFavorite: true },
  ];
  const patch = (update: (rows: Row[]) => Row[] | undefined) => {
    rows = update(rows) ?? rows;
  };
  vi.spyOn(inventory, "useInventoryCacheUpdate").mockReturnValue({
    cachedItemTypes: () => [],
    patchInventory: async (update: (rows: Row[]) => Row[] | undefined) => patch(update),
  } as never);
  const showMutationToast = vi
    .spyOn(toast, "showMutationToast")
    .mockImplementation(() => undefined);
  Object.assign(vi.spyOn(client, "api" as never), {
    item: {
      setFavorite: {
        _def: () => ({ path: ["item", "setFavorite"] }),
        useMutation: (options: UseMutationOptions<Result, Error, Input, unknown>) =>
          useMutation({
            ...options,
            mutationKey: getMutationKey(testApi.item.setFavorite),
            mutationFn: respond,
          }),
      },
    },
  });
  const queryClient = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useFavoriteItem(), { wrapper });
  return {
    result,
    queryClient,
    favorite: (id: string) => rows.find((row) => row.id === id)?.isFavorite,
    showMutationToast,
  };
};

it("shows the star before the server answers and keeps it once saved", async () => {
  const answer = deferred<Result>();
  const view = renderFavorite(() => answer.promise);
  act(() => view.result.current.setFavorite("blade", true));
  await waitFor(() => expect(view.favorite("blade")).toBe(true));
  expect(view.result.current.pendingIds).toEqual(["blade"]);
  await act(async () => answer.resolve({ success: true, message: "Saved" }));
  await waitFor(() => expect(view.result.current.pendingIds).toEqual([]));
  expect(view.favorite("blade")).toBe(true);
});

it("puts the old star back when the server refuses", async () => {
  const view = renderFavorite(async () => ({
    success: false,
    message: "Item not found",
  }));
  act(() => view.result.current.setFavorite("potion", false));
  await waitFor(() => expect(view.result.current.pendingIds).toEqual([]));
  expect(view.favorite("potion")).toBe(true);
  expect(view.showMutationToast).toHaveBeenCalledWith(
    expect.objectContaining({ success: false, message: "Item not found" }),
    { hideSuccess: true },
  );
});

it("puts the old star back when the request fails", async () => {
  const view = renderFavorite(async () => {
    throw new Error("Network down");
  });
  act(() => view.result.current.setFavorite("blade", true));
  await waitFor(() => expect(view.result.current.pendingIds).toEqual([]));
  await waitFor(() => expect(view.favorite("blade")).toBe(false));
});

it("leaves a star alone until its own save is answered, while others go on", async () => {
  const answer = deferred<Result>();
  const respond = vi.fn((_input: Input) => answer.promise);
  const view = renderFavorite(respond);
  act(() => view.result.current.setFavorite("blade", true));
  await waitFor(() => expect(view.result.current.pendingIds).toEqual(["blade"]));
  act(() => view.result.current.setFavorite("blade", false));
  act(() => view.result.current.setFavorite("potion", false));
  await waitFor(() =>
    expect(view.result.current.pendingIds).toEqual(["blade", "potion"]),
  );
  expect(respond.mock.calls.map(([input]) => input.userItemId)).toEqual([
    "blade",
    "potion",
  ]);
  expect(view.favorite("blade")).toBe(true);
  await act(async () => answer.resolve({ success: true, message: "Saved" }));
  await waitFor(() => expect(view.result.current.pendingIds).toEqual([]));
  act(() => view.result.current.setFavorite("blade", false));
  await waitFor(() => expect(view.favorite("blade")).toBe(false));
});

it("counts only stars as saving, not other changes to an item", async () => {
  const answer = deferred<Result>();
  const view = renderFavorite(async () => ({ success: true, message: "Saved" }));
  const other = view.queryClient.getMutationCache().build(view.queryClient, {
    mutationKey: [["item", "toggleEquip"]],
    mutationFn: (_input: { userItemId: string }) => answer.promise,
  });
  let saving: Promise<Result> | undefined;
  act(() => {
    saving = other.execute({ userItemId: "blade" });
  });
  await waitFor(() => expect(other.state.status).toBe("pending"));
  await act(async () => {});
  expect(view.result.current.pendingIds).toEqual([]);
  await act(async () => {
    answer.resolve({ success: true, message: "Equipped" });
    await saving;
  });
});
