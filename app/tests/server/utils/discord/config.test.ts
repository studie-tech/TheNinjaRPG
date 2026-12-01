import { describe, expect, it, vi } from "bun:test";
import {
  getDiscordConfig,
  isDiscordLinkingEnabled,
  parseRankRoleIds,
  parseTokenKey,
  parseVillageRoleIds,
  resetDiscordConfigWarnings,
} from "@/server/utils/discord/config";
import { restoreEnvAfterEach } from "../../../setup/env";

const KEYS = [
  "DISCORD_LINKING_ENABLED",
  "DISCORD_CLIENT_ID",
  "DISCORD_CLIENT_SECRET",
  "DISCORD_BOT_TOKEN",
  "DISCORD_GUILD_ID",
  "DISCORD_VERIFIED_ROLE_ID",
  "DISCORD_VILLAGE_ROLE_IDS",
  "DISCORD_RANK_ROLE_IDS",
  "DISCORD_TOKEN_ENCRYPTION_KEY",
  "NEXT_PUBLIC_BASE_URL",
] as const;
restoreEnvAfterEach(...KEYS);

const configure = (overrides: Partial<Record<(typeof KEYS)[number], string>> = {}) => {
  Object.assign(process.env, {
    DISCORD_LINKING_ENABLED: "true",
    DISCORD_CLIENT_ID: "1111111111111111111",
    DISCORD_CLIENT_SECRET: "secret",
    DISCORD_BOT_TOKEN: "bot",
    DISCORD_GUILD_ID: "2222222222222222222",
    DISCORD_TOKEN_ENCRYPTION_KEY: "a".repeat(64),
    NEXT_PUBLIC_BASE_URL: "https://www.theninja-rpg.com/",
    ...overrides,
  });
};

describe("getDiscordConfig", () => {
  it("is off unless the flag is exactly true", () => {
    configure({ DISCORD_LINKING_ENABLED: "false" });
    expect(isDiscordLinkingEnabled()).toBe(false);
    configure({ DISCORD_LINKING_ENABLED: "1" });
    expect(isDiscordLinkingEnabled()).toBe(false);
    configure();
    expect(isDiscordLinkingEnabled()).toBe(true);
  });

  it("is off while any required value is missing", () => {
    for (const key of [
      "DISCORD_CLIENT_ID",
      "DISCORD_CLIENT_SECRET",
      "DISCORD_BOT_TOKEN",
      "DISCORD_GUILD_ID",
      "DISCORD_TOKEN_ENCRYPTION_KEY",
    ] as const) {
      configure();
      delete process.env[key];
      expect(getDiscordConfig()).toBeNull();
    }
    configure({ DISCORD_TOKEN_ENCRYPTION_KEY: "too-short" });
    expect(getDiscordConfig()).toBeNull();
  });

  it("derives the redirect URI and optional roles", () => {
    configure({
      DISCORD_VERIFIED_ROLE_ID: "3333333333333333333",
      DISCORD_VILLAGE_ROLE_IDS: JSON.stringify({ village1: "4444444444444444444" }),
      DISCORD_RANK_ROLE_IDS: JSON.stringify({ GENIN: "5555555555555555555" }),
    });
    const config = getDiscordConfig();
    expect(config?.redirectUri).toBe(
      "https://www.theninja-rpg.com/api/discord/callback",
    );
    expect(config?.verifiedRoleId).toBe("3333333333333333333");
    expect(config?.villageRoleIds).toEqual({ village1: "4444444444444444444" });
    expect(config?.rankRoleIds).toEqual({ GENIN: "5555555555555555555" });
  });

  it("warns once while linking is on but no rank role is mapped", () => {
    resetDiscordConfigWarnings();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      configure({ DISCORD_RANK_ROLE_IDS: "" });
      expect(getDiscordConfig()?.rankRoleIds).toEqual({});
      getDiscordConfig();
      const noRoles = warn.mock.calls.filter(([message]) =>
        String(message).includes("maps no rank roles"),
      );
      expect(noRoles).toHaveLength(1);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("parsers", () => {
  it("ignores invalid village role mappings", () => {
    expect(parseVillageRoleIds(undefined)).toEqual({});
    expect(parseVillageRoleIds("not json")).toEqual({});
    expect(parseVillageRoleIds("[1,2]")).toEqual({});
    expect(
      parseVillageRoleIds(
        JSON.stringify({ a: "4444444444444444444", b: 5, c: "role" }),
      ),
    ).toEqual({ a: "4444444444444444444" });
  });

  it("keeps only known rank keys, matched case-insensitively", () => {
    expect(parseRankRoleIds(undefined)).toEqual({});
    expect(parseRankRoleIds("not json")).toEqual({});
    expect(
      parseRankRoleIds(
        JSON.stringify({
          genin: "4444444444444444444",
          "Outlaw  Chunin": "5555555555555555555",
          "ELITE JONIN": "6666666666666666666",
          NONE: "7777777777777777777",
          KAGE: "8888888888888888888",
          JONIN: "role",
        }),
      ),
    ).toEqual({
      GENIN: "4444444444444444444",
      "OUTLAW CHUNIN": "5555555555555555555",
      "ELITE JONIN": "6666666666666666666",
    });
  });

  it("accepts rank titles and underscores, and names ignored keys", () => {
    resetDiscordConfigWarnings();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(
        parseRankRoleIds(
          JSON.stringify({
            "Academy Student": "1111111111111111111",
            ELITE_JONIN: "2222222222222222222",
            "Lower Outlaw": "3333333333333333333",
            "Higher Outlaw": "4444444444444444444",
            "Outlaw Council": "5555555555555555555",
            Warlord: "6666666666666666666",
            Hokage: "7777777777777777777",
          }),
        ),
      ).toEqual({
        STUDENT: "1111111111111111111",
        "ELITE JONIN": "2222222222222222222",
        "OUTLAW CHUNIN": "3333333333333333333",
        "OUTLAW JONIN": "4444444444444444444",
        "OUTLAW ELDER": "5555555555555555555",
        "OUTLAW ELITE JONIN": "6666666666666666666",
      });
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("Hokage"));
      // Role ids are never logged.
      expect(warn).not.toHaveBeenCalledWith(
        expect.stringContaining("7777777777777777777"),
      );
    } finally {
      warn.mockRestore();
    }
  });

  it("accepts 32-byte keys as hex or base64", () => {
    expect(parseTokenKey("ab".repeat(32))?.length).toBe(32);
    expect(parseTokenKey(Buffer.alloc(32, 7).toString("base64"))?.length).toBe(32);
    expect(parseTokenKey(Buffer.alloc(16).toString("base64"))).toBeNull();
    expect(parseTokenKey("")).toBeNull();
  });
});
