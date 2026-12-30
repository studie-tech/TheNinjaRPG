import { and, eq, isNull } from "drizzle-orm";
import { nanoid } from "nanoid";
import { z } from "zod";
import { getUnchangedHuntingUserUpdate } from "@/deltas/hunting";
import { huntingHabitat, huntingSession } from "@/drizzle/schema";
import { resolveNpcEquipment } from "@/libs/characterSprites/npcEquipment";
import { huntingAllowance, huntingEligibility } from "@/libs/hunting/contracts";
import { huntTrail } from "@/libs/hunting/trails";
import { getEffectiveStackSize } from "@/libs/item";
import { reservedContentDeletionError } from "@/libs/reservedContent";
import type { NormalizedSectorMap } from "@/libs/sector-map/types";
import {
  findNearestReachableCoordinate,
  getSectorTile,
} from "@/libs/sector-map/validation";
import { listAiUserIds } from "@/queries/ai";
import {
  deleteHuntingHabitatForDelete,
  deleteHuntingSessionForSessionAction,
  executeSavedForAccept,
  findHuntingHabitatForDelete,
  findHuntingHabitatForReconcileInactiveAllowance,
  findHuntingProgressForAccept,
  findHuntingSessionForUser,
  findUserDataForGetBoard,
  huntingTrailGuard,
  insertActionLogForDelete,
  insertActionLogForSave,
  insertHuntingHabitatForSave,
  insertHuntingProgressForAccept,
  listHuntableItems,
  listHuntableItemsForBoard,
  listHuntingHabitats,
  listHuntingProgressForGetBoard,
  listItemForSave,
  listUserDataForGetBoard,
  selectHuntingSessionForGetSession,
  updateHuntingHabitatForSave,
  updateHuntingProgressForReconcileInactiveAllowance,
  updateHuntingProgressForSave,
  updateHuntingSessionForSessionAction,
} from "@/queries/hunting";
import { listItemForGrantUserItems } from "@/queries/item";
import { fetchAllGameSettings, findUserRoleById } from "@/queries/profile";
import { listStoryCast } from "@/queries/travel";
import { initiateBattle } from "@/routers/combat";
import {
  createTRPCRouter,
  errorResponse,
  protectedProcedure,
  ratelimitMiddleware,
} from "@/server/api/trpc";
import type { DrizzleClient } from "@/server/db";
import {
  actionReadinessResponse,
  prepareActionReadiness,
} from "@/server/utils/actionReadiness";
import { claimUserSnapshot } from "@/server/utils/concurrency";
import { isMysqlDuplicateKeyError, retryOnDeadlock } from "@/server/utils/mysqlErrors";
import { fetchActionUser } from "@/server/utils/profileDefinitions";
import {
  fetchPublishedMapRevision,
  fetchPublishedSectorMaps,
} from "@/server/utils/sectorMap";
import { getRandomElement } from "@/utils/array";
import { canChangeContent } from "@/utils/permissions";
import { getUtcDayKey } from "@/utils/time";
import { huntingHabitatSchema } from "@/validators/hunting";
import { sectorIdSchema } from "@/validators/travel";
import {
  battleStartResponseSchema,
  userDeltaResponseSchema,
} from "@/validators/userCache";

/** An omitted ID creates a habitat; an existing ID updates the same authored definition. */
const saveHuntingHabitatSchema = z.object({
  id: z.string().optional(),
  content: huntingHabitatSchema,
});

/** Identify the habitat or personal session addressed by its procedure. */
const huntingIdSchema = z.object({ id: z.string().min(1) });

const trailSchema = z.object({
  mapId: z.string().min(1).max(191),
  used: z.int().nonnegative(),
  progressVersion: z.int().nonnegative(),
});
const moved = "The trail changed. Check the tracks and approach again.";

/** A null version creates a session; an existing version guards contract switching. */
const acceptHuntingContractSchema = z.object({
  habitatId: z.string().min(1),
  contractId: z.string().min(1),
  version: z.number().int().nullable(),
  sessionId: z.string().min(1).optional(),
  trail: trailSchema.extend({ revision: z.int() }).optional(),
});

