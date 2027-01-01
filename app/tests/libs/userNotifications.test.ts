import { describe, expect, it } from "bun:test";
import { TUTORIAL_STEPS_COUNT } from "@/drizzle/constants";
import {
  CLAN_REQUESTS_HREF,
  getClanJoinRequestNotifications,
  getNoJutsuEquippedNotifications,
  getUserFactionNotifications,
  NO_JUTSU_EQUIPPED_NOTIFICATION,
} from "@/libs/userNotifications";
import type { UserWithRelations } from "@/server/api/routers/profile";

const notify = (overrides: Record<string, unknown>) =>
  getUserFactionNotifications({
    userId: "ninja",
    villageId: "home",
    isAi: false,
    tutorialOn: false,
    village: { type: "VILLAGE", kageId: "kage" },
    shrineBattles: [],
    activeWars: [],
    activeRaids: [],
    ...overrides,
  } as unknown as UserWithRelations);

const names = (overrides: Record<string, unknown>) =>
  notify(overrides).map((entry) => entry.name);

const war = (overrides: Record<string, unknown>) => ({
  id: "war",
  type: "SECTOR_WAR",
  sector: 7,
  attackerVillageId: "foe",
  defenderVillageId: "home",
  attackerVillage: { name: "Foe" },
  defenderVillage: { name: "Home" },
  ...overrides,
});

describe("getUserFactionNotifications", () => {
  it("lists each shrine sector once and ignores sector 0 outside World Wars", () => {
    expect(
      notify({
        shrineBattles: [
          { sector: 4, defenderEntityId: "home", attackerEntityId: "foe" },
          { sector: 4, defenderEntityId: "home", attackerEntityId: "foe" },
          { sector: 0, defenderEntityId: "home", attackerEntityId: "foe" },
          { sector: 9, defenderEntityId: "foe", attackerEntityId: "home" },
          { sector: 8, defenderEntityId: "foe", attackerEntityId: "home" },
        ],
      }),
    ).toEqual([
      {
        href: "/travel",
        name: "Shrine under attack (Sector 4)",
        color: "red",
        alwaysShow: true,
      },
      {
        href: "/travel",
        name: "We are attacking Shrines (Sectors 9, 8)",
        color: "blue",
        alwaysShow: true,
      },
    ]);
    expect(
      names({
        shrineBattles: [
          { sector: 4, defenderEntityId: "home", attackerEntityId: "foe" },
          { sector: 5, defenderEntityId: "home", attackerEntityId: "foe" },
          { sector: 9, defenderEntityId: "foe", attackerEntityId: "home" },
        ],
      }),
    ).toEqual([
      "Shrines under attack (Sectors 4, 5)",
      "We are attacking Shrine (Sector 9)",
    ]);
  });

  it("keeps sector 0 for both sides of a World War shrine battle", () => {
    const participants = ["home", "foe"].map((villageId) => ({
      villageId,
      warHealth: 1,
      eliminatedAt: null,
    }));
    const activeWars = [war({ type: "WORLD_WAR", sector: 0, participants })];
    const sides = { defenderEntityId: "home", attackerEntityId: "foe" };
    const battle = { ...sides, sector: 0 };
    const shrineBattles = [battle, battle, { ...sides, sector: null }, sides];

    expect(notify({ activeWars, shrineBattles })).toEqual([
      {
        href: "/travel",
        name: "Shrine under attack (Sector 0)",
        color: "red",
        alwaysShow: true,
      },
      expect.objectContaining({ name: "World War active" }),
    ]);
    expect(names({ activeWars, shrineBattles, villageId: "foe" })).toEqual([
      "We are attacking Shrine (Sector 0)",
      "World War active",
    ]);
  });

  it("groups war sectors by the side the village fights on, including allied support", () => {
    const allies = [{ villageId: "home", supportVillageId: "friend" }];
    expect(
      names({
        activeWars: [
          war({ sector: 7 }),
          war({ sector: 7 }),
          war({ sector: 0 }),
          war({
            sector: 3,
            attackerVillageId: "friend",
            defenderVillageId: "foe",
            warAllies: allies,
          }),
          war({
            sector: 2,
            attackerVillageId: "home",
            defenderVillageId: "foe",
          }),
        ],
      }),
    ).toEqual([
      "Sector under attack (Sector 7)",
      "We are attacking Sectors (Sectors 3, 2)",
    ]);
    expect(
      names({
        activeWars: [
          war({ sector: 7 }),
          war({ sector: 8 }),
          war({ sector: 2, attackerVillageId: "home", defenderVillageId: "foe" }),
        ],
      }),
    ).toEqual([
      "Sectors under attack (Sectors 7, 8)",
      "We are attacking Sector (Sector 2)",
    ]);
  });

  it.each(["VILLAGE", "HIDEOUT", "STRONGHOLD"])(
    "links an active %s participant to the Wars tab",
    (type) => {
      const participants = [{ villageId: "home", warHealth: 1, eliminatedAt: null }];
      expect(
        notify({
          village: { type },
          activeWars: [war({ type: "WORLD_WAR", sector: 0, participants })],
        }),
      ).toEqual([
        {
          href: "/townhall#Wars",
          name: "World War active",
          color: "red",
          alwaysShow: true,
        },
      ]);
    },
  );

  it("names the opposing village in wars and raids for direct parties and supporters", () => {
    const type = "VILLAGE_WAR";
    const allies = [{ villageId: "home", supportVillageId: "friend" }];
    expect(
      notify({
        activeWars: [
          war({ type, sector: 0, attackerVillageId: "home", defenderVillageId: "foe" }),
          war({ type: "WAR_RAID", sector: 0 }),
          war({
            type,
            sector: 0,
            attackerVillageId: "friend",
            defenderVillageId: "foe",
            attackerVillage: { name: "Friend" },
            defenderVillage: { name: "Foe" },
            warAllies: allies,
          }),
          war({
            type,
            sector: 0,
            attackerVillageId: "foe",
            defenderVillageId: "friend",
            attackerVillage: null,
            defenderVillage: { name: "Friend" },
            warAllies: allies,
          }),
          war({
            type,
            sector: 0,
            attackerVillageId: "other",
            defenderVillageId: "foe",
          }),
        ],
      }),
    ).toEqual(
      ["War vs Home", "War vs Foe", "War vs Foe", "War vs another village"].map(
        (name) => ({ href: "/townhall", name, color: "red", alwaysShow: true }),
      ),
    );
  });

  it("keeps raid sector 0, which faction raids use, and pluralizes each raid type", () => {
    expect(
      names({
        activeRaids: [
          { raidType: "open", sector: 0 },
          { raidType: "open", sector: 0 },
          { raidType: "exclusive", sector: 6 },
          { raidType: "exclusive", sector: 7 },
        ],
      }),
    ).toEqual(["Raid (Sector 0)", "Village Raids active (Sectors 6, 7)"]);
    expect(
      names({
        activeRaids: [
          { raidType: "open", sector: 1 },
          { raidType: "open", sector: 2 },
          { raidType: "exclusive", sector: 6 },
        ],
      }),
    ).toEqual(["Raids (Sectors 1, 2)", "Village Raid active (Sector 6)"]);
  });

  it("marks raids as informational opportunities rather than critical threats", () => {
    expect(
      notify({
        activeRaids: [
          { raidType: "open", sector: 1 },
          { raidType: "exclusive", sector: 6 },
        ],
      }).map((entry) => entry.color),
    ).toEqual(["blue", "blue"]);
  });

  it("orders shrine, war, village war and raid notices", () => {
    expect(
      names({
        shrineBattles: [
          { sector: 4, defenderEntityId: "home", attackerEntityId: "foe" },
        ],
        activeWars: [war({ sector: 7 }), war({ type: "VILLAGE_WAR", sector: 0 })],
        activeRaids: [{ raidType: "open", sector: 1 }],
      }),
    ).toEqual([
      "Shrine under attack (Sector 4)",
      "Sector under attack (Sector 7)",
      "War vs Foe",
      "Raid (Sector 1)",
    ]);
  });

  it("holds raid notices back while the player is still in the tutorial", () => {
    const activeRaids = [
      { raidType: "open", sector: 724 },
      { raidType: "exclusive", sector: 6 },
    ];
    expect(names({ activeRaids, tutorialOn: true, tutorialStep: 0 })).toEqual([]);
    expect(
      names({ activeRaids, tutorialOn: true, tutorialStep: TUTORIAL_STEPS_COUNT }),
    ).toEqual(["Raid (Sector 724)", "Village Raid active (Sector 6)"]);
  });

  it("returns nothing for a missing user", () => {
    expect(getUserFactionNotifications(undefined)).toEqual([]);
  });
});

