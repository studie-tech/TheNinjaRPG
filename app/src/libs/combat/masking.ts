import {
  ID_SFX_TRANSFORMATION_BURST,
  ID_SFX_TRANSFORMATION_SURGE,
  SAGE_MODE_ACTIVATION_JUTSU_ID,
} from "@/drizzle/constants";
import type { Battle } from "@/drizzle/schema";
import { isPuppetControlledBy } from "@/libs/combat/puppet";
import { isSummonTemplate } from "@/libs/combat/summon";
import type { BattleEffect } from "@/libs/combat/types";
import type { ZodAllTags } from "@/validators/combat";
import {
  allState,
  BATTLE_SFX_ASSET_IDS,
  BATTLE_TEXTURE_ASSET_IDS,
  publicState,
  puppetActionState,
} from "./constants";
import type {
  BattleUserState,
  ReturnedBattle,
  ReturnedExtraState,
  ReturnedUserState,
} from "./types";

/** Masks the response without changing the authoritative battle used by combat. */
export const maskBattle = (battle: Battle, userId: string): ReturnedBattle => {
  const puppetControlledIds = getPuppetControlledIds(battle, userId);
  return {
    ...battle,
    extraState: maskBattleExtraState(battle, userId, puppetControlledIds),
    usersState: maskUsersState(battle.usersState, userId, puppetControlledIds),
    usersEffects: maskBattleEffects(
      battle.usersEffects,
      battle,
      userId,
      puppetControlledIds,
    ),
    groundEffects: maskBattleEffects(
      battle.groundEffects,
      battle,
      userId,
      puppetControlledIds,
    ),
  };
};

const getPuppetControlledIds = (battle: Battle, userId: string): Set<string> =>
  new Set(
    battle.usersState
      .filter((u) => isPuppetControlledBy(battle, u.userId, userId))
      .map((u) => u.userId),
  );

/**
 * A new battle masked for one viewer in the form `getBattle` reads it back: the stored
 * JSON columns carry no Date objects or undefined values.
 */
export const maskStartedBattle = (battle: Battle, userId: string): ReturnedBattle => {
  const masked = maskBattle(battle, userId);
  const stored: Pick<
    ReturnedBattle,
    "usersState" | "usersEffects" | "groundEffects" | "extraState"
  > = JSON.parse(
    JSON.stringify({
      usersState: masked.usersState,
      usersEffects: masked.usersEffects,
      groundEffects: masked.groundEffects,
      extraState: masked.extraState,
    }),
  );
  return { ...masked, ...stored };
};

/**
 * Masks user state to hide private information from other players.
 * Returns public state for opponents, curated action state for an actively
 * puppeted opponent, and full state for the session user.
 */
export const maskUsersState = (
  usersState: BattleUserState[],
  userId: string,
  puppetControlledIds?: ReadonlySet<string>,
): ReturnedUserState[] => {
  return usersState
    .filter((user) => !isSummonTemplate(user, usersState))
    .map((user) => {
      if (user.controllerId === userId) {
        return Object.fromEntries(
          allState.map((key) => [key, user[key]]),
        ) as unknown as ReturnedUserState;
      }
      if (puppetControlledIds?.has(user.userId)) {
        return Object.fromEntries(
          puppetActionState.map((key) => [key, user[key]]),
        ) as unknown as ReturnedUserState;
      }
      return Object.fromEntries(
        publicState.map((key) => [key, user[key]]),
      ) as unknown as ReturnedUserState;
    });
};

/**
 * Send only catalogs needed for the viewer's actions and actions already revealed
 * in the combat log. An allowlist keeps new server-only state private by default.
 */
