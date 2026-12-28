import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import * as client from "@/app/_trpc/client";
import * as mutes from "@/hooks/useChatMutes";
import * as tavernActivity from "@/hooks/useTavernActivity";
import * as taverns from "@/hooks/useTaverns";
import * as banInfo from "@/layout/BanInfo";
import * as chatConversation from "@/layout/ChatConversation";
import ChatPanelBody from "@/layout/ChatPanelContent";
import * as prompt from "@/layout/NewConversationPrompt";
import {
  chatMentionsAtom,
  chatPanelAtom,
  chatTavernActivityAtom,
} from "@/libs/chatPanel";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

let queryClient: QueryClient;

const phonePanel = () => (
  <TrpcTestProviders
    client={fakeTrpcClient((path) => {
      if (path !== "comments.getUserConversations") throw new Error(path);
      return [];
    })}
    queryClient={queryClient}
  >
    <ChatPanelBody isPhone isWide={false} onToggleWide={() => {}} onClose={() => {}} />
  </TrpcTestProviders>
);

const mount = () => render(phonePanel());

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  Object.assign(vi.spyOn(client, "api" as never), { comments: testApi.comments });
  getDefaultStore().set(chatPanelAtom, { owner: "panel", tab: "tavern" });
  getDefaultStore().set(chatMentionsAtom, {});
  getDefaultStore().set(chatTavernActivityAtom, {});
  vi.spyOn(tavernActivity, "useTavernIds").mockReturnValue([
    { id: "global", title: "Global" },
    { id: "akikaze", title: "Akikaze" },
  ]);
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  getDefaultStore().set(chatPanelAtom, { owner: null, tab: "tavern" });
  getDefaultStore().set(chatMentionsAtom, {});
  getDefaultStore().set(chatTavernActivityAtom, {});
  vi.restoreAllMocks();
});

it("reconciles cleared inbox news when the phone chat list loads", async () => {
  const updateNotifications = vi.fn();
  const notifications = [
    { href: "/inbox", name: "2 messages", notificationCount: 2 },
    { href: "/news", name: "News" },
  ];
  mockUserContextValue({
    data: {
      userId: "reader",
      tutorialOn: true,
      chatMuted: false,
      mutedConversationIds: [],
      unmutedTavernIds: [],
    },
    notifications,
    updateNotifications,
  } as never);
  vi.spyOn(taverns, "useTaverns").mockReturnValue({
    availTaverns: ["Global"],
    isLoading: false,
  } as never);
  vi.spyOn(mutes, "useChatMutes").mockReturnValue({
    chatMuted: false,
    isSilenced: () => false,
  } as never);
  vi.spyOn(prompt, "NewConversationPrompt").mockReturnValue(<></>);
  const view = mount();
  expect(await view.findByText("No private messages yet.")).toBeTruthy();
  await waitFor(() =>
    expect(updateNotifications).toHaveBeenCalledWith(expect.any(Function)),
  );
  expect(updateNotifications.mock.calls[0]?.[0](notifications)).toEqual([
    notifications[1],
  ]);
});

it("shows new tavern messages per tavern on the phone chat list", () => {
  getDefaultStore().set(chatTavernActivityAtom, { global: 3, akikaze: 2 });
  getDefaultStore().set(chatMentionsAtom, { global: 1 });
  mockUserContextValue({
    data: {
      userId: "reader",
      tutorialOn: true,
      chatMuted: false,
      mutedConversationIds: [],
      unmutedTavernIds: ["global"],
    },
    notifications: [],
    updateNotifications: vi.fn(),
  } as never);
  vi.spyOn(taverns, "useTaverns").mockReturnValue({
    availTaverns: ["Global", "Akikaze"],
    isLoading: false,
  } as never);
  vi.spyOn(mutes, "useChatMutes").mockReturnValue({
    chatMuted: false,
    isSilenced: (id: string) => id === "akikaze",
  } as never);
  vi.spyOn(prompt, "NewConversationPrompt").mockReturnValue(<></>);
  const view = mount();
  expect(view.getByRole("button", { name: "Global, 3 unread" })).toBeTruthy();
  expect(view.getByRole("button", { name: "Akikaze, muted" })).toBeTruthy();
  expect(view.getByRole("tab", { name: /Chats/ }).textContent).toContain("3");
});

it("leaves a phone tavern when a profile refresh removes access", () => {
  mockUserContextValue({
    data: { userId: "reader", tutorialOn: true, unmutedTavernIds: ["global"] },
    notifications: [],
    updateNotifications: vi.fn(),
  } as never);
  const available = {
    availTaverns: ["Global", "Akikaze"],
    localTavern: "Akikaze",
    canAccessGlobal: true,
    isStaff: true,
    isLoading: false,
  };
  const useTaverns = vi.spyOn(taverns, "useTaverns").mockReturnValue(available);
  vi.spyOn(mutes, "useChatMutes").mockReturnValue({
    chatMuted: false,
    isSilenced: () => false,
  } as never);
  vi.spyOn(prompt, "NewConversationPrompt").mockReturnValue(null);
  vi.spyOn(chatConversation, "ChatConversation").mockImplementation(
    ({ convoTitle }) => <div>{convoTitle} Tavern</div>,
  );
  const view = mount();
  fireEvent.click(view.getByRole("button", { name: "Global" }));
  expect(view.getByText("Global Tavern")).toBeTruthy();
  useTaverns.mockReturnValue({
    ...available,
    isStaff: false,
    availTaverns: ["Akikaze"],
    canAccessGlobal: false,
  });
  view.rerender(phonePanel());
  expect(view.queryByText("Global Tavern")).toBeNull();
  expect(view.getByText("Akikaze Tavern")).toBeTruthy();
});

