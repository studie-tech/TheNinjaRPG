import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as navigation from "next/navigation";
import * as client from "@/app/_trpc/client";
import ManualItems from "@/app/[shell]/manual/item/page";
import * as ContentBox from "@/layout/ContentBox";
import * as ItemFiltering from "@/layout/ItemFiltering";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../../setup/trpc";
import { mockUserContextValue } from "../../setup/userContext";

let queryClient: QueryClient;
let consoleErrors: string[];
const now = new Date();
const item = (id: string, name: string) => ({
  id,
  name,
  description: "",
  hidden: false,
  effects: [],
  createdAt: now,
  updatedAt: now,
});
const items = [item("a", "Fire ball"), item("b", "Fire wall"), item("c", "Water")];

const respond = (path: string, input: unknown) => {
  if (path !== "item.getAll") return [];
  const name = ((input as { name?: string }).name ?? "").toLowerCase();
  return {
    data: items.filter((row) => row.name.toLowerCase().includes(name)),
    nextCursor: null,
  };
};

beforeEach(() => {
  consoleErrors = [];
  const consoleError = console.error;
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    consoleErrors.push(args.map(String).join(" "));
    consoleError(...args);
  });
  globalThis.IntersectionObserver = vi.fn(() => ({
    observe() {},
    unobserve() {},
    disconnect() {},
  })) as unknown as typeof IntersectionObserver;
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  Object.assign(vi.spyOn(client, "api" as never), {
    item: testApi.item,
    jutsu: testApi.jutsu,
    bloodline: testApi.bloodline,
    sageMode: testApi.sageMode,
    skillTree: testApi.skillTree,
    useUtils: testApi.useUtils,
  });
  vi.spyOn(navigation, "useRouter").mockReturnValue({ push: vi.fn() } as never);
  vi.spyOn(ContentBox, "default").mockImplementation(
    ({ title, topRightContent, children }) => (
      <section aria-label={String(title)}>
        {topRightContent}
        {children}
      </section>
    ),
  );
  vi.spyOn(ItemFiltering, "default").mockImplementation(({ state }) => (
    <input
      aria-label="Item name"
      value={state.name}
      onChange={(event) => state.cf.setters.name(event.target.value)}
    />
  ));
  mockUserContextValue({ data: { role: "CODING-ADMIN" } });
});

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.restoreAllMocks();
});

const cloneLabels = (view: ReturnType<typeof render>) =>
  view
    .queryAllByRole("button", { name: /^Clone / })
    .map((button) => button.getAttribute("aria-label"));

it("shows one clone button per item while staff search the item database", async () => {
  const view = render(
    <TrpcTestProviders client={fakeTrpcClient(respond)} queryClient={queryClient}>
      <ManualItems />
    </TrpcTestProviders>,
  );
  await waitFor(() => expect(view.getByText("Water")).toBeTruthy());
  expect(cloneLabels(view)).toEqual([
    "Clone Fire ball",
    "Clone Fire wall",
    "Clone Water",
  ]);
  // Each item keeps its single delete control alongside the clone button.
  expect(view.getAllByRole("button", { name: /^Delete / })).toHaveLength(3);

  const search = view.getByRole("textbox", { name: "Item name" });
  for (const value of ["F", "Fi", "Fire"]) {
    fireEvent.change(search, { target: { value } });
  }
  await waitFor(
    () => expect(cloneLabels(view)).toEqual(["Clone Fire ball", "Clone Fire wall"]),
    { timeout: 3000 },
  );

  fireEvent.change(search, { target: { value: "" } });
  await waitFor(
    () =>
      expect(cloneLabels(view)).toEqual([
        "Clone Fire ball",
        "Clone Fire wall",
        "Clone Water",
      ]),
    { timeout: 3000 },
  );
  expect(consoleErrors.filter((error) => error.includes("same key"))).toEqual([]);
});