/** Both preparation and finish must claim the exact session version displayed to the player. */
const huntingSessionActionSchema = z.object({
  id: z.string().min(1),
  version: z.number().int(),
  action: z.enum(["prepare", "finish"]),
  trail: trailSchema.optional(),
});

/** Staff-authored definitions and version-guarded, personal hunting sessions. */
export const huntingRouter = createTRPCRouter({
  /**
   * Load only the caller's encounter for travel/dashboard polling in one joined read.
   * Missing accepted terms leave a null contract so legacy sessions can still be finished.
   */
  getSession: protectedProcedure.query(async ({ ctx }) => {
    const [row] = await selectHuntingSessionForGetSession(ctx.drizzle, ctx);
    if (!row) return null;
    const contract = row.session.content?.contracts.find(
      (c) => c.id === row.session.contractId,
    );
    const serverTime = new Date();
    return {
      session: row.session,
      contract: contract ?? null,
      allowance: contract
        ? huntingAllowance(contract, row.progress ?? undefined, serverTime.getTime())
        : null,
      cooldownUntil: row.progress?.cooldownUntil ?? null,
      serverTime,
    };
  }),
  /** A hunter sees the tracks of eligible local quarry, or only their frozen personal encounter. */
  getTrails: protectedProcedure
    .input(z.object({ sector: sectorIdSchema }))
    .query(async ({ ctx, input }) => {
      const [user, habitats, session, progress, world] = await Promise.all([
        findUserDataForGetBoard(ctx.drizzle, ctx),
        listHuntingHabitats(ctx.drizzle),
        findHuntingSessionForUser(ctx.drizzle, ctx),
        listHuntingProgressForGetBoard(ctx.drizzle, ctx),
        fetchPublishedMapRevision(ctx.drizzle, input.sector),
      ]);
      const serverTime = new Date();
      const cooldowns: Date[] = [];
      if (
        !world ||
        user?.occupation !== "HUNTER" ||
        user.sector !== input.sector ||
        (session &&
          (!session.content?.fieldHunt ||
            session.battleId ||
            session.sector !== input.sector))
      )
        return { serverTime, cooldowns, trails: [] };
      const offers = session?.content
        ? [
            {
              id: session.habitatId,
              content: session.content,
              updatedAt: session.startedAt,
            },
          ]
        : habitats.filter(
            (h) => h.content.enabled && h.content.sectors.includes(input.sector),
          );
      const trails = offers.flatMap((h) =>
        h.content.contracts.flatMap((contract) => {
          if (
            (session ? session.contractId !== contract.id : !contract.enabled) ||
            !huntingEligibility(user.occupation, user.huntingExperience, contract)
          )
            return [];
          const state = progress.find((p) => p.contractId === contract.id);
          const allowance = huntingAllowance(contract, state, serverTime.getTime());
          if (allowance.cooling && state?.cooldownUntil)
            cooldowns.push(state.cooldownUntil);
          if (allowance.cooling || !allowance.remaining) return [];
          const trail = huntTrail(world.map, contract, allowance.used);
          if (!trail) return [];
          return [
            {
              ...trail,
              sector: input.sector,
              habitatId: h.id,
              contractId: contract.id,
              aiId: contract.aiId,
              name: contract.name,
              rank: contract.rank,
              preparationSeconds: contract.preparationSeconds,
              remaining: allowance.remaining,
              claim: {
                mapId: world.id,
                used: allowance.used,
                progressVersion: state?.version ?? 0,
                revision: h.updatedAt.getTime(),
              },
              session: session
                ? { id: session.id, version: session.version, readyAt: session.readyAt }
                : null,
            },
          ];
        }),
      );
      // A prepared hunt needs its actual AI on the map. Unselected signs need no rig payload.
      const [actor] =
        session?.readyAt && trails[0]
          ? await listStoryCast(ctx.drizzle, [trails[0].aiId])
          : [];
      const art = actor
        ? {
            avatar: actor.avatar || actor.avatarLight,
            spriteAppearance: resolveNpcEquipment(
              { ...actor, isAi: true },
              { omitPortrait: true },
            ),
          }
        : undefined;
      return {
        serverTime,
        cooldowns,
        trails: trails.map((trail) => ({ ...trail, art })),
      };
    }),
  /** Load the visible board and session together; filter independent catalogs after parallel reads. */
  getBoard: protectedProcedure.query(async ({ ctx }) => {
    const [user, habitats, session, progress, materials, creatures] = await Promise.all(
      [
        findUserDataForGetBoard(ctx.drizzle, ctx, getUtcDayKey()),
        listHuntingHabitats(ctx.drizzle),
        findHuntingSessionForUser(ctx.drizzle, ctx),
        listHuntingProgressForGetBoard(ctx.drizzle, ctx),
        listHuntableItemsForBoard(ctx.drizzle),
        listUserDataForGetBoard(ctx.drizzle),
      ],
    );
    const visibleHabitats =
      user?.occupation === "HUNTER"
        ? habitats
            .filter((h) => h.content.enabled)
            .map((h) => ({
              ...h,
              content: {
                ...h.content,
                contracts: h.content.contracts.filter((c) => c.enabled),
              },
            }))
        : [];
    // Accepted AI and reward references remain visible after their live contracts change.
    const contracts = [
      ...visibleHabitats.flatMap((h) => h.content.contracts),
      ...(session?.content?.contracts ?? []),
    ];
    const aiIds = new Set(contracts.map((c) => c.aiId));
    const itemIds = new Set(contracts.flatMap((c) => c.rewards.map((r) => r.itemId)));
    // A persisted receipt can outlive its terms. The combat screen can also supply
    // a victory for the accepted contract before a receipt is available on the board.
    const receiptIds = new Set(
      (
        session?.lastResult?.materials ??
        session?.content?.contracts.find((c) => c.id === session.contractId)?.rewards
      )?.map((r) => r.itemId),
    );
    return {
      user: user && { ...user, hasAdventure: Number(user.hasAdventure) === 1 },
      habitats: visibleHabitats,
      session,
      progress,
      materials: materials
        .filter((m) => itemIds.has(m.id))
        .map(({ id, name }) => ({ id, name })),
      materialArt: Object.fromEntries(
        materials
          .filter((m) => receiptIds.has(m.id) && !m.hidden && m.image)
          .map(({ id, image, rarity }) => [id, { image, rarity }]),
      ),
      creatures: creatures.filter((c) => aiIds.has(c.userId)),
      serverTime: new Date(),
    };
  }),
  /** Return disabled and enabled definitions only to staff with content-edit permission. */
  getAll: protectedProcedure.query(async ({ ctx }) => {
    const user = await findUserRoleById(ctx.drizzle, ctx.userId);
    return user && canChangeContent(user.role) ? listHuntingHabitats(ctx.drizzle) : [];
  }),
  /** Validate authored references and locations before publishing rules to future contracts. */
  save: protectedProcedure
    .use(ratelimitMiddleware)
    .input(saveHuntingHabitatSchema)
    .mutation(async ({ ctx, input }) => {
      const aiIds = [...new Set(input.content.contracts.map((c) => c.aiId))];
      const itemIds = [
        ...new Set(
          input.content.contracts.flatMap((c) => c.rewards.map((r) => r.itemId)),
        ),
      ];
      const [user, ais, materials, maps, habitats] = await Promise.all([
        findUserRoleById(ctx.drizzle, ctx.userId),
        aiIds.length ? listAiUserIds(ctx.drizzle, aiIds) : [],
        itemIds.length ? listItemForSave(ctx.drizzle, itemIds) : [],
        fetchPublishedSectorMaps(ctx.drizzle, input.content.sectors, {
          revalidate: true,
        }),
        listHuntingHabitats(ctx.drizzle),
      ]);
      if (!user || !canChangeContent(user.role))
        return errorResponse("You cannot edit hunting habitats.");
      if (ais.length !== aiIds.length || materials.length !== itemIds.length)
        return errorResponse("Choose existing AI creatures and huntable materials.");
      const reachableSectors = getReachableHuntingSectors(maps);
      if (input.content.sectors.some((s) => !reachableSectors.has(s)))
        return errorResponse("Every habitat sector needs a published, reachable map.");
      if (
        habitats.some(
          (h) =>
            h.id !== input.id &&
            h.content.contracts.some((c) =>
              input.content.contracts.some((next) => next.id === c.id),
            ),
        )
      )
        return errorResponse("A contract ID is already used by another habitat.");
      const id = input.id ?? nanoid();
      const existingIds = new Set(
        habitats.find((h) => h.id === input.id)?.content.contracts.map((c) => c.id),
      );
      // New contracts get server IDs so concurrent habitat saves cannot share progress.
      const content = {
        ...input.content,
        contracts: input.content.contracts.map((c) => ({
          ...c,
          id: existingIds.has(c.id) ? c.id : nanoid(),
        })),
      };
      for (const contract of content.contracts) {
        if (!content.enabled || !contract.enabled || !contract.tracking) continue;
        for (const sector of contract.sectors) {
          const map = maps.get(sector);
          if (!map || !huntTrail(map, contract, 0))
            return errorResponse(
              `Place a reachable hunting sign for ${contract.name} in sector ${sector} first.`,
            );
        }
      }
      const missing = new Error("Habitat not found. Refresh the editor.");
      // Rules and affected allowances must commit together: a reduced limit can exhaust
      // progress with no cooldown, and an interleaved save must not apply superseded rules.
      // One guarded UPDATE cannot also reconcile the separate progress rows.
      try {
        await retryOnDeadlock(() =>
          ctx.drizzle.transaction(async (tx) => {
            if (input.id) {
              const saved = await updateHuntingHabitatForSave(tx, content, id);
              if (saved.rowsAffected !== 1) throw missing;
            } else await insertHuntingHabitatForSave(tx, id, content);
            for (const contract of content.contracts) {
              // A reduced allowance that is already exhausted must replenish after its cooldown.
              await updateHuntingProgressForSave(tx, contract);
            }
          }),
        );
      } catch (error) {
        if (error === missing) return errorResponse(missing.message);
        throw error;
      }
      await insertActionLogForSave(ctx.drizzle, ctx, id, content);
      return { success: true, message: "Habitat saved.", id, content };
    }),
  /** Active sessions retain their habitat; staff can disable it instead of deleting it. */
  delete: protectedProcedure.input(huntingIdSchema).mutation(async ({ ctx, input }) => {
    const user = await findUserRoleById(ctx.drizzle, ctx.userId);
    if (!user || !canChangeContent(user.role))
      return errorResponse("You cannot edit hunting habitats.");
    const reservedError = reservedContentDeletionError("hunting", input.id);
    if (reservedError) return errorResponse(reservedError);
    const removed = await deleteHuntingHabitatForDelete(ctx.drizzle, input);
    if (!removed.rowsAffected) {
      const exists = await findHuntingHabitatForDelete(ctx.drizzle, input);
      return errorResponse(
        exists
          ? "This habitat has active sessions. Disable it instead."
          : "Habitat not found. Refresh the editor.",
      );
    }
    await insertActionLogForDelete(ctx.drizzle, ctx, input);
    return { success: true, message: "Habitat deleted." };
  }),
  /** Capture accepted terms and a reachable sector; atomically reconcile usage when switching. */
  accept: protectedProcedure
    .use(ratelimitMiddleware)
    .input(acceptHuntingContractSchema)
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      const [initialUser, actionSettings, habitats, session, progress] =
        await Promise.all([
          fetchActionUser(ctx.drizzle, ctx.userId),
          fetchAllGameSettings(ctx.drizzle),
          listHuntingHabitats(ctx.drizzle),
          findHuntingSessionForUser(ctx.drizzle, ctx),
          findHuntingProgressForAccept(ctx.drizzle, ctx, input),
        ]);
      const readiness = prepareActionReadiness(initialUser, actionSettings);
      if (readiness.error) return errorResponse(readiness.error);
      const user = readiness.user;
      const habitat = habitats.find((h) => h.id === input.habitatId);
      const contract = habitat?.content.contracts.find(
        (c) => c.id === input.contractId,
      );
      if (user.isAi || user.isBanned || user.status !== "AWAKE")
        return errorResponse(
          "You must be awake and out of combat to select a contract.",
        );
      if (
        !contract ||
        !habitat?.content.enabled ||
        !contract.enabled ||
        !huntingEligibility(user.occupation, user.huntingExperience, contract)
      )
        return errorResponse("This contract is unavailable at your hunting rank.");
      const allowance = huntingAllowance(contract, progress);
      if (allowance.cooling || !allowance.remaining)
        return errorResponse("This contract is on cooldown.");
      if (
        (session?.version ?? null) !== input.version ||
        session?.battleId ||
        ((session?.content?.fieldHunt || input.sessionId !== undefined) &&
          input.sessionId !== session?.id)
      )
        return errorResponse("Your hunting session changed. Refresh the board.");
      if (
        input.trail &&
        (session ||
          input.trail.revision !== habitat.updatedAt.getTime() ||
          input.trail.progressVersion !== (progress?.version ?? 0) ||
          input.trail.used !== allowance.used ||
          !contract.sectors.includes(user.sector))
      )
        return errorResponse(moved);
      if (session?.contractId === contract.id)
        return {
          success: true,
          ...getUnchangedHuntingUserUpdate(),
          message: "Your existing encounter is still assigned.",
        };
      // The contract's sectors are known only after the guards; a metadata probe confirms
      // they are still published while cached maps skip the blob read.
      const world = input.trail
        ? await fetchPublishedMapRevision(ctx.drizzle, user.sector)
        : undefined;
      if (input.trail && world?.id !== input.trail.mapId) return errorResponse(moved);
      const maps = world
        ? new Map([[user.sector, world.map]])
        : await fetchPublishedSectorMaps(ctx.drizzle, contract.sectors, {
            revalidate: true,
          });
      const reachableSectors = getReachableHuntingSectors(maps);
      const locations = contract.sectors.filter(
        (s) => habitat.content.sectors.includes(s) && reachableSectors.has(s),
      );
      const sector = getRandomElement(locations);
      if (sector === undefined)
        return errorResponse(
          "There are no approved reachable locations for this contract.",
        );
      const map = maps.get(sector);
      const trail = map && huntTrail(map, contract, allowance.used);
      if (
        input.trail &&
        (!trail || user.longitude !== trail.track.x || user.latitude !== trail.track.y)
      )
        return errorResponse(moved);
      const startedAt = new Date();
      // Retain habitat metadata for the board, but freeze only the selected contract.
      const next = {
        id: nanoid(),
        habitatId: habitat.id,
        contractId: contract.id,
        content: {
          ...habitat.content,
          contracts: [contract],
          ...(trail ? { fieldHunt: true } : {}),
        },
        readyAt: input.trail
          ? new Date(startedAt.getTime() + contract.preparationSeconds * 1000)
          : undefined,
        sector,
        startedAt,
        version: (session?.version ?? -1) + 1,
      };
      // An unused zero-allowance row is harmless if another session wins the following CAS.
      // A trail's SQL guard requires an awake actor, so any automatic recovery must
      // complete before admission. It can share the allowance setup round trip.
      const [, recovery] = await Promise.all([
        insertHuntingProgressForAccept(ctx.drizzle, ctx, contract),
        readiness.notice
          ? claimUserSnapshot({
              client: ctx.drizzle,
              userId: ctx.userId,
              updatedAt: readiness.initial.updatedAt,
              readiness,
            })
          : Promise.resolve({ success: true }),
      ]);
      if (!recovery.success)
        return errorResponse("Your activity changed. Please try again.");
      const previousHabitat = habitats.find((h) => h.id === session?.habitatId);
      const previousContract = previousHabitat?.content.contracts.find(
        (c) => c.id === session?.contractId,
      );
      // A save may reconcile the target allowance before admission; accept only
      // the same habitat version that supplied this session's terms.
      const targetHabitatGuard = and(
        eq(huntingHabitat.id, habitat.id),
        eq(huntingHabitat.updatedAt, habitat.updatedAt),
        world
          ? huntingTrailGuard(
              ctx.drizzle,
              user,
              world.id,
              contract.id,
              progress?.version ?? 0,
            )
          : undefined,
      );
      // Switching and reconciling the old allowance share one guarded statement.
      const saved = await retryOnDeadlock(() =>
        executeSavedForAccept(
          ctx.drizzle,
          session,
          next,
          previousContract,
          ctx,
          targetHabitatGuard,
          previousHabitat,
        ),
      ).catch((error: unknown) => {
        if (isMysqlDuplicateKeyError(error)) return { rowsAffected: 0 };
        throw error;
      });
      if (saved.rowsAffected === 0)
        return actionReadinessResponse(
          errorResponse("Your hunting session changed. Refresh the board."),
          readiness,
          ctx.drizzle,
        );
      return actionReadinessResponse(
        {
          success: true,
          ...getUnchangedHuntingUserUpdate(),
          message: input.trail
            ? `Tracking ${contract.name}.`
            : trail && user.sector === sector
              ? `Contract accepted. Find the tracks in sector ${sector}.`
              : `Contract accepted. Travel to sector ${sector}.`,
        },
        readiness,
        ctx.drizzle,
      );
    }),
  /** Prepare accepted terms once, or finish the displayed session and reconcile reduced limits. */
  sessionAction: protectedProcedure
    .input(huntingSessionActionSchema)
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      const [initialUser, actionSettings, session] = await Promise.all([
        fetchActionUser(ctx.drizzle, ctx.userId),
        fetchAllGameSettings(ctx.drizzle),
        findHuntingSessionForUser(ctx.drizzle, ctx),
      ]);
      const readiness =
        input.action === "prepare"
          ? prepareActionReadiness(initialUser, actionSettings)
          : undefined;
      if (readiness?.error) return errorResponse(readiness.error);
      const user = readiness?.user ?? initialUser;
      if (
        !session ||
        session.id !== input.id ||
        session.version !== input.version ||
        session.battleId
      )
        return errorResponse(
          "Your session changed or is in combat. Refresh the board.",
        );
      const guard = and(
        eq(huntingSession.userId, ctx.userId),
        eq(huntingSession.id, input.id),
        eq(huntingSession.version, input.version),
        isNull(huntingSession.battleId),
      );
      if (input.action === "finish") {
        // A joined UPDATE can switch contracts, but MySQL cannot DELETE this session
        // and UPDATE its allowance in one statement. Separate writes could release it
        // without starting an exhausted allowance's cooldown if reconciliation fails.
        // Keep this transaction confined to finish so both writes commit or retry together.
        const saved = await retryOnDeadlock(() =>
          ctx.drizzle.transaction(async (tx) => {
            const deleted = await deleteHuntingSessionForSessionAction(tx, guard);
            if (deleted.rowsAffected === 1)
              await reconcileInactiveAllowance(
                tx,
                ctx.userId,
                session.habitatId,
                session.contractId,
              );
            return deleted;
          }),
        );
        return saved.rowsAffected === 1
          ? {
              success: true,
              ...getUnchangedHuntingUserUpdate(),
              message: "Hunting finished. Your contract allowance is preserved.",
            }
          : errorResponse("Your session changed.");
      }
      const contract = session.content?.contracts.find(
        (c) => c.id === session.contractId,
      );
      if (
        user.status !== "AWAKE" ||
        user.isBanned ||
        user.sector !== session.sector ||
        !contract ||
        !huntingEligibility(user.occupation, user.huntingExperience, contract)
      )
        return errorResponse(
          "Travel to the assigned sector as an eligible Hunter before preparing.",
        );
      if (session.readyAt)
        return {
          success: true,
          ...getUnchangedHuntingUserUpdate(),
          message: "Preparation has already started.",
        };
      let onTrack: ReturnType<typeof huntingTrailGuard>;
      if (session.content?.fieldHunt) {
        if (!input.trail)
          return errorResponse("Find this quarry's tracks on the sector map.");
        const [world, progress] = await Promise.all([
          fetchPublishedMapRevision(ctx.drizzle, user.sector),
          findHuntingProgressForAccept(ctx.drizzle, ctx, session),
        ]);
        const allowance = huntingAllowance(contract, progress);
        const trail = world && huntTrail(world.map, contract, allowance.used);
        if (
          !world ||
          !progress ||
          !trail ||
          allowance.cooling ||
          !allowance.remaining ||
          world.id !== input.trail.mapId ||
          allowance.used !== input.trail.used ||
          progress.version !== input.trail.progressVersion ||
          user.longitude !== trail.track.x ||
          user.latitude !== trail.track.y
        )
          return errorResponse(moved);
        onTrack = huntingTrailGuard(
          ctx.drizzle,
          user,
          world.id,
          contract.id,
          progress.version,
        );
      }
      if (readiness?.notice) {
        const recovery = await claimUserSnapshot({
          client: ctx.drizzle,
          userId: ctx.userId,
          updatedAt: readiness.initial.updatedAt,
          readiness,
        });
        if (!recovery.success)
          return errorResponse("Your activity changed. Please try again.");
      }
      const saved = await updateHuntingSessionForSessionAction(
        ctx.drizzle,
        contract,
        and(guard, onTrack),
      );
      return actionReadinessResponse(
        saved.rowsAffected === 1
          ? {
              success: true,
              ...getUnchangedHuntingUserUpdate(),
              message: "Preparation started.",
            }
          : errorResponse("Your session changed."),
        readiness,
        ctx.drizzle,
      );
    }),
  /** Validate accepted terms and preload combat data before guarded encounter admission. */
  start: protectedProcedure
    .use(ratelimitMiddleware)
    .input(
      huntingIdSchema.extend({
        originSocketId: z.string().max(128).optional(),
        trail: trailSchema.extend({ version: z.int() }).optional(),
      }),
    )
    .output(battleStartResponseSchema)
    .mutation(async ({ ctx, input }) => {
      const [initialUser, actionSettings, session, progressRows, materials] =
        await Promise.all([
          fetchActionUser(ctx.drizzle, ctx.userId),
          fetchAllGameSettings(ctx.drizzle),
          findHuntingSessionForUser(ctx.drizzle, ctx),
          listHuntingProgressForGetBoard(ctx.drizzle, ctx),
          listHuntableItems(ctx.drizzle),
        ]);
      const readiness = prepareActionReadiness(initialUser, actionSettings);
      if (readiness.error) return errorResponse(readiness.error);
      const user = readiness.user;
      const contract = session?.content?.contracts.find(
        (c) => c.id === session?.contractId,
      );
      if (!session || session.id !== input.id || session.battleId || !contract)
        return errorResponse("This hunting session is unavailable. Refresh the board.");
      const progress = progressRows.find((p) => p.contractId === contract.id);
      const allowance = huntingAllowance(contract, progress);
      if (
        user.status !== "AWAKE" ||
        user.isBanned ||
        user.isAi ||
        user.battleId ||
        user.sector !== session.sector ||
        !huntingEligibility(user.occupation, user.huntingExperience, contract)
      )
        return errorResponse(
          "You must be an eligible, awake Hunter in the assigned sector.",
        );
      if (!session.readyAt || session.readyAt.getTime() > Date.now())
        return errorResponse("Finish preparing before starting combat.");
      if (!progress || allowance.cooling || allowance.remaining < 1)
        return errorResponse("This contract is on cooldown.");
      const field = session.content?.fieldHunt;
      if (
        field &&
        (!input.trail ||
          input.trail.version !== session.version ||
          input.trail.used !== allowance.used ||
          input.trail.progressVersion !== progress?.version)
      )
        return errorResponse(moved);
      const [world, grantStacks] = await Promise.all([
        fetchPublishedMapRevision(ctx.drizzle, session.sector),
        listItemForGrantUserItems(
          ctx.drizzle,
          ctx.userId,
          contract.rewards.map((reward) => reward.itemId),
          new Date(),
        ),
      ]);
      if (
        !world ||
        !contract.sectors.includes(session.sector) ||
        !findNearestReachableCoordinate(world.map, { x: 0, y: 0 })
      )
        return errorResponse(
          "The encounter location is no longer approved. Select another contract.",
        );
      const trail = field ? huntTrail(world.map, contract, allowance.used) : undefined;
      if (
        field &&
        (!trail ||
          world.id !== input.trail?.mapId ||
          user.longitude !== trail.approach.x ||
          user.latitude !== trail.approach.y)
      )
        return errorResponse(moved);
      if (contract.rewards.some((r) => !materials.some((m) => m.id === r.itemId)))
        return errorResponse(
          "A contract material is unavailable. Please contact staff.",
        );
      return initiateBattle(
        {
          client: ctx.drizzle,
          cacheUserId: ctx.userId,
          returnBattle: true,
          originSocketId: input.originSocketId,
          actionReadiness: readiness,
          userIds: [ctx.userId],
          targetIds: [contract.aiId],
          sector: user.sector,
          ...(trail
            ? {
                longitude: user.longitude,
                latitude: user.latitude,
                biome: getSectorTile(world.map, trail.target)?.battleBiome,
              }
            : {}),
          // Hunts are PvE, so honour the hunter's saved auto combat preference.
          autoCombatFromDefaults: true,
          hunting: {
            // initiateBattle captures the eligible passive bonus from its preloaded hunter.
            huntingBonusQuantity: 0,
            ...(trail ? { mapId: world.id } : {}),
            userId: ctx.userId,
            sessionId: session.id,
            sessionVersion: session.version,
            habitatId: session.habitatId,
            contract,
            used: allowance.used,
            progressVersion: progress.version,
            huntingExperience: user.huntingExperience,
            materialNames: Object.fromEntries(materials.map((m) => [m.id, m.name])),
            materialStacks: Object.fromEntries(
              materials.map((m) => [m.id, getEffectiveStackSize(m)]),
            ),
            grantStacks,
          },
        },
        "HUNTING",
        0,
      );
    }),
});

/**
 * Start a reduced allowance's cooldown without changing its consumed hunts.
 * The caller must release the session on this same transaction client first; failures
 * must roll back both operations. Habitat revisions and active-session guards prevent
 * applying superseded rules or changing another accepted contract's allowance.
 */
const reconcileInactiveAllowance = async (
  client: DrizzleClient,
  userId: string,
  habitatId: string,
  contractId: string,
) => {
  // This read depends on releasing the session: a concurrent save must see the
  // allowance as inactive, or finish before we read its updated terms.
  const habitat = await findHuntingHabitatForReconcileInactiveAllowance(
    client,
    habitatId,
  );
  const contract = habitat?.content.contracts.find((c) => c.id === contractId);
  if (!habitat || !contract) return;
  await updateHuntingProgressForReconcileInactiveAllowance(
    client,
    contract,
    userId,
    habitatId,
    habitat,
  );
};

/** Sectors whose published map offers a reachable coordinate. */
const getReachableHuntingSectors = (maps: Map<number, NormalizedSectorMap>) =>
  new Set(
    [...maps]
      .filter(([, map]) => findNearestReachableCoordinate(map, { x: 0, y: 0 }))
      .map(([sector]) => sector),
  );
