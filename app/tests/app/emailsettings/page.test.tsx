import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { onlineManager, QueryClient } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import * as navigation from "next/navigation";
import * as client from "@/app/_trpc/client";
import EmailReminderPage from "@/app/[shell]/emailsettings/page";
import * as ContentBox from "@/layout/ContentBox";
import * as toast from "@/libs/toast";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";
import { deferred } from "../../setup/deferred";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../../setup/trpc";

const link = { email: "ninja@example.com", secret: "s3cret" };
const reminderKey = getQueryKey(testApi.misc.getEmailReminder, link, "query");
const missingReminderMessage = "This email is not registered for email reminders.";
const missingReminder = { success: false, message: "Email reminder not found" };
const readReminder = vi.fn(async () => {
  if (!onlineManager.isOnline()) throw new Error("Offline");
  return reminder;
});
const toggleResult = {
  success: true,
  message: "Email reminders disabled successfully",
};
const toggleReminder = vi.fn(async (_input: unknown) =>
  reminder ? toggleResult : missingReminder,
);
const remove = vi.fn(async (_input: unknown) => {
  if (!reminder) return missingReminder;
  if (deleteResult.success) reminder = null;
  return deleteResult;
});
let reminder: {
  id: number;
  disabled: boolean;
  createdAt: Date;
  latestRejoinRequest: null;
} | null;
let deleteResult: { success: boolean; message: string };
let queryClient: QueryClient;

beforeEach(() => {
  installBrowserGlobals();
  readReminder.mockClear();
  toggleReminder.mockClear();
  remove.mockClear();
  reminder = {
    id: 1,
    disabled: false,
    createdAt: new Date(),
    latestRejoinRequest: null,
  };
  deleteResult = { success: true, message: "Email reminder deleted successfully" };
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => undefined);
  vi.spyOn(navigation, "useSearchParams").mockReturnValue(
    new URLSearchParams(link) as never,
  );
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => (
    <div>{children}</div>
  ));
  Object.assign(vi.spyOn(client, "api" as never), {
    misc: testApi.misc,
  });
});