for (const restriction of [
  { label: "banned", isBanned: true, isSilenced: false },
  { label: "silenced", isBanned: false, isSilenced: true },
]) {
  it(`hides direct messaging in Inbox and shows ban info in Tavern for ${restriction.label} users`, async () => {
    getDefaultStore().set(chatPanelAtom, {
      owner: "panel",
      tab: "inbox",
      conversationId: "ticket-convo",
    });
    mockUserContextValue({
      data: {
        userId: "reader",
        role: "USER",
        tutorialOn: true,
        chatMuted: false,
        mutedConversationIds: [],
        unmutedTavernIds: [],
        isBanned: restriction.isBanned,
        isSilenced: restriction.isSilenced,
      },
      notifications: [],
      updateNotifications: vi.fn(),
    } as never);
    vi.spyOn(taverns, "useTaverns").mockReturnValue({
      availTaverns: ["Global"],
      localTavern: "Global",
      canAccessGlobal: true,
      isLoading: false,
    } as never);
    vi.spyOn(mutes, "useChatMutes").mockReturnValue({
      chatMuted: false,
      isSilenced: () => false,
    } as never);
    const promptSpy = vi.spyOn(prompt, "NewConversationPrompt").mockReturnValue(null);
    const banInfoSpy = vi
      .spyOn(banInfo, "default")
      .mockReturnValue(<div>Restricted tavern</div>);
    const chatConvoSpy = vi
      .spyOn(chatConversation, "ChatConversation")
      .mockReturnValue(<div />);
    const view = render(
      <TrpcTestProviders
        client={fakeTrpcClient((path) => {
          if (path !== "comments.getUserConversations") throw new Error(path);
          return [
            {
              id: "ticket-convo",
              title: "Support ticket",
              updatedAt: new Date(),
              users: [
                {
                  userId: "reader",
                  lastReadAt: new Date(),
                  userData: { username: "Reader", avatar: null },
                },
              ],
            },
          ];
        })}
        queryClient={queryClient}
      >
        <ChatPanelBody
          isPhone={false}
          isWide={false}
          onToggleWide={() => {}}
          onClose={() => {}}
        />
      </TrpcTestProviders>,
    );
    await waitFor(() => expect(chatConvoSpy).toHaveBeenCalled());
    expect(chatConvoSpy.mock.calls[0]?.[0].onMessageUser).toBeUndefined();
    expect(promptSpy.mock.calls[0]?.[0].compact).toBe(true);

    // Switching to Tavern still renders cleanly without exposing tavern messaging.
    chatConvoSpy.mockClear();
    act(() => {
      getDefaultStore().set(chatPanelAtom, { owner: "panel", tab: "tavern" });
    });
    expect(await view.findByText("Restricted tavern")).toBeTruthy();
    expect(banInfoSpy).toHaveBeenCalled();
    expect(chatConvoSpy.mock.calls.every((call) => !call[0].convoTitle)).toBe(true);
    expect(
      chatConvoSpy.mock.calls.every((call) => call[0].onMessageUser === undefined),
    ).toBe(true);
  });
}

it("passes direct messaging through to TavernPane for unrestricted users", async () => {
  getDefaultStore().set(chatPanelAtom, { owner: "panel", tab: "tavern" });
  mockUserContextValue({
    data: {
      userId: "reader",
      role: "USER",
      tutorialOn: true,
      chatMuted: false,
      mutedConversationIds: [],
      unmutedTavernIds: [],
      isBanned: false,
      isSilenced: false,
    },
    notifications: [],
    updateNotifications: vi.fn(),
  } as never);
  vi.spyOn(taverns, "useTaverns").mockReturnValue({
    availTaverns: ["Global"],
    localTavern: "Global",
    canAccessGlobal: true,
    isLoading: false,
  } as never);
  vi.spyOn(mutes, "useChatMutes").mockReturnValue({
    chatMuted: false,
    isSilenced: () => false,
  } as never);
  const chatConvoSpy = vi
    .spyOn(chatConversation, "ChatConversation")
    .mockReturnValue(<div />);
  render(
    <TrpcTestProviders
      client={fakeTrpcClient((path) => {
        throw new Error(path);
      })}
      queryClient={queryClient}
    >
      <ChatPanelBody
        isPhone={false}
        isWide={false}
        onToggleWide={() => {}}
        onClose={() => {}}
      />
    </TrpcTestProviders>,
  );
  await waitFor(() => expect(chatConvoSpy).toHaveBeenCalled());
  expect(chatConvoSpy.mock.calls[0]?.[0].convoTitle).toBe("Global");
  expect(chatConvoSpy.mock.calls[0]?.[0].onMessageUser).toEqual(expect.any(Function));
});