const maskBattleExtraState = (
  battle: Battle,
  userId: string,
  puppetControlledIds: ReadonlySet<string> = getPuppetControlledIds(battle, userId),
): ReturnedExtraState => {
  const state = battle.extraState;
  const visibleUsers = battle.usersState.filter(
    (u) => !isSummonTemplate(u, battle.usersState),
  );
  const controlledUsers = visibleUsers.filter((u) => u.controllerId === userId);
  const actionUsers = visibleUsers.filter(
    (u) => u.controllerId === userId || puppetControlledIds.has(u.userId),
  );
  const jutsuIds = new Set(
    actionUsers.flatMap(
      (u) =>
        u.jutsus?.flatMap((j) => [
          j.jutsuId,
          ...(j.linkedReskinId ? [j.linkedReskinId] : []),
        ]) ?? [],
    ),
  );
  const itemIds = new Set(
    actionUsers.flatMap((u) => u.items?.map((i) => i.itemId) ?? []),
  );
  const reskinIds = new Set(
    actionUsers.flatMap((u) => u.jutsus?.map((j) => j.reskinId) ?? []),
  );
  const sageModeIds = new Set(controlledUsers.map((u) => u.sageModeId));

  for (const id of state?.revealedActions?.jutsuIds ?? []) jutsuIds.add(id);
  for (const id of state?.revealedActions?.itemIds ?? []) itemIds.add(id);

  // Injected actions can become available after the initial fetch, including on a
  // newly piloted summon or puppeted opponent. Include their definitions only once granted.
  for (const effect of battle.usersEffects ?? []) {
    if (
      effect.type === "injectjutsus" &&
      actionUsers.some((u) => u.userId === effect.targetId)
    ) {
      for (const id of effect.jutsuIds) jutsuIds.add(id);
    }
  }
  if (controlledUsers.some((u) => u.sageModeId))
    jutsuIds.add(SAGE_MODE_ACTIVATION_JUTSU_ID);
  for (const user of battle.usersState) {
    for (const action of user.usedActions) {
      if (action.type === "jutsu") jutsuIds.add(action.id);
      if (action.type === "item") itemIds.add(action.id);
    }
  }

  const select = <T>(
    catalog: Record<string, T> | undefined,
    ids: Set<string | null | undefined>,
  ) => Object.fromEntries(Object.entries(catalog ?? {}).filter(([id]) => ids.has(id)));
  // Passive realization stamps private stat metadata onto catalog tags. Copy
  // those definitions before stripping it so combat retains its runtime data.
  const maskCatalogEffects = <T extends { effects: ZodAllTags[] }>(
    catalog: Record<string, T>,
  ) =>
    Object.fromEntries(
      Object.entries(catalog).map(([id, definition]) => [
        id,
        {
          ...definition,
          effects: definition.effects.map((effect) => {
            const masked = { ...effect } as BattleEffect;
            delete masked.highestGenerals;
            // Persisted catalog tags can contain private target metadata outside the runtime type.
            Reflect.deleteProperty(masked, "targetHighestGenerals");
            return masked;
          }),
        },
      ]),
    );
  const jutsus = select(state?.jutsus, jutsuIds);
  const items = maskCatalogEffects(select(state?.items, itemIds));
  const effects = [
    ...Object.values(jutsus).flatMap((j) => j.effects),
    ...Object.values(items).flatMap((i) => i.effects),
    ...maskBattleEffects(battle.usersEffects, battle, userId, puppetControlledIds),
    ...maskBattleEffects(battle.groundEffects, battle, userId, puppetControlledIds),
  ];

  return {
    kageMatch: state?.kageMatch,
    tournamentGameId: state?.tournamentGameId,
    tournamentAiOnly: state?.tournamentAiOnly,
    tutorialGuided: state?.tutorialGuided,
    ...(state?.aiEncounter ? { aiEncounter: state.aiEncounter } : {}),
    combatLesson: state?.combatLesson,
    ...(state?.lessonAtPost ? { lessonAtPost: true } : {}),
    protection: state?.protection,
    lessonProgress: state?.lessonProgress,
    encounter: state?.encounter ? { wave: state.encounter.wave } : undefined,
    // Pending wave templates include private loadouts; expose only the party's current progress.
    dungeon: state?.dungeon
      ? {
          runId: state.dungeon.runId,
          expiresAt: state.dungeon.expiresAt,
        }
      : undefined,
    jutsus,
    bloodrightChanges: Object.fromEntries(
      actionUsers.flatMap((user) => {
        const effects = state?.bloodrightChanges?.[user.userId];
        return effects ? [[user.userId, select(effects, jutsuIds)]] : [];
      }),
    ),
    items,
    jutsuReskins: select(state?.jutsuReskins, reskinIds),
    sageModes: select(state?.sageModes, sageModeIds),
    villages: Object.fromEntries(
      Object.entries(
        select(state?.villages, new Set(visibleUsers.map((u) => u.villageId))),
      ).map(([id, village]) => [id, { id, hexColor: village.hexColor }]),
    ),
    clans: Object.fromEntries(
      Object.entries(
        select(state?.clans, new Set(visibleUsers.map((u) => u.clanId))),
      ).map(([id, clan]) => [id, { id, image: clan.image }]),
    ),
    bloodlines: Object.fromEntries(
      Object.entries(
        maskCatalogEffects(
          select(state?.bloodlines, new Set(visibleUsers.map((u) => u.bloodlineId))),
        ),
      ).map(([id, line]) => {
        const { bloodrightOptions: _options, ...bloodline } = line as typeof line & {
          bloodrightOptions?: unknown;
        };
        // Frozen catalogs may include authoring relations that must stay server-only.
        Reflect.deleteProperty(bloodline, "bloodrightTiers");
        return [id, bloodline];
      }),
    ),
    enemySkills: {},
    anbuSquads: {},
    keystoneItems: maskCatalogEffects(
      select(state?.keystoneItems, new Set(visibleUsers.map((u) => u.keystoneItemId))),
    ),
    wars: {},
    aiProfiles: {},
    relations: {},
    profileCacheSnapshots: {},
    userQuests: {},
    completedQuests: {},
    questData: {},
    bounties: {},
    bountySignups: {},
    sectorExclusiveRaids: [],
    energyRegeneration: select(state?.energyRegeneration, new Set([userId])),
    energyRegenerationPeriods: select(
      state?.energyRegenerationPeriods,
      new Set([userId]),
    ),
    textureAssets: [
      ...new Set([
        ...BATTLE_TEXTURE_ASSET_IDS,
        ...effects
          .flatMap((e) => [
            e.appearAnimation,
            e.projectileAnimation,
            e.disappearAnimation,
            e.staticAnimation,
            e.staticAssetPath,
          ])
          .filter((id): id is string => !!id),
      ]),
    ],
    sfxAssets: [
      ...new Set([
        ...BATTLE_SFX_ASSET_IDS,
        ...(battle.usersState.some((u) => u.risesAgain || u.transformation)
          ? [ID_SFX_TRANSFORMATION_SURGE, ID_SFX_TRANSFORMATION_BURST]
          : []),
        ...effects
          .flatMap((e) => [e.appearSfx, e.disappearSfx])
          .filter((id): id is string => !!id),
      ]),
    ],
  };
};

