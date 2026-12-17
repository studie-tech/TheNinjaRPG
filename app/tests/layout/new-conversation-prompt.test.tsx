import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render } from "@testing-library/react";
import type { Dispatch, SetStateAction } from "react";
import * as clientModule from "@/app/_trpc/client";
import * as modal from "@/layout/Modal";
import { NewConversationPrompt } from "@/layout/NewConversationPrompt";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";
import { mockUserContextValue } from "../setup/userContext";

beforeEach(() => installBrowserGlobals({ events: ["CustomEvent"] }));

afterEach(() => {
  cleanup();
  restoreBrowserGlobals();
  vi.restoreAllMocks();
});

function mockPromptDeps(overrides: { isBanned?: boolean; isSilenced?: boolean } = {}) {
  Object.assign(vi.spyOn(clientModule, "api" as never), {
    useUtils: () => ({
      comments: { getUserConversations: { invalidate: vi.fn() } },
    }),
    comments: {
      createConversation: {
        useMutation: () => ({ mutate: vi.fn(), isPending: false }),
      },
    },
  });
  mockUserContextValue({
    data: {
      userId: "me",
      role: "USER",
      level: 50,
      rank: "CHUNIN",
      isBanned: false,
      isSilenced: false,
      ...overrides,
    },
  } as never);
}

it("notifies its parent after a committed dialog change and preserves queued functional toggles", () => {
  mockPromptDeps();
  const events: boolean[] = [];
  let committed = false;
  vi.spyOn(modal, "default").mockImplementation(
    ({
      isOpen,
      setIsOpen,
    }: {
      isOpen: boolean;
      setIsOpen: Dispatch<SetStateAction<boolean>>;
    }) => {
      committed = false;
      return (
        <>
          <span
            ref={() => {
              committed = true;
            }}
          >
            {String(isOpen)}
          </span>
          <button
            type="button"
            onClick={() => {
              setIsOpen((current) => !current);
              setIsOpen((current) => !current);
            }}
          >
            Toggle twice
          </button>
          <button type="button" onClick={() => setIsOpen((current) => !current)}>
            Toggle once
          </button>
        </>
      );
    },
  );
  const queryClient = new QueryClient();
  const view = render(
    <QueryClientProvider client={queryClient}>
      <NewConversationPrompt
        newButton="New chat"
        onOpenChange={(open) => {
          expect(committed).toBe(true);
          events.push(open);
        }}
      />
    </QueryClientProvider>,
  );
  fireEvent.click(view.getByRole("button", { name: "Toggle twice" }));
  expect(events).toEqual([]);
  fireEvent.click(view.getByRole("button", { name: "Toggle once" }));
  expect(events).toEqual([true]);
  fireEvent.click(view.getByRole("button", { name: "Toggle twice" }));
  expect(events).toEqual([true]);
  fireEvent.click(view.getByRole("button", { name: "Toggle once" }));
  expect(events).toEqual([true, false]);
});

it.each([
  { compact: true, expectedText: "", expectedId: "" },
  { compact: false, expectedText: "Banned", expectedId: "conversation" },
])(
  "renders restricted state as a focusable inert button with tooltip (compact: $compact)",
  ({ compact, expectedText, expectedId }) => {
    mockPromptDeps({ isBanned: true });
    const queryClient = new QueryClient();
    const view = render(
      <QueryClientProvider client={queryClient}>
        <NewConversationPrompt compact={compact} newButton="New chat" />
      </QueryClientProvider>,
    );
    const label = "You are banned. You cannot start a conversation.";
    const button = view.getByRole("button", { name: label }) as HTMLButtonElement;
    expect(button.type).toBe("button");
    expect(button.disabled).toBe(false);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.id).toBe(expectedId);
    expect(button.textContent).toBe(expectedText);
    expect(fireEvent.click(button)).toBe(false);
    expect(view.queryByRole("dialog")).toBeNull();
    fireEvent.focus(button);
    expect(view.getByRole("tooltip").textContent).toContain(label);
  },
);

it.each([
  { compact: true, expectedId: "" },
  { compact: false, expectedId: "conversation" },
])(
  "omits the conversation trigger id on compact unrestricted prompts (compact: $compact)",
  ({ compact, expectedId }) => {
    mockPromptDeps();
    const queryClient = new QueryClient();
    const view = render(
      <QueryClientProvider client={queryClient}>
        <NewConversationPrompt compact={compact} newButton="New chat" />
      </QueryClientProvider>,
    );
    const button = view.getByRole("button", { name: "New chat" }) as HTMLButtonElement;
    expect(button.id).toBe(expectedId);
  },
);
