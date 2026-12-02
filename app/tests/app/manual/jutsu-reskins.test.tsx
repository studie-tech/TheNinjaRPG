import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import * as navigation from "next/navigation";
import * as client from "@/app/_trpc/client";
import ManualJutsus from "@/app/[shell]/manual/jutsu/page";
import ManualJutsuReskins from "@/app/[shell]/manual/jutsu/reskins/page";
import * as ContentBox from "@/layout/ContentBox";
import * as ItemWithEffects from "@/layout/ItemWithEffects";
import * as JutsuFiltering from "@/layout/JutsuFiltering";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../../setup/trpc";
import { mockUserContextValue } from "../../setup/userContext";

let queryClient: QueryClient;
let requests: { path: string; input: Record<string, unknown> }[];
const originalObserver = Object.getOwnPropertyDescriptor(
  globalThis,
  "IntersectionObserver",
);
let observers: {
  intersect: () => void;
  elements: Set<Element>;
}[];

const page = (data: unknown[]) => ({ data, nextCursor: null });
const respond = (path: string, input: unknown) => {
  requests.push({ path, input: input as Record<string, unknown> });
  if (path === "jutsu.getAllReskins") {
    return page([
      {
        id: "player-reskin",
        name: "Player reskin",
        user: { username: "Player" },
        jutsu: { id: "base", name: "Base jutsu" },
      },
    ]);
  }
  const { linkedReskins } = input as { linkedReskins?: string };
  const rows = [
    { id: "base", name: "Base jutsu", reskinParentJutsuId: null },
    { id: "variant", name: "Variant jutsu", reskinParentJutsuId: "base" },
  ].filter(
    (row) => !linkedReskins || (linkedReskins === "only") === !!row.reskinParentJutsuId,
  );
  return page(rows);
};

beforeEach(() => {
  requests = [];
  observers = [];
  globalThis.IntersectionObserver = vi.fn((callback: IntersectionObserverCallback) => {
    const elements = new Set<Element>();
    const observer = {
      observe: (element: Element) => elements.add(element),
      unobserve: (element: Element) => elements.delete(element),
      disconnect: () => elements.clear(),
    };
    observers.push({
      intersect: () =>
        callback(
          [{ isIntersecting: true } as IntersectionObserverEntry],
          observer as unknown as IntersectionObserver,
        ),
      elements,
    });
    return observer;
  }) as unknown as typeof IntersectionObserver;
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  Object.assign(vi.spyOn(client, "api" as never), {
    jutsu: testApi.jutsu,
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
  vi.spyOn(JutsuFiltering, "default").mockImplementation(({ state }) => (
    <input
      aria-label="Jutsu name"
      value={state.name}
      onChange={(event) => state.cf.setters.name(event.target.value)}
    />
  ));
  vi.spyOn(ItemWithEffects, "default").mockImplementation(({ item }) => (
    <p>{item.name}</p>
  ));
  mockUserContextValue({ data: { role: "USER" } });
});

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.restoreAllMocks();
  if (originalObserver) {
    Object.defineProperty(globalThis, "IntersectionObserver", originalObserver);
  } else {
    Reflect.deleteProperty(globalThis, "IntersectionObserver");
  }
});

const renderPage = (Page: () => React.ReactNode) =>
  render(
    <TrpcTestProviders client={fakeTrpcClient(respond)} queryClient={queryClient}>
      <Page />
    </TrpcTestProviders>,
  );

it("leaves reskin variants out of the manual jutsu database", async () => {
  const view = renderPage(ManualJutsus);
  const database = view.getByRole("region", { name: "Database" });
  await waitFor(() => expect(within(database).getByText("Base jutsu")).toBeTruthy());
  expect(within(database).queryByText("Variant jutsu")).toBeNull();
  expect(requests).toEqual([
    {
      path: "jutsu.getAll",
      input: expect.objectContaining({ linkedReskins: "exclude" }),
    },
  ]);
});

it("switches directly between reskin lists and fetches only the active list", async () => {
  const view = renderPage(ManualJutsuReskins);
  const variants = view.getByRole("region", { name: "Reskin Variants" });
  await waitFor(() => expect(within(variants).getByText("Variant jutsu")).toBeTruthy());
  expect(ItemWithEffects.default).toHaveBeenCalledWith(
    expect.objectContaining({
      item: expect.objectContaining({ id: "variant" }),
      detailHref: "/manual/jutsu/variant",
      onDelete: expect.any(Function),
      showEdit: "jutsu",
      showCopy: "jutsu",
      showStatistic: "jutsu",
    }),
    undefined,
  );
  expect(within(variants).queryByText("Base jutsu")).toBeNull();
  expect(view.queryByRole("region", { name: "Player Reskins" })).toBeNull();
  expect(requests).toEqual([
    {
      path: "jutsu.getAll",
      input: expect.objectContaining({ linkedReskins: "only" }),
    },
  ]);

  fireEvent.click(view.getByRole("tab", { name: "Player Reskins" }));
  await waitFor(() =>
    expect(
      within(view.getByRole("tabpanel", { name: "Player Reskins" })).getByText(
        "Player reskin",
      ),
    ).toBeTruthy(),
  );
  expect(view.queryByRole("region", { name: "Reskin Variants" })).toBeNull();
  expect(requests).toHaveLength(2);
  expect(requests[1]?.path).toBe("jutsu.getAllReskins");
  expect(ItemWithEffects.default).toHaveBeenCalledWith(
    expect.objectContaining({
      item: expect.objectContaining({ id: "player-reskin" }),
      showEdit: "jutsu/reskins",
    }),
    undefined,
  );

  fireEvent.click(view.getByRole("tab", { name: "Reskin Variants" }));
  await waitFor(() => expect(view.getByText("Variant jutsu")).toBeTruthy());
  expect(view.queryByText("Player reskin")).toBeNull();
  expect(requests).toHaveLength(2);
});

