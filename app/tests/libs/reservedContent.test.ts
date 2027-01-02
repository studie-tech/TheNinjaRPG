import { describe, expect, it } from "bun:test";
import * as gameConstants from "@/drizzle/constants";
import {
  BLACKSTEEL_CHAPTERS,
  BLACKSTEEL_DEBRIEF_QUEST_ID,
  CS_SFX,
  HOME_FURNITURE_STARTERS,
  SAGE_MODE_ACTIVATION_JUTSU_ID,
  SB_SFX,
  TD_SFX,
  TUTORIAL_ITEM_ID,
  TUTORIAL_JUTSU_ID,
} from "@/drizzle/constants";
import { sharedNpcPortraits } from "@/libs/characterSprites/sharedNpcPortraits";
import { silentBladeOutlawLooks } from "@/libs/rendering/silentBladePresentation";
import { npcPortraitOutfits } from "@/libs/rendering/world3d/actorAppearance";
import { towerDefenseEnemyLooks } from "@/libs/rendering/world3d/towerDefenseActors";
import {
  RESERVED_CONTENT_IDS,
  reservedContentDeletionError,
  reservedNpcGarmentError,
  reservedQuestPlacementError,
} from "@/libs/reservedContent";
import { SB_REGIONS } from "@/libs/silentBlade/content";
import { deleteUser } from "@/server/utils/accountDeletion/deleteUserData";

