import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import {
  QueryClient,
  QueryClientProvider,
  type UseMutationOptions,
  useMutation,
} from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import type { MapTerrain } from "@/drizzle/schema";
import * as requireRole from "@/hooks/useRequireRole";
import * as ContentBox from "@/layout/ContentBox";
import * as ContentImageSelector from "@/layout/ContentImageSelector";
import * as toast from "@/libs/toast";
import { MapTerrainEditScreen } from "@/screens/manual/world/tilesets/terrain/edit/MapTerrainEditScreen";

type Result = { success: boolean; message: string };

const terrain = {
  id: "terrain-1",
  key: "swamp",
  name: "Swamp",
  colors: ["#112233", "#445566", "#778899"],
  textureUrl: null,
  swatchColor: "#112233",
  battleBiome: "default",
  isWater: false,
  depression: 0,
  defaultWalkCost: 1,
  licenseDetails: "",
  protected: false,
  createdAt: new Date(),
  updatedAt: new Date(),
} satisfies Omit<MapTerrain, "createdByUserId">;
let queryClient: QueryClient;
let resolveSave: (result: Result) => void;
const save = vi.fn(
  (_input: unknown) =>
    new Promise<Result>((resolve) => {
      resolveSave = resolve;
    }),
);
const refetch = vi.fn(async () => undefined);
const invalidate = vi.fn(async () => undefined);

beforeEach(() => {
  vi.clearAllMocks();
  queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => (
    <div>{children}</div>
  ));
  vi.spyOn(ContentImageSelector, "default").mockImplementation(() => null);
  vi.spyOn(requireRole, "useRequireRole").mockReturnValue({
    userData: { role: "CONTENT-ADMIN" },
    hasAccess: true,
  } as never);
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => undefined);
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({ mapTerrain: { getAll: { invalidate } } }),
    mapTerrain: {
      get: {
        useQuery: () => ({ data: terrain, isPending: false, refetch }),
      },
      update: {
        useMutation: (options: UseMutationOptions<Result, Error, unknown>) =>
          useMutation({ ...options, mutationFn: save }),
      },
    },
  });
});

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.restoreAllMocks();
});

const renderEditor = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <MapTerrainEditScreen params={{ terrainid: terrain.id }} />
    </QueryClientProvider>,
  );

it("keeps invalid terrain fields visible beside Save and focuses them from the summary", async () => {
  const view = renderEditor();
  const name = view.getByRole("textbox", { name: "Display Name" });
  const key = view.getByRole("textbox", { name: "Terrain Key (used by maps)" });
  fireEvent.input(name, { target: { value: "" } });
  fireEvent.input(key, { target: { value: "SWAMP" } });
  fireEvent.click(view.getByRole("button", { name: "Save to Database" }));
  await waitFor(() => {
    expect(view.getByRole("alert").textContent).toContain("Name:");
    expect(view.getByRole("alert").textContent).toContain(
      "Key must be lowercase dot-separated segments",
    );
  });
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(view.getByRole("button", { name: /^Key:/ }));
  await waitFor(() => expect(document.activeElement === key).toBe(true));
  fireEvent.click(view.getByRole("button", { name: /^Name:/ }));
  await waitFor(() => expect(document.activeElement === name).toBe(true));
});

it("shows a rejected terrain key and confirms only a completed retry", async () => {
  const view = renderEditor();
  const key = view.getByRole("textbox", { name: "Terrain Key (used by maps)" });
  fireEvent.input(key, { target: { value: "forest" } });
  fireEvent.click(view.getByRole("button", { name: "Save to Database" }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  expect(view.getByRole("button", { name: /Saving/ }).hasAttribute("disabled")).toBe(
    true,
  );
  await act(async () => {
    resolveSave({ success: false, message: "Terrain key forest already exists" });
  });
  await waitFor(() =>
    expect(view.getByRole("alert").textContent).toContain(
      "Terrain key forest already exists",
    ),
  );
  expect(refetch).not.toHaveBeenCalled();
  expect(invalidate).not.toHaveBeenCalled();
  fireEvent.input(key, { target: { value: "marsh" } });
  fireEvent.click(view.getByRole("button", { name: "Save to Database" }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  expect(view.queryByRole("alert")).toBeNull();
  expect(view.queryByText("Saved")).toBeNull();
  await act(async () => resolveSave({ success: true, message: "Data updated" }));
  await waitFor(() => expect(view.getByRole("status").textContent).toBe("Saved"));
  expect(refetch).toHaveBeenCalledTimes(1);
  expect(invalidate).toHaveBeenCalledTimes(1);
  fireEvent.input(key, { target: { value: "wetlands" } });
  await waitFor(() => expect(view.queryByText("Saved")).toBeNull());
});

it("explains when a terrain save has no changes", async () => {
  const view = renderEditor();
  fireEvent.click(view.getByRole("button", { name: "Save to Database" }));
  await waitFor(() =>
    expect(view.getByRole("status").textContent).toBe("No changes to save"),
  );
  expect(save).not.toHaveBeenCalled();
});