it("keeps the shared search when switching lists without fetching the hidden list", async () => {
  const view = renderPage(ManualJutsuReskins);
  await waitFor(() => expect(view.getByText("Variant jutsu")).toBeTruthy());

  const name = view.getByRole("textbox", { name: "Jutsu name" }) as HTMLInputElement;
  fireEvent.change(name, { target: { value: "Fire" } });
  await waitFor(() =>
    expect(requests).toContainEqual({
      path: "jutsu.getAll",
      input: expect.objectContaining({ name: "Fire", linkedReskins: "only" }),
    }),
  );
  expect(requests.every(({ path }) => path === "jutsu.getAll")).toBe(true);

  fireEvent.click(view.getByRole("tab", { name: "Player Reskins" }));
  await waitFor(() =>
    expect(requests).toContainEqual({
      path: "jutsu.getAllReskins",
      input: expect.objectContaining({ name: "Fire" }),
    }),
  );
  expect(name.value).toBe("Fire");

  fireEvent.change(name, { target: { value: "Water" } });
  await waitFor(() =>
    expect(requests).toContainEqual({
      path: "jutsu.getAllReskins",
      input: expect.objectContaining({ name: "Water" }),
    }),
  );
  expect(
    requests.some(
      ({ path, input }) => path === "jutsu.getAll" && input.name === "Water",
    ),
  ).toBe(false);

  fireEvent.click(view.getByRole("tab", { name: "Reskin Variants" }));
  await waitFor(() =>
    expect(requests).toContainEqual({
      path: "jutsu.getAll",
      input: expect.objectContaining({ name: "Water", linkedReskins: "only" }),
    }),
  );
  expect(name.value).toBe("Water");
});

it.each([
  { active: "Reskin Variants", other: "Player Reskins", path: "jutsu.getAll" },
  { active: "Player Reskins", other: "Reskin Variants", path: "jutsu.getAllReskins" },
])(
  "paginates $active only after its current panel intersects",
  async ({ active, other, path }) => {
    const view = render(
      <TrpcTestProviders
        client={fakeTrpcClient((requestPath, input) => {
          requests.push({ path: requestPath, input: input as Record<string, unknown> });
          const cursor = (input as { cursor?: number }).cursor ?? 0;
          return {
            data: [
              {
                id: `${requestPath}-${cursor}`,
                name: `${requestPath} page ${cursor}`,
                user: { username: "Player" },
                jutsu: { id: "base", name: "Base jutsu" },
              },
            ],
            nextCursor: cursor + 1,
          };
        })}
        queryClient={queryClient}
      >
        <ManualJutsuReskins />
      </TrpcTestProviders>,
    );
    await waitFor(() => expect(view.getByText("jutsu.getAll page 0")).toBeTruthy());
    if (active === "Player Reskins") {
      fireEvent.click(view.getByRole("tab", { name: active }));
    }
    await waitFor(() => expect(view.getByText(`${path} page 0`)).toBeTruthy());
    const previousObserver = observers.find((observer) => observer.elements.size)!;
    act(() => previousObserver.intersect());
    await waitFor(() => expect(view.getByText(`${path} page 1`)).toBeTruthy());
    expect(requests.filter((request) => request.path === path)).toHaveLength(2);

    await act(async () => {
      fireEvent.click(view.getByRole("tab", { name: other }));
    });
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    // An entry queued before the panel closed must not fetch its hidden list.
    await act(async () => previousObserver.intersect());
    expect(requests.filter((request) => request.path === path)).toHaveLength(2);

    await act(async () => {
      fireEvent.click(view.getByRole("tab", { name: active }));
    });
    expect(view.getByText(`${path} page 1`)).toBeTruthy();
    expect(requests.filter((request) => request.path === path)).toHaveLength(2);

    act(() => observers.find((observer) => observer.elements.size)!.intersect());
    await waitFor(() => expect(view.getByText(`${path} page 2`)).toBeTruthy());
    expect(
      requests
        .filter((request) => request.path === path)
        .map(({ input }) => input.cursor),
    ).toEqual([undefined, 1, 2]);
  },
);
