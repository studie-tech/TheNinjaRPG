import { afterEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { fireEvent, render } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import * as client from "@/app/_trpc/client";
import { COST_SWAP_BLOODLINE } from "@/drizzle/constants";
import { SwapBloodline } from "@/layout/profileEdit/SwapBloodline";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

afterEach(() => vi.restoreAllMocks());

it("withholds a cached free swap until the current price loads on retry", async () => {
  mockUserContextValue({ data: { federalStatus: "GOLD", role: "USER" } });
  Object.assign(vi.spyOn(client, "api" as never), {
    bloodline: testApi.bloodline,
    useUtils: testApi.useUtils,
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const history = [{ id: "sands", name: "Sands of Time", rank: "A" }];
  const status = { federalStatus: "GOLD", availableAt: null, recentSwaps: [] };
  queryClient.setQueryData(
    getQueryKey(testApi.bloodline.getUserHistoricBloodlines, undefined, "query"),
    history,
  );
  queryClient.setQueryData(
    getQueryKey(testApi.bloodline.getSwapInfo, undefined, "query"),
    { ...status, isFree: true },
  );
  let fail = true;
  const trpc = fakeTrpcClient((path) => {
    if (path === "bloodline.getUserHistoricBloodlines") return history;
    if (fail) throw new Error("Price unavailable");
    return { ...status, federalStatus: "NONE", isFree: false };
  });
  const view = render(
    <TrpcTestProviders client={trpc} queryClient={queryClient}>
      <SwapBloodline />
    </TrpcTestProviders>,
  );
  try {
    expect(view.queryByText("Available now")).toBeNull();
    const retry = await view.findByRole("button", { name: "Try again" });
    expect(view.queryByText(/free with your Gold support/i)).toBeNull();
    expect(view.queryByText("Sands of Time")).toBeNull();
    fail = false;
    fireEvent.click(retry);
    expect(
      await view.findByText(`${COST_SWAP_BLOODLINE} reputation points`),
    ).toBeTruthy();
    expect(view.getByText("Sands of Time")).toBeTruthy();
  } finally {
    view.unmount();
    queryClient.clear();
  }
});