describe("reserved content", () => {
  it("reserves exported IDs whose names identify a content dependency", () => {
    for (const [name, value] of Object.entries(gameConstants)) {
      if (typeof value !== "string") continue;
      const kind = name.match(/_(JUTSU|ITEM|QUEST|BLOODLINE|AI|DUMMY)_ID$/)?.[1];
      const type =
        name.startsWith("ID_SFX_") || name.startsWith("ID_ANIMATION_")
          ? "asset"
          : kind === "DUMMY"
            ? "ai"
            : kind?.toLowerCase();
      if (!type) continue;
      expect(
        reservedContentDeletionError(type as keyof typeof RESERVED_CONTENT_IDS, value),
        name,
      ).toContain("reserved content");
    }
  });

  it("protects every minigame sound cue from its source map", () => {
    for (const id of [
      ...Object.values(TD_SFX),
      ...Object.values(CS_SFX),
      ...Object.values(SB_SFX),
    ]) {
      expect(reservedContentDeletionError("asset", id)).toContain("reserved content");
    }
  });

  it("protects Tower Defense hero ammunition and fixed minigame outfits", () => {
    expect(reservedContentDeletionError("asset", "shuriken")).toBeString();
    const outfits = [
      ...towerDefenseEnemyLooks().map(({ appearance }) => appearance),
      ...SB_REGIONS.flatMap((region) => {
        const { crew, captain } = silentBladeOutlawLooks(region);
        return [...crew, captain];
      }),
    ];
    for (const { layers } of outfits)
      for (const { profile } of layers)
        expect(reservedContentDeletionError("asset", profile), profile).toBeString();
  });

  it("keeps the identities, models and clothing used by NPC portraits", () => {
    const designs = new Set(RESERVED_CONTENT_IDS.asset);
    for (const { appearance } of [...npcPortraitOutfits, ...sharedNpcPortraits])
      for (const { profile } of appearance.layers)
        expect(designs.has(profile), profile).toBe(true);
    for (const { userId, itemId, profile } of sharedNpcPortraits) {
      expect(reservedContentDeletionError("ai", userId)).toBeString();
      expect(reservedContentDeletionError("item", itemId)).toBeString();
      expect(reservedContentDeletionError("asset", profile)).toBeString();
    }
    expect(reservedContentDeletionError("asset", "IRON-RESONATOR ")).toBeString();
    expect(reservedContentDeletionError("item", "iron-resonator")).toBeNull();
    expect(reservedContentDeletionError("item", "foundry-work-apron-copy")).toBeNull();
  });

  it("reserves only the chest designs and variant that identify shared portraits", () => {
    for (const { itemId, profile } of sharedNpcPortraits) {
      expect(reservedNpcGarmentError(itemId, "CHEST", profile)).toBeNull();
      expect(reservedNpcGarmentError(itemId, "LEGS", profile)).toBeString();
      for (const replacement of ["AUTO", "NONE", null, "shirt"])
        expect(reservedNpcGarmentError(itemId, "CHEST", replacement)).toBeString();
      expect(reservedNpcGarmentError(itemId, "CHEST", "shirt", "other")).toBeNull();
    }
    const tunic = "outfit-frayed-tunic";
    const dye = "outfit-frayed-tunic-duskworn";
    expect(
      reservedNpcGarmentError(tunic, "CHEST", "ragged-wrap-tunic", dye),
    ).toBeNull();
    for (const id of [dye, dye.toUpperCase(), `${dye} `])
      expect(reservedNpcGarmentError(tunic, "CHEST", "shirt", id)).toBeString();
  });

  it("keeps tutorial and Sage Mode jutsu reserved", () => {
    for (const id of [TUTORIAL_JUTSU_ID, SAGE_MODE_ACTIVATION_JUTSU_ID]) {
      expect(reservedContentDeletionError("jutsu", id)).toContain("reserved content");
    }
  });

  it("protects the starter home fixtures granted to every character", () => {
    for (const { itemId } of HOME_FURNITURE_STARTERS)
      expect(reservedContentDeletionError("item", itemId)).toContain(
        "reserved content",
      );
  });

  it("scopes reservations to the owning content type and allows ordinary IDs", () => {
    expect(reservedContentDeletionError("item", TUTORIAL_ITEM_ID)).toBeString();
    expect(reservedContentDeletionError("badge", TUTORIAL_ITEM_ID)).toBeNull();
    expect(reservedContentDeletionError("asset", "staff-created-sound")).toBeNull();
    expect(reservedContentDeletionError("asset", `${TD_SFX.throw}-copy`)).toBeNull();
  });

  it("rejects case, accent and trailing-space aliases accepted by database lookups", () => {
    for (const id of [TD_SFX.fire.toUpperCase(), `${TD_SFX.fire} `, "bódy"]) {
      expect(reservedContentDeletionError("asset", id)).toBeString();
    }
  });

  it("protects required characters in the shared deletion helper before any database access", async () => {
    const database = new Proxy({} as Parameters<typeof deleteUser>[0], {
      get() {
        throw new Error("Reserved character deletion must not reach the database");
      },
    });
    for (const id of RESERVED_CONTENT_IDS.ai) {
      expect(await deleteUser(database, id)).toMatchObject({
        success: false,
        message: expect.stringContaining("reserved content"),
      });
      expect(await deleteUser(database, `${id.toUpperCase()} `)).toMatchObject({
        success: false,
      });
    }
  });

  describe("reserved quest placement", () => {
    const debrief = {
      questType: "story",
      hidden: false,
      prerequisiteQuestId: BLACKSTEEL_CHAPTERS.find((entry) => entry.chapter === 16)
        ?.questId,
    };

    it("refuses to retype, hide or re-chain a story quest", () => {
      for (const change of [
        { questType: "battlepyramid" },
        { hidden: true },
        { prerequisiteQuestId: "some-other-quest" },
        { prerequisiteQuestId: null },
        { prerequisiteQuestId: "" },
      ]) {
        expect(
          reservedQuestPlacementError(BLACKSTEEL_DEBRIEF_QUEST_ID, debrief, {
            ...debrief,
            ...change,
          }),
          JSON.stringify(change),
        ).toContain("reserved quest");
      }
    });

    it("names every changed field", () => {
      expect(
        reservedQuestPlacementError(BLACKSTEEL_DEBRIEF_QUEST_ID, debrief, {
          questType: "mission",
          hidden: true,
          prerequisiteQuestId: "x",
        }),
      ).toContain("type, visibility, prerequisite");
    });

    it("allows text edits, omitted or empty-prerequisite aliases and ordinary quests", () => {
      const open = { questType: "story", hidden: false, prerequisiteQuestId: null };
      const { prerequisiteQuestId: _, ...withoutPrerequisite } = debrief;
      expect(
        reservedQuestPlacementError(BLACKSTEEL_DEBRIEF_QUEST_ID, debrief, debrief),
      ).toBeNull();
      expect(
        reservedQuestPlacementError(
          BLACKSTEEL_DEBRIEF_QUEST_ID,
          debrief,
          withoutPrerequisite,
        ),
      ).toBeNull();
      expect(
        reservedQuestPlacementError(
          BLACKSTEEL_DEBRIEF_QUEST_ID,
          { ...open, prerequisiteQuestId: "" },
          open,
        ),
      ).toBeNull();
      expect(
        reservedQuestPlacementError(BLACKSTEEL_DEBRIEF_QUEST_ID, open, {
          ...open,
          prerequisiteQuestId: "",
        }),
      ).toBeNull();
      expect(
        reservedQuestPlacementError("staff-made-quest", debrief, {
          ...debrief,
          hidden: true,
        }),
      ).toBeNull();
    });
  });
});
