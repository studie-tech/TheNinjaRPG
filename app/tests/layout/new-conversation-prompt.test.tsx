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

it("notifies its parent after a committed dialog change and preserves queued functional toggles", () => {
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
    },
  } as never);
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

it("renders compact restricted state as a focusable circular icon button that stays inert on click", () => {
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
      isBanned: true,
      isSilenced: false,
    },
  } as never);
  const queryClient = new QueryClient();
  const view = render(
    <QueryClientProvider client={queryClient}>
      <NewConversationPrompt compact newButton="New chat" />
    </QueryClientProvider>,
  );
  const button = view.getByRole("button", {
    name: "You are banned. You cannot start a conversation.",
  }) as HTMLButtonElement;
  expect(button.type).toBe("button");
  expect(button.disabled).toBe(false);
  expect(button.getAttribute("aria-disabled")).toBe("true");
  expect(button.textContent).toBe("");
  expect(button.className).toContain("h-[36px]");
  expect(button.className).toContain("w-auto");
  expect(button.className).toContain("aspect-square");
  expect(button.className).not.toContain("w-[36px]");
  expect(button.className).not.toContain("w-9");
  expect(button.className).toContain("cursor-not-allowed");
  expect(button.className).toContain("opacity-50");
  expect(button.className).toContain("hover:bg-background");
  expect(button.className).toContain("hover:text-foreground");
  expect(fireEvent.click(button)).toBe(false);
  expect(view.queryByRole("dialog")).toBeNull();
  fireEvent.focus(button);
  expect(view.getByRole("tooltip").textContent).toContain(
    "You are banned. You cannot start a conversation.",
  );
});

it("renders full restricted state as a focusable aria-disabled button with label", () => {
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
      isBanned: true,
      isSilenced: false,
    },
  } as never);
  const queryClient = new QueryClient();
  const view = render(
    <QueryClientProvider client={queryClient}>
      <NewConversationPrompt newButton="New chat" />
    </QueryClientProvider>,
  );
  const button = view.getByRole("button", {
    name: "You are banned. You cannot start a conversation.",
  }) as HTMLButtonElement;
  expect(button.type).toBe("button");
  expect(button.disabled).toBe(false);
  expect(button.getAttribute("aria-disabled")).toBe("true");
  expect(button.textContent).toBe("Banned");
  expect(button.className).toContain("cursor-not-allowed");
  expect(button.className).toContain("opacity-50");
  expect(button.className).toContain("hover:bg-background");
  expect(button.className).toContain("hover:text-foreground");
  expect(fireEvent.click(button)).toBe(false);
  expect(view.queryByRole("dialog")).toBeNull();
});