afterEach(async () => {
  cleanup();
  queryClient.clear();
  onlineManager.setOnline(true);
  await flushRadixFocus();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

const page = () => (
  <TrpcTestProviders
    client={fakeTrpcClient((path, input) => {
      if (path === "misc.getEmailReminder") return readReminder();
      if (path === "misc.deleteEmailReminder") return remove(input);
      if (path === "misc.toggleEmailReminder") return toggleReminder(input);
      throw new Error(`Unexpected email reminder operation: ${path}`);
    })}
    queryClient={queryClient}
  >
    <EmailReminderPage />
  </TrpcTestProviders>
);

const renderPage = () => render(page());

const openDeleteDialog = async (view: ReturnType<typeof renderPage>) => {
  fireEvent.click(await view.findByRole("button", { name: "Delete" }));
  const prompt = await view.findByText(
    /Are you sure you want to delete this email reminder\?/,
  );
  const dialog = prompt.closest<HTMLElement>('[role="dialog"], [role="alertdialog"]')!;
  expect(dialog).not.toBeNull();
  expect(remove).not.toHaveBeenCalled();
  return dialog;
};

const confirmDelete = async (view: ReturnType<typeof renderPage>) => {
  const dialog = await openDeleteDialog(view);
  await act(async () => {
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
  });
};

it("updates only the disabled flag after a confirmed toggle without rereading", async () => {
  const view = renderPage();
  fireEvent.click(await view.findByRole("switch"));
  expect(await view.findByText("Disabled")).toBeTruthy();
  expect(toggleReminder).toHaveBeenCalledWith({ ...link, disabled: true });
  expect(queryClient.getQueryData(reminderKey)).toEqual({
    ...reminder,
    disabled: true,
  });
  expect(readReminder).toHaveBeenCalledTimes(1);
});

it("rechecks the link if its cached revision changes during a toggle", async () => {
  const pending = deferred<typeof toggleResult>();
  toggleReminder.mockReturnValueOnce(pending.promise);
  const view = renderPage();
  fireEvent.click(await view.findByRole("switch"));
  await waitFor(() => expect(toggleReminder).toHaveBeenCalledTimes(1));
  queryClient.setQueryData(reminderKey, { ...reminder, disabled: true });
  reminder = null;
  pending.resolve(toggleResult);
  expect((await view.findByRole("alert")).textContent).toBe(missingReminderMessage);
  expect(readReminder).toHaveBeenCalledTimes(2);
  expect(queryClient.getQueryData(reminderKey)).toBeNull();
});

it("deletes the reminder only after the deletion is confirmed", async () => {
  const view = renderPage();
  await confirmDelete(view);
  await waitFor(() => expect(remove).toHaveBeenCalledTimes(1));
  expect(remove).toHaveBeenCalledWith(link);
  expect((await view.findByRole("status")).textContent).toBe(deleteResult.message);
  expect(queryClient.getQueryData(reminderKey)).toBeNull();
  expect(readReminder).toHaveBeenCalledTimes(1);
  expect(view.queryByText(/There was a problem loading/)).toBeNull();
  expect(view.queryByRole("button", { name: "Delete" })).toBeNull();
});

it("closes an open delete confirmation when switching to another cached reminder", async () => {
  const view = renderPage();
  const dialog = await openDeleteDialog(view);
  const other = { email: "other@example.com", secret: "another" };
  reminder = { ...reminder!, id: 2 };
  queryClient.setQueryData(
    getQueryKey(testApi.misc.getEmailReminder, other, "query"),
    reminder,
  );
  vi.spyOn(navigation, "useSearchParams").mockReturnValue(
    new URLSearchParams(other) as never,
  );
  view.rerender(page());

  expect(view.getByText(other.email)).toBeTruthy();
  expect(dialog.isConnected).toBe(false);
  await confirmDelete(view);
  expect((await view.findByRole("status")).textContent).toBe(deleteResult.message);
  expect(remove).toHaveBeenCalledTimes(1);
  expect(remove).toHaveBeenCalledWith(other);
});

it("rechecks the link if its cached revision changes during deletion", async () => {
  const pending = deferred<typeof deleteResult>();
  remove.mockReturnValueOnce(pending.promise);
  const view = renderPage();
  await confirmDelete(view);
  queryClient.setQueryData(reminderKey, { ...reminder, disabled: true });
  reminder = null;
  pending.resolve(deleteResult);
  expect((await view.findByRole("status")).textContent).toBe(deleteResult.message);
  expect(readReminder).toHaveBeenCalledTimes(2);
  expect(queryClient.getQueryData(reminderKey)).toBeNull();
});

it.each(["toggle", "deletion"])(
  "applies a delayed %s only to the original link",
  async (action) => {
    const isDeletion = action === "deletion";
    const pending = deferred<typeof deleteResult>();
    const view = renderPage();
    if (isDeletion) {
      remove.mockReturnValueOnce(pending.promise);
      await confirmDelete(view);
    } else {
      toggleReminder.mockReturnValueOnce(pending.promise);
      fireEvent.click(await view.findByRole("switch"));
    }
    expect(await view.findByText("Loading email reminder settings")).toBeTruthy();
    const other = isDeletion
      ? { ...link, secret: "another" }
      : { ...link, email: "other@example.com" };
    vi.spyOn(navigation, "useSearchParams").mockReturnValue(
      new URLSearchParams(other) as never,
    );
    view.rerender(page());
    const previousCursor = document.body.style.cursor;
    try {
      document.body.style.cursor = "progress";
      expect(await view.findByRole("switch")).toBeTruthy();
      pending.resolve(isDeletion ? deleteResult : toggleResult);
      await waitFor(() =>
        expect(queryClient.getQueryData(reminderKey)).toEqual(
          isDeletion ? null : { ...reminder, disabled: true },
        ),
      );
      expect(document.body.style.cursor).toBe("progress");
    } finally {
      document.body.style.cursor = previousCursor;
    }
    expect(view.queryByRole("status")).toBeNull();
    expect(view.getByRole("switch").getAttribute("aria-checked")).toBe("true");
    expect(
      queryClient.getQueryData(
        getQueryKey(testApi.misc.getEmailReminder, other, "query"),
      ),
    ).toEqual(reminder);
    expect(readReminder).toHaveBeenCalledTimes(2);
  },
);

it("keeps the reminder controls available after a rejected deletion", async () => {
  deleteResult = { success: false, message: "Failed to delete email reminder" };
  const view = renderPage();
  await confirmDelete(view);
  await waitFor(() =>
    expect(toast.showMutationToast).toHaveBeenCalledWith(deleteResult, {
      hideSuccess: true,
    }),
  );
  expect(await view.findByRole("button", { name: "Delete" })).toBeDefined();
  expect(view.queryByText("Email reminder deleted successfully")).toBeNull();
});

it("reports a missing reminder when no deletion has succeeded", async () => {
  reminder = null;
  const view = renderPage();
  expect(await view.findByText(/There was a problem loading/)).toBeDefined();
  expect(view.queryByText("Email reminder deleted successfully")).toBeNull();
});

it("removes the address and controls when a reminder is cleared while away", async () => {
  const view = renderPage();
  expect(await view.findByText("ninja@example.com")).toBeTruthy();
  reminder = null;
  await act(async () => queryClient.getQueryCache().onFocus());
  expect((await view.findByRole("alert")).textContent).toBe(missingReminderMessage);
  expect(view.queryByText(/ninja@example.com/)).toBeNull();
  expect(view.queryByRole("switch")).toBeNull();
});

it.each([
  "email=ninja+tag@example.com&secret=s3cret",
  "email=ninja@example.com",
  "secret=s3cret",
])("rejects invalid reminder links without fetching (%s)", async (params) => {
  vi.spyOn(navigation, "useSearchParams").mockReturnValue(
    new URLSearchParams(params) as never,
  );
  const view = renderPage();
  expect((await view.findByRole("alert")).textContent).toBe(
    "This email reminder link is invalid.",
  );
  expect(view.queryByRole("button", { name: "Retry" })).toBeNull();
  expect(readReminder).not.toHaveBeenCalled();
});

it("loads a reminder link with an encoded plus in the address", async () => {
  vi.spyOn(navigation, "useSearchParams").mockReturnValue(
    new URLSearchParams("email=ninja%2Btag@example.com&secret=s3cret") as never,
  );
  const view = renderPage();
  expect(await view.findByText("ninja+tag@example.com")).toBeTruthy();
});

it("offers retry instead of reporting a missing reminder on an offline visit", async () => {
  onlineManager.setOnline(false);
  const view = renderPage();
  expect(await view.findByRole("button", { name: "Retry" })).toBeTruthy();
  expect(view.queryByText(missingReminderMessage)).toBeNull();

  onlineManager.setOnline(true);
  expect(await view.findByRole("switch")).toBeTruthy();
});

it("hides stale settings if the connection drops during a rejected toggle", async () => {
  const pending = deferred<typeof toggleResult>();
  toggleReminder.mockReturnValueOnce(pending.promise);
  const view = renderPage();
  fireEvent.click(await view.findByRole("switch"));
  await waitFor(() => expect(toggleReminder).toHaveBeenCalledTimes(1));

  onlineManager.setOnline(false);
  pending.resolve(missingReminder);
  const retry = await view.findByRole("button", { name: "Retry" });
  expect(view.queryByText(/ninja@example.com/)).toBeNull();
  expect(view.queryByRole("switch")).toBeNull();
  expect(view.queryByRole("button", { name: "Delete" })).toBeNull();

  const refresh = deferred<null>();
  readReminder.mockReturnValueOnce(refresh.promise);
  onlineManager.setOnline(true);
  await waitFor(() => expect(retry.hasAttribute("disabled")).toBe(true));
  expect(view.queryByText(/ninja@example.com/)).toBeNull();
  expect(view.queryByRole("switch")).toBeNull();
  refresh.resolve(null);
  expect((await view.findByRole("alert")).textContent).toBe(missingReminderMessage);
});

it("keeps stale settings hidden while checking a rejected toggle and retrying a failed read", async () => {
  const view = renderPage();
  const toggle = await view.findByRole("switch");
  reminder = null;
  const refresh = deferred<null>();
  readReminder.mockReturnValueOnce(refresh.promise);
  fireEvent.click(toggle);
  expect(await view.findByText("Loading email reminder settings")).toBeTruthy();
  expect(view.queryByText(/ninja@example.com/)).toBeNull();

  refresh.reject(new Error("Reminder lookup failed"));
  const retry = await view.findByRole("button", { name: "Retry" });
  expect(view.queryByText(missingReminderMessage)).toBeNull();
  expect(view.queryByText(/ninja@example.com/)).toBeNull();
  expect(view.queryByRole("switch")).toBeNull();
  expect(view.queryByRole("button", { name: "Delete" })).toBeNull();

  fireEvent.click(retry);
  expect((await view.findByRole("alert")).textContent).toBe(missingReminderMessage);
});

it.each(["toggle", "delete"])(
  "clears a revoked reminder when a %s is rejected without a focus change",
  async (action) => {
    const view = renderPage();
    expect(await view.findByText("ninja@example.com")).toBeTruthy();
    reminder = null;
    if (action === "delete") {
      await confirmDelete(view);
    } else {
      fireEvent.click(view.getByRole("switch"));
    }
    expect((await view.findByRole("alert")).textContent).toBe(missingReminderMessage);
    expect(toast.showMutationToast).toHaveBeenCalledWith(missingReminder, {
      hideSuccess: true,
    });
    expect(view.queryByText(/ninja@example.com/)).toBeNull();
    expect(view.queryByRole("switch")).toBeNull();
    expect(view.queryByRole("button", { name: "Delete" })).toBeNull();
  },
);
