import { describe, expect, it } from "bun:test";
import { ACTION_LOG_RELATED_MSG_MAX_LENGTH } from "@/drizzle/constants";
import {
  clampActionLogText,
  matchesLogSearch,
  redactStaffActor,
} from "@/utils/actionLog";

describe("clampActionLogText", () => {
  it("leaves text within the column width untouched", () => {
    expect(clampActionLogText("Short reason")).toBe("Short reason");
    const exact = "a".repeat(ACTION_LOG_RELATED_MSG_MAX_LENGTH);
    expect(clampActionLogText(exact)).toBe(exact);
  });

  it("truncates long text to the relatedText column width", () => {
    const reason = `Updated attempted. Reason rejected by AI: ${"x".repeat(400)}`;
    const clamped = clampActionLogText(reason);
    expect(clamped).toHaveLength(ACTION_LOG_RELATED_MSG_MAX_LENGTH);
    expect(reason.startsWith(clamped)).toBe(true);
  });

  it("counts by code point and never splits a surrogate pair", () => {
    const text = "🍥".repeat(ACTION_LOG_RELATED_MSG_MAX_LENGTH + 10);
    const clamped = clampActionLogText(text);
    expect(Array.from(clamped)).toHaveLength(ACTION_LOG_RELATED_MSG_MAX_LENGTH);
    expect(clamped).toBe("🍥".repeat(ACTION_LOG_RELATED_MSG_MAX_LENGTH));
  });

  it("keeps emoji text that fits in code points even if UTF-16 length exceeds the limit", () => {
    const text = "🍥".repeat(150);
    expect(clampActionLogText(text)).toBe(text);
  });
});

describe("redactStaffActor", () => {
  const actor = {
    userId: "staff-id",
    username: "Mr.X",
    role: "MODERATOR" as const,
    avatar: null,
    avatarLight: "https://cdn/x.png",
  };
  const entry = {
    changes: ["Mr.X banned Mr.X2", "MrXX and Mr.X-ray stay"],
    relatedId: "target",
    relatedMsg: "Action by Mr.X",
    relatedImage: "https://cdn/target.png",
  };

  it("replaces whole-name matches only and keeps other images", () => {
    expect(redactStaffActor(entry, actor)).toEqual({
      changes: ["staff banned Mr.X2", "MrXX and Mr.X-ray stay"],
      relatedId: "target",
      relatedMsg: "Action by staff",
      relatedImage: "https://cdn/target.png",
    });
  });

  it("drops the actor's own avatar", () => {
    expect(
      redactStaffActor({ ...entry, relatedImage: "https://cdn/x.png" }, actor)
        .relatedImage,
    ).toBeNull();
  });

  it("returns player and self entries unchanged", () => {
    expect(redactStaffActor(entry, { ...actor, role: "USER" })).toBe(entry);
    expect(redactStaffActor({ ...entry, relatedId: "staff-id" }, actor).changes).toBe(
      entry.changes,
    );
    expect(redactStaffActor(entry, null)).toBe(entry);
  });
});

describe("matchesLogSearch", () => {
  const changes = ['Updated: {"title":"Fire_Ball 100%"}'];

  it("matches substrings case-insensitively against the JSON text", () => {
    expect(matchesLogSearch(changes, "fire_ball")).toBe(true);
    expect(matchesLogSearch(changes, "Water")).toBe(false);
  });

  it("reads % and _ as LIKE wildcards and \\ as their escape", () => {
    expect(matchesLogSearch(changes, "Updated%Ball")).toBe(true);
    expect(matchesLogSearch(changes, "Fire_Bal_")).toBe(true);
    expect(matchesLogSearch(changes, "100\\%")).toBe(true);
    expect(matchesLogSearch(changes, "Fire\\_Ball")).toBe(true);
    expect(matchesLogSearch(changes, "FireX\\_Ball")).toBe(false);
  });
});
