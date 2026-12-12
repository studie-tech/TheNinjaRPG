import { expect, it } from "bun:test";
import type { RouterOutputs } from "@/app/_trpc/client";
import {
  applyConversationRead,
  applyConversationStaffConcern,
  clearInboxNotifications,
  confirmPostedConversationComment,
  incrementInboxNotifications,
  isInboxDeliveryAfterProfile,
  matchesConversationSearch,
} from "@/deltas/chat";
import { getInboxNews, isConversationUnread } from "@/libs/chatPanel";
import type { NavBarDropdownLink } from "@/libs/menus";

it("counts a delivered message in the inbox notice the profile builds, keeping other notices", () => {
  const news: NavBarDropdownLink = { href: "/news", name: "1 news", color: "blue" };
  const first = incrementInboxNotifications([news]);
  expect(first).toEqual([
    news,
    { href: "/inbox", name: "1 messages", color: "hidden", notificationCount: 1 },
  ]);
  expect(first[0]).toBe(news);
  const second = incrementInboxNotifications(first);
  expect(getInboxNews(second)).toBe(2);
  expect(second.find((link) => link.href === "/inbox")?.name).toBe("2 messages");
  expect(second).toHaveLength(2);
  expect(getInboxNews(incrementInboxNotifications(undefined))).toBe(1);
  // A list read acknowledging the incremented count clears it.
  expect(clearInboxNotifications(second, 2)).toEqual([news]);
  expect(clearInboxNotifications(second, 1)).toBe(second);
});

it("counts a delivery locally only when it was counted clearly after the profile read", () => {
  expect(isInboxDeliveryAfterProfile(1_000, 5_000)).toBe(true);
  expect(isInboxDeliveryAfterProfile(4_500, 5_000)).toBe(false);
  expect(isInboxDeliveryAfterProfile(6_000, 5_000)).toBe(false);
  expect(isInboxDeliveryAfterProfile(undefined, 5_000)).toBe(false);
  expect(isInboxDeliveryAfterProfile(1_000, undefined)).toBe(false);
});

it("keeps newer activity unread and preserves later confirmed reads and unrelated conversations", () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 10, 1, 12, minute));
  const conversations = [
    { id: "chat", updatedAt: at(4), lastReadAt: at(1) },
    { id: "other", updatedAt: at(2), lastReadAt: at(1) },
  ] as RouterOutputs["comments"]["getUserConversations"];
  const read = applyConversationRead(conversations, "chat", at(3))!;
  expect(read[0]?.lastReadAt).toEqual(at(3));
  expect(isConversationUnread(read[0]!)).toBe(true);
  expect(read[1]).toBe(conversations[1]);
  const latest = applyConversationRead(read, "chat", at(5))!;
  expect(isConversationUnread(latest[0]!)).toBe(false);
  expect(applyConversationRead(latest, "chat", at(2))?.[0]).toBe(latest[0]);
});

it("matches a live comment by content or author name, ignoring case, like the server search", () => {
  const comment = { content: "Meet at the <b>Gate</b>", username: "Pathfinder" };
  expect(matchesConversationSearch("", comment)).toBe(true);
  expect(matchesConversationSearch("  ", comment)).toBe(true);
  expect(matchesConversationSearch("gate", comment)).toBe(true);
  expect(matchesConversationSearch("FINDER", comment)).toBe(true);
  expect(matchesConversationSearch("ramen", comment)).toBe(false);
});

it.each(["%", "_", "\\"])(
  "matches %j literally in content or author names",
  (symbol) => {
    expect(
      matchesConversationSearch(symbol, {
        content: "Another message",
        username: "Peer",
      }),
    ).toBe(false);
    expect(
      matchesConversationSearch(symbol, {
        content: `Found ${symbol}`,
        username: "Peer",
      }),
    ).toBe(true);
    expect(
      matchesConversationSearch(symbol, {
        content: "Another message",
        username: `Peer${symbol}`,
      }),
    ).toBe(true);
  },
);

it("confirms only the matching optimistic ID and canonical content without overwriting a notice", () => {
  const other = { id: "other", staffConcern: false };
  const current = {
    pages: [
      { convo: { id: "chat" }, data: [{ id: "pending", staffConcern: true }, other] },
    ],
    pageParams: [null],
  } as unknown as Parameters<typeof confirmPostedConversationComment>[0];
  const confirmed = confirmPostedConversationComment(current, "pending", {
    commentId: "saved",
    content: "<p>Canonical saved message</p>",
  });
  expect(confirmed?.pages[0]?.data[0]?.id).toBe("saved");
  expect(confirmed?.pages[0]?.data[0]?.content).toBe("<p>Canonical saved message</p>");
  expect(confirmed?.pages[0]?.data[0]?.staffConcern).toBe(true);
  expect(confirmed?.pages[0]?.data[1]).toBe(current?.pages[0]?.data[1]);
  expect(current?.pages[0]?.data[0]?.staffConcern).toBe(true);
  expect(
    confirmPostedConversationComment(undefined, "pending", {
      commentId: "saved",
    }),
  ).toBeUndefined();
});

it("patches only the analyzed message and keeps unrelated rows and duplicate events stable", () => {
  const old = { id: "message", content: "Old text", staffConcern: false };
  const current = {
    pages: [{ convo: { id: "chat" }, data: [old] }],
    pageParams: [null],
  } as unknown as Parameters<typeof applyConversationStaffConcern>[0];
  expect(applyConversationStaffConcern(current, "other", "message", old.content)).toBe(
    current,
  );
  expect(applyConversationStaffConcern(current, "chat", "missing", old.content)).toBe(
    current,
  );
  expect(applyConversationStaffConcern(current, "chat", "message", "Edited text")).toBe(
    current,
  );
  const patched = applyConversationStaffConcern(
    current,
    "chat",
    "message",
    old.content,
  );
  expect(patched.pages[0]?.data[0]?.staffConcern).toBe(true);
  expect(old.staffConcern).toBe(false);
  expect(applyConversationStaffConcern(patched, "chat", "message", old.content)).toBe(
    patched,
  );
});