/** Preserve visible effects while removing private equipment/skill sources and grants. */
export const maskBattleEffects = <T extends BattleEffect>(
  effects: T[] | undefined,
  battle: Battle,
  userId: string,
  puppetControlledIds: ReadonlySet<string> = getPuppetControlledIds(battle, userId),
): T[] => {
  const controlledIds = new Set(
    battle.usersState.filter((u) => u.controllerId === userId).map((u) => u.userId),
  );
  const templateIds = new Set(
    battle.usersState
      .filter((u) => isSummonTemplate(u, battle.usersState))
      .map((u) => u.userId),
  );
  const sourceKey = (effect: BattleEffect) =>
    JSON.stringify([
      effect.creatorId,
      effect.soundOrigin?.actionId ?? effect.actionId,
      effect.soundOrigin?.createdRound ?? effect.createdRound,
    ]);
  // Public effect IDs keep private casts distinct across original and transient copies.
  const sourceIds = new Map<string, string>();
  for (const effect of [
    ...(battle.usersEffects ?? []),
    ...(battle.groundEffects ?? []),
  ]) {
    const key = sourceKey(effect);
    if (!sourceIds.has(key)) sourceIds.set(key, effect.id);
  }
  return (effects ?? [])
    .filter(
      (effect) =>
        !templateIds.has(effect.creatorId) &&
        !("targetId" in effect && templateIds.has(String(effect.targetId))),
    )
    .map((effect) => {
      const masked = { ...effect };
      if (effect.soundOrigin) {
        const { privateSource, ...origin } = effect.soundOrigin;
        masked.soundOrigin = {
          ...origin,
          actionId:
            privateSource && !controlledIds.has(effect.creatorId)
              ? (sourceIds.get(sourceKey(effect)) ?? effect.id)
              : origin.actionId,
        };
      }
      if (!controlledIds.has(effect.creatorId)) delete masked.highestGenerals;
      // Saved effects can carry unused target stats; omit them from every response.
      Reflect.deleteProperty(masked, "targetHighestGenerals");
      return {
        ...masked,
        // Passive modifiers are visible in the effects panel; their equipment and
        // skill IDs are not needed to render or apply those modifiers on the client.
        ...(!controlledIds.has(effect.creatorId) &&
        ["armor", "accessory", "skill"].includes(effect.fromType ?? "")
          ? { actionId: sourceIds.get(sourceKey(effect)) ?? effect.id }
          : {}),
        ...(effect.type === "injectjutsus" &&
        !(
          "targetId" in effect &&
          (controlledIds.has(String(effect.targetId)) ||
            puppetControlledIds.has(String(effect.targetId)))
        )
          ? { jutsuIds: [] }
          : {}),
      };
    });
};