describe("getNoJutsuEquippedNotifications", () => {
  const player = {
    isAi: false,
    tutorialOn: false,
    tutorialStep: 0,
    jutsus: [] as { jutsuId: string }[],
  };

  it("warns a player with no actual equipped jutsu", () => {
    expect(getNoJutsuEquippedNotifications(player)).toEqual([
      NO_JUTSU_EQUIPPED_NOTIFICATION,
    ]);
    expect(NO_JUTSU_EQUIPPED_NOTIFICATION).toMatchObject({
      href: "/jutsus",
      color: "red",
    });
  });

  it("uses equipment independently of saved loadout membership", () => {
    const autoEquipped = {
      ...player,
      jutsus: [{ jutsuId: "sonic-slash" }],
      loadout: { jutsuIds: [] },
    };
    expect(getNoJutsuEquippedNotifications(autoEquipped)).toEqual([]);
    const staleLoadout = {
      ...autoEquipped,
      jutsus: [],
      loadout: { jutsuIds: ["unusable-jutsu"] },
    };
    expect(getNoJutsuEquippedNotifications(staleLoadout)).toEqual([
      NO_JUTSU_EQUIPPED_NOTIFICATION,
    ]);
  });

  it("stays quiet with equipment, for AI, with unknown equipment, or during the tutorial", () => {
    expect(
      getNoJutsuEquippedNotifications({ ...player, jutsus: [{ jutsuId: "j1" }] }),
    ).toEqual([]);
    expect(getNoJutsuEquippedNotifications({ ...player, isAi: true })).toEqual([]);
    expect(getNoJutsuEquippedNotifications({ ...player, jutsus: undefined })).toEqual(
      [],
    );
    expect(getNoJutsuEquippedNotifications({ ...player, tutorialOn: true })).toEqual(
      [],
    );
    expect(getNoJutsuEquippedNotifications(undefined)).toEqual([]);
  });
});

describe("getClanJoinRequestNotifications", () => {
  it("links leaders to the Requests tab with the pending count", () => {
    expect(getClanJoinRequestNotifications(0, false)).toEqual([]);
    expect(getClanJoinRequestNotifications(1, false)).toEqual([
      {
        href: CLAN_REQUESTS_HREF,
        name: "Clan join request",
        color: "green",
        notificationCount: 1,
      },
    ]);
    expect(getClanJoinRequestNotifications(3, true)[0]).toMatchObject({
      name: "Faction join requests",
      notificationCount: 3,
    });
  });
});
