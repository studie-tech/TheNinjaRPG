import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as navigation from "next/navigation";
import * as client from "@/app/_trpc/client";
import * as ContentBox from "@/layout/ContentBox";
import { ProfileSharing } from "@/layout/ProfileSharing";
import * as pagination from "@/libs/pagination";
import * as toast from "@/libs/toast";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";
import { testRouter } from "../setup/router";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

const queryClients: QueryClient[] = [];

beforeEach(() => {
  installBrowserGlobals({ resizeObserver: true });
  vi.spyOn(pagination, "useInfinitePagination").mockImplementation(() => undefined);
  vi.spyOn(navigation, "useRouter").mockReturnValue(testRouter("profile-sharing"));
  Object.assign(vi.spyOn(client, "api" as never), {
    profile: testApi.profile,
    linkPromotion: testApi.linkPromotion,
    useUtils: testApi.useUtils,
  });
  mockUserContextValue({ data: { userId: "promoter", role: "USER", votes: {} } });
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => undefined);
  vi.spyOn(ContentBox, "default").mockImplementation(
    ({ title, children, topRightContent, initialBreak }) => (
      <section aria-label={title} data-initial-break={initialBreak}>
        <h2>{title}</h2>
        {topRightContent}
        {children}
      </section>
    ),
  );
});

afterEach(() => {
  cleanup();
  for (const queryClient of queryClients.splice(0)) queryClient.clear();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

const setup = (
  submit = vi.fn((_input: unknown) => ({ success: true, message: "Submitted" })),
) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClients.push(queryClient);
  const trpcClient = fakeTrpcClient((path, input) => {
    if (path === "profile.getPublicUsers" || path === "linkPromotion.getLinkPromotions")
      return { data: [], nextCursor: null };
    if (path === "profile.getRecruitMilestones") return [];
    if (path === "profile.getRecruitmentRewards") return { data: [], nextCursor: null };
    if (path === "linkPromotion.submitLinkPromotion") return submit(input as never);
    throw new Error(`Unexpected procedure ${path}`);
  });
  return {
    ...render(
      <TrpcTestProviders client={trpcClient} queryClient={queryClient}>
        <ProfileSharing />
      </TrpcTestProviders>,
    ),
    submit,
  };
};

it("keeps the guide visible below recruitment when switching recruitment tabs", async () => {
  const view = setup();
  expect(view.queryByRole("button", { name: "Guide" })).toBeNull();
  const sections = view.getAllByRole("region");
  expect(sections.map((section) => section.getAttribute("aria-label"))).toEqual([
    "TNR Promotion",
    "Recruitment",
    "Promotion Guide",
  ]);
  expect(sections[2]?.getAttribute("data-initial-break")).toBe("true");
  fireEvent.click(view.getByRole("button", { name: /^Rewards$/ }));
  expect(view.getByRole("heading", { name: "Promotion Guide" })).toBeTruthy();
  expect(view.getByLabelText("Direct link to your public promotion")).toBeTruthy();
});

it("blocks channel links and requires confirmation before submitting a public post", async () => {
  const view = setup();
  const input = view.getByLabelText("Direct link to your public promotion");
  const submit = view.getByRole("button", { name: "Submit promotion" });
  fireEvent.change(input, { target: { value: "https://discord.com/channels/1/2" } });
  fireEvent.click(submit);
  expect(
    await view.findByText(/Messages, channel links and invites require membership/),
  ).toBeTruthy();
  expect(view.submit).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: "https://example.com/public-post" } });
  fireEvent.click(submit);
  expect(
    await view.findByText(/Check the link while signed out and confirm/),
  ).toBeTruthy();
  expect(view.submit).not.toHaveBeenCalled();
  fireEvent.click(view.getByRole("checkbox"));
  fireEvent.click(submit);
  await waitFor(() =>
    expect(view.submit).toHaveBeenCalledWith({
      url: "https://example.com/public-post",
      isPublic: true,
    }),
  );
  await waitFor(() => expect((input as HTMLInputElement).value).toBe(""));
});

it("retains rejected input and displays the server's reason beside the URL", async () => {
  const submit = vi.fn((_input: unknown) => ({
    success: false,
    message: "URL already submitted",
  }));
  const view = setup(submit);
  const input = view.getByLabelText(
    "Direct link to your public promotion",
  ) as HTMLInputElement;
  fireEvent.change(input, { target: { value: "https://example.com/public-post" } });
  fireEvent.click(view.getByRole("checkbox"));
  fireEvent.click(view.getByRole("button", { name: "Submit promotion" }));
  expect(await view.findByText("URL already submitted")).toBeTruthy();
  expect(input.value).toBe("https://example.com/public-post");
  expect(
    (view.getByRole("button", { name: "Submit promotion" }) as HTMLButtonElement)
      .disabled,
  ).toBe(false);
});

it("requires a fresh public-access confirmation when the link changes", async () => {
  const view = setup();
  const input = view.getByLabelText("Direct link to your public promotion");
  const confirmation = view.getByRole("checkbox");
  fireEvent.change(input, { target: { value: "https://example.com/first-post" } });
  fireEvent.click(confirmation);
  expect(confirmation.getAttribute("aria-checked")).toBe("true");
  fireEvent.change(input, { target: { value: "https://example.com/another-post" } });
  expect(confirmation.getAttribute("aria-checked")).toBe("false");
  fireEvent.click(view.getByRole("button", { name: "Submit promotion" }));
  expect(
    await view.findByText(/Check the link while signed out and confirm/),
  ).toBeTruthy();
  expect(view.submit).not.toHaveBeenCalled();
});
