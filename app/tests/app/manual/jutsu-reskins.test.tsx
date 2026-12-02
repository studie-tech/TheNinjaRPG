import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { cleanup, render, waitFor, within } from "@testing-library/react";
import * as navigation from "next/navigation";
import * as client from "@/app/_trpc/client";
import ManualJutsus from "@/app/[shell]/manual/jutsu/page";
import ManualJutsuReskins from "@/app/[shell]/manual/jutsu/reskins/page";
import * as ContentBox from "@/layout/ContentBox";
import * as ItemWithEffects from "@/layout/ItemWithEffects";
import * as pagination from "@/libs/pagination";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../../setup/trpc";
import { mockUserContextValue } from "../../setup/userContext";

let queryClient: QueryClient;
let requests: { path: string; input: Record<string, unknown> }[];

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
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  Object.assign(vi.spyOn(client, "api" as never), {
    jutsu: testApi.jutsu,
    useUtils: testApi.useUtils,
  });
  vi.spyOn(pagination, "useInfinitePagination").mockImplementation(() => undefined);
  vi.spyOn(navigation, "useRouter").mockReturnValue({ push: vi.fn() } as never);
  vi.spyOn(ContentBox, "default").mockImplementation(({ title, children }) => (
    <section aria-label={String(title)}>{children}</section>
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

it("lists reskin variants and player reskins on the reskins page", async () => {
  const view = renderPage(ManualJutsuReskins);
  const variants = view.getByRole("region", { name: "Reskin Variants" });
  const players = view.getByRole("region", { name: "Player Reskins" });
  await waitFor(() => expect(within(variants).getByText("Variant jutsu")).toBeTruthy());
  expect(ItemWithEffects.default).toHaveBeenCalledWith(
    expect.objectContaining({
      item: expect.objectContaining({ id: "variant" }),
      showCopy: "jutsu",
    }),
    undefined,
  );
  expect(within(variants).queryByText("Base jutsu")).toBeNull();
  await waitFor(() => expect(within(players).getByText("Player reskin")).toBeTruthy());
  expect(requests).toContainEqual({
    path: "jutsu.getAll",
    input: expect.objectContaining({ linkedReskins: "only" }),
  });
});
