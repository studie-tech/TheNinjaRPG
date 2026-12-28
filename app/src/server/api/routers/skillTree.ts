import { eq, isNull, like, notInArray, or, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { z } from "zod";
import { getUserProgressionUpdate } from "@/deltas/profile";
import {
  getPurchasedSkill,
  getPurchaseSkillUserUpdate,
  getResetSkillPointsUserUpdate,
} from "@/deltas/skillTree";
import {
  COST_SKILL_RESET,
  IMG_AVATAR_DEFAULT,
  SKILL_RESET_STAFF_RELATED_MSG,
  SKILL_TREE_RESET_FREE,
} from "@/drizzle/constants";
import { skillTree } from "@/drizzle/schema";
import { reservedContentDeletionError } from "@/libs/reservedContent";
import {
  hasSkillPathConflict,
  isSkillVisible,
  SKILL_RESET_WARNING,
  skillsConflict,
} from "@/libs/skillRequirements";
import { getResetAllowance } from "@/libs/skillReset";
import { callDiscordContent } from "@/libs/socials";
import { fetchContentViewerRole, findUserById } from "@/queries/profile";
import {
  deleteSkillTreeFolderForDeleteFolder,
  deleteSkillTreeForDelete,
  deleteUserSkillForResetAllUsersSkillPoints,
  deleteUserSkills,
  fetchUserSkills,
  findSkillTreeFolderForDeleteFolder,
  findSkillTreeFolderForUpdate,
  findSkillTreeFolderForUpdateFolder,
  findSkillTreeForDelete,
  findSkillTreeForUpdate,
  findSkillWithFolderById,
  insertActionLogForDelete,
  insertActionLogForResetAllUsersSkillPoints,
  insertActionLogForResetAllUsersSkillPoints2,
  insertActionLogForResetSkillPoints,
  insertActionLogForUpdate,
  insertSkillTreeFolderForCreateFolder,
  insertSkillTreeForCreate,
  insertUserSkillForPurchaseSkill,
  listBlockedSkillTargets,
  listItemForDelete,
  listJutsuForDelete,
  listSkillTreeFolderForGetAllFolders,
  listSkillTreeForDelete,
  listSkillTreeForDeleteFolder,
  listSkillTreeForGetAll,
  listSkillTreeForGetAllNames,
  listSkillTreeForGetFolderStats,
  listSkillTreeForUpdate,
  listUserSkillForDelete,
  selectSkillTreeFolderForGetAll,
  selectUserSkillForResetAllUsersSkillPoints,
  updateSkillTreeFolderForReorderFolders,
  updateSkillTreeFolderForUpdateFolder,
  updateSkillTreeForUpdate,
  updateUserDataForResetSkillPoints,
  updateUserSkillForPurchaseSkill,
} from "@/queries/skillTree";
import { fetchUpdatedUser } from "@/routers/profile";
import {
  baseServerResponse,
  createTRPCRouter,
  errorResponse,
  protectedProcedure,
  publicProcedure,
} from "@/server/api/trpc";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";
import { offsetPage } from "@/server/utils/pagination";
import { calculateContentDiff } from "@/utils/diff";
import { freeAllowanceNote, getUserFederalStatus } from "@/utils/paypal";
import {
  canAccessHiddenSkillTree,
  canChangeContent,
  canUnequipAllUsers,
  getContentRole,
} from "@/utils/permissions";
import { SkillTreeValidator } from "@/validators/combat";
import { idSchema } from "@/validators/misc";
import {
  type SkillTreeFilteringSchema,
  skillTreeFilteringSchema,
} from "@/validators/skillTree";
import { userDeltaResponseSchema } from "@/validators/userCache";

/** What the player confirmed, so a reset shown as free is never charged. */
const resetSkillPointsSchema = z.object({ expectFree: z.boolean() }).optional();

const skillTreeFolderSchema = z.object({
  name: z.string().min(1).max(191),
  image: z.string().max(512).optional(),
  description: z.string().optional(),
  hidden: z.boolean().optional(),
  order: z.int().optional(),
});

export const skillTreeRouter = createTRPCRouter({
  // Get all skill names for selectors
  getAllNames: publicProcedure
    .meta({ mcp: { description: "Get all skill names for selectors" } })
    .query(async ({ ctx }) => {
      const [viewerRole, skills] = await Promise.all([
        fetchContentViewerRole(ctx.drizzle, ctx.userId),
        listSkillTreeForGetAllNames(ctx.drizzle),
      ]);
      return skills
        .filter((skill) => isSkillVisible(skill, canAccessHiddenSkillTree(viewerRole)))
        .map(({ id, name, tier, skillType }) => ({ id, name, tier, skillType }));
    }),
  // Get single skill by ID
  get: publicProcedure
    .meta({ mcp: { description: "Get a skill by ID" } })
    .input(idSchema)
    .query(async ({ ctx, input }) => {
      const [viewerRole, skill] = await Promise.all([
        fetchContentViewerRole(ctx.drizzle, ctx.userId),
        findSkillWithFolderById(ctx.drizzle, input.id),
      ]);
      // React Query rejects undefined query data, so missing/hidden skills resolve to null.
      return skill && isSkillVisible(skill, canAccessHiddenSkillTree(viewerRole))
        ? skill
        : null;
    }),

  // Get all skills for tree view
  getAll: publicProcedure
    .meta({ mcp: { description: "Get all skills with filtering" } })
    .input(
      z
        .object({
          cursor: z.number().nullish(),
          limit: z.number().min(1).max(500),
        })
        .extend(skillTreeFilteringSchema.shape)
        .optional(),
    )
    .query(async ({ ctx, input }) => {
      const limit = input?.limit ? input.limit : 50;
      const { skip, cursorAfter } = offsetPage({ cursor: input?.cursor, limit });

      // Build where conditions using the generalized filter function
      const baseFilters = skillTreeDatabaseFilter(input || {});

      // Visibility must be applied before pagination, so this query depends on the viewer.
      const viewerRole = await fetchContentViewerRole(ctx.drizzle, ctx.userId);
      if (!canAccessHiddenSkillTree(viewerRole)) {
        baseFilters.push(
          eq(skillTree.hidden, false),
          or(
            isNull(skillTree.folderId),
            notInArray(skillTree.folderId, selectSkillTreeFolderForGetAll(ctx.drizzle)),
          )!,
        );
      }
      const results = await listSkillTreeForGetAll(
        ctx.drizzle,
        baseFilters,
        limit,
        skip,
      );

      const nextCursor = cursorAfter(results);
      return {
        data: results,
        nextCursor,
      };
    }),

  // Get user's purchased skills
  getUserSkills: protectedProcedure
    .meta({ mcp: { description: "Get user's purchased skills" } })
    .query(async ({ ctx }) => {
      const [viewerRole, skills] = await Promise.all([
        fetchContentViewerRole(ctx.drizzle, ctx.userId),
        fetchUserSkills(ctx.drizzle, ctx.userId),
      ]);
      const activatedSkills = skills.filter((entry) => entry.activated);
      const includeHidden = canAccessHiddenSkillTree(viewerRole);
      const restricted = [
        ...new Set(
          activatedSkills.flatMap(({ skill }) =>
            isSkillVisible(skill, includeHidden) ? [] : skill.restrictedSkillIds,
          ),
        ),
      ];
      const targets = restricted.length
        ? await listBlockedSkillTargets(ctx.drizzle, restricted)
        : [];
      return {
        skills: skills.filter((entry) => isSkillVisible(entry.skill, includeHidden)),
        // The modal checks visible rows directly. Only hidden sources need supplemental IDs.
        blockedSkillIds: targets
          .filter(
            (target) =>
              isSkillVisible(target, includeHidden) &&
              (target.skillType !== "SPECIAL" ||
                skills.some((entry) => entry.skillId === target.id)),
          )
          .map((target) => target.id),
        // Prerequisites remain satisfied even when an activated skill becomes hidden.
        activatedSkillIds: activatedSkills.map((entry) => entry.skillId),
        activatedSkillCount: activatedSkills.length,
        // Hidden activated skills still consume points even when their details are inaccessible.
        usedSkillPoints: activatedSkills.reduce(
          (total, entry) => total + entry.skill.costSkillPoints,
          0,
        ),
      };
    }),

  // Purchase a skill or activate an unlocked skill
  purchaseSkill: protectedProcedure
    .meta({ mcp: { description: "Purchase or activate a skill" } })
    .input(z.object({ skillId: z.string() }))
    .output(
      userDeltaResponseSchema.extend({
        purchasedSkill: z
          .custom<Awaited<ReturnType<typeof fetchUserSkills>>[number]>()
          .optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      // Fetch all required data in parallel
      const [snapshot, skill, userSkills] = await Promise.all([
        fetchUpdatedUser({
          client: ctx.drizzle,
          userId: ctx.userId,
        }),
        findSkillWithFolderById(ctx.drizzle, input.skillId),
        fetchUserSkills(ctx.drizzle, ctx.userId),
      ]);

      const { user } = snapshot;
      if (!user) return errorResponse("User not found");
      if (
        !skill ||
        !isSkillVisible(skill, canAccessHiddenSkillTree(getContentRole(user)))
      ) {
        return errorResponse("Skill not found");
      }

      const activatedRows = userSkills.filter((us) => us.activated);
      if (activatedRows.some((row) => skillsConflict(skill, row.skill))) {
        return errorResponse(
          `An active skill conflicts with this choice. ${SKILL_RESET_WARNING}`,
        );
      }

      // Check prerequisites
      const activatedSkillIds = activatedRows.map((us) => us.skillId);
      const hasAllPrereqs = skill.requiredSkillIds.every((reqId) =>
        activatedSkillIds.includes(reqId),
      );
      if (!hasAllPrereqs) {
        return errorResponse("Prerequisites not met");
      }

      // Calculate total used skill points (only activated skills count)
      const totalUsedSkillPoints = activatedRows.reduce(
        (total, userSkill) => total + userSkill.skill.costSkillPoints,
        0,
      );

      // Check if user has enough skill points (available = total - used)
      const availableSkillPoints = user.skillPoints - totalUsedSkillPoints;
      if (availableSkillPoints < skill.costSkillPoints) {
        return errorResponse("Not enough skill points");
      }

      // For special skills, the user should already have it
      const existingUserSkill = userSkills.find((us) => us.skillId === input.skillId);
      if (skill.skillType === "SPECIAL" && !existingUserSkill) {
        return errorResponse(
          "You cannot activate this special skill without unlocking it first",
        );
      }

      const activatedSkills = [
        ...userSkills.filter((entry) => entry.activated && entry.skillId !== skill.id),
        {
          skillId: skill.id,
          activated: true,
          skill: { target: skill.target, effects: skill.effects },
        },
      ];
      const progression =
        snapshot.requiresProgressionRefresh === false
          ? getUserProgressionUpdate(user, snapshot.publishedAchievementIds)
          : undefined;
      const cacheUpdate = progression
        ? {
            ...progression,
            ...getPurchaseSkillUserUpdate({
              progressionUserPatch: progression.userPatch,
              activatedSkills,
              user,
            }),
          }
        : {};
      const purchasedSkill = getPurchasedSkill({
        existingUserSkill,
        skill,
        userSkillId: nanoid(),
        userId: ctx.userId,
        purchasedAt: new Date(),
      });

      // Check if skill is already owned
      if (existingUserSkill) {
        if (existingUserSkill.activated) {
          return errorResponse("Skill already activated");
        }
        const result = await updateUserSkillForPurchaseSkill(
          ctx.drizzle,
          existingUserSkill,
          skill,
        );
        // A reset can remove the unlocked row after the opening reads, and a
        // concurrent purchase can spend the points this activation counted on.
        if (result.rowsAffected === 0) {
          return errorResponse("Your skills changed. Please try again.");
        }
        return {
          success: true,
          message: `Successfully activated ${skill.name}!`,
          ...cacheUpdate,
          purchasedSkill,
        };
      }

      // Purchase the skill (add to userSkill table, activated by default). The insert
      // re-checks the point budget against the skills activated when it runs, and the
      // unique index on (userId, skillId) leaves a concurrent purchase of the same
      // skill as the only row, so neither race grants more than the points allow.
      const inserted = await insertUserSkillForPurchaseSkill(
        ctx.drizzle,
        {
          id: purchasedSkill.id,
          userId: ctx.userId,
          skillId: skill.id,
          purchasedAt: purchasedSkill.purchasedAt,
        },
        skill,
      );
      if (inserted.rowsAffected === 0) {
        return errorResponse("Your skills changed. Please try again.");
      }

      return {
        success: true,
        message: `Successfully purchased ${skill.name}!`,
        ...cacheUpdate,
        purchasedSkill,
      };
    }),

  // Admin: Create new skill with placeholder data
  create: protectedProcedure.output(baseServerResponse).mutation(async ({ ctx }) => {
    // Check permissions
    const user = await findUserById(ctx.drizzle, ctx.userId);
    if (!user || !canChangeContent(user.role)) {
      return errorResponse("You are not authorized to create skills");
    }
    // New skills start hidden, so their creator must be allowed to access them.
    if (!canAccessHiddenSkillTree(user.role)) {
      return errorResponse("You are not authorized to create hidden skills");
    }

    const id = nanoid();
    await insertSkillTreeForCreate(ctx.drizzle, id);

    await callDiscordContent(user.username, `Created skill: New Skill - ${id}`, [
      "skill created",
    ]);

    return { success: true, message: id };
  }),

  // Admin: Update skill
  update: protectedProcedure
    .input(z.object({ id: z.string(), data: SkillTreeValidator }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Check permissions
      const requestedFolderId = input.data.folderId || null;
      const restrictions = input.data.restrictedSkillIds;
      const [user, skill, skillWithName, targetFolder, graph] = await Promise.all([
        findUserById(ctx.drizzle, ctx.userId),
        findSkillWithFolderById(ctx.drizzle, input.id),
        findSkillTreeForUpdate(ctx.drizzle, input),
        requestedFolderId
          ? findSkillTreeFolderForUpdate(ctx.drizzle, requestedFolderId)
          : Promise.resolve(null),
        listSkillTreeForUpdate(ctx.drizzle),
      ]);
      if (!user || !canChangeContent(user.role)) {
        return errorResponse("You are not authorized to edit this content");
      }
      const canViewHidden = canAccessHiddenSkillTree(user.role);
      // A hidden skill, or a skill in a hidden folder, is invisible to this role.
      if (!skill || !isSkillVisible(skill, canViewHidden)) {
        return errorResponse("Skill not found");
      }
      // Hiding the skill or moving it into a hidden folder would make this save unreadable.
      if (!canViewHidden && (input.data.hidden || targetFolder?.hidden)) {
        return errorResponse("You are not authorized to hide skills");
      }
      if (skillWithName && skillWithName.id !== skill.id)
        return errorResponse("Skill name already exists");

      const data = {
        ...input.data,
        image: input.data.image || IMG_AVATAR_DEFAULT,
        folderId: requestedFolderId,
        restrictedSkillIds: restrictions ?? skill.restrictedSkillIds,
        hidden: input.data.hidden,
      };
      const prerequisites = graph.filter((node) =>
        data.requiredSkillIds.includes(node.id),
      );
      const dependents = graph.filter((node) =>
        node.requiredSkillIds.includes(skill.id),
      );
      const targets = graph.filter((node) => restrictions?.includes(node.id));
      const changesHierarchy =
        skill.tier !== data.tier ||
        JSON.stringify(skill.requiredSkillIds) !==
          JSON.stringify(data.requiredSkillIds);
      if (
        restrictions &&
        (targets.length !== restrictions.length ||
          targets.some(
            (target) =>
              target.id === skill.id ||
              (!skill.restrictedSkillIds.includes(target.id) &&
                !isSkillVisible(target, canViewHidden)),
          ))
      ) {
        return errorResponse(
          "Choose distinct, available skills other than this skill for restrictions.",
        );
      }
      if (hasSkillPathConflict(graph, { ...data, id: skill.id })) {
        return errorResponse(
          "A skill cannot be mutually exclusive with a prerequisite.",
        );
      }
      if (
        changesHierarchy &&
        (prerequisites.length !== data.requiredSkillIds.length ||
          prerequisites.some((tier) => tier.id === skill.id || tier.tier >= data.tier))
      ) {
        return errorResponse(
          "Prerequisites must belong to the same path and bloodline, and a lower tier",
        );
      }
      if (changesHierarchy && dependents.some((tier) => tier.tier <= data.tier))
        return errorResponse(
          "This change would invalidate a dependent tier. Update its prerequisites first",
        );

      // The folder relation is only for the visibility check above.
      const { folder: _currentFolder, ...skillRecord } = skill;

      const diff = calculateContentDiff(skillRecord, {
        id: skill.id,
        createdAt: skill.createdAt,
        updatedAt: skill.updatedAt,
        ...data,
      });

      if (diff.length > 0) {
        const changesGraph =
          changesHierarchy ||
          JSON.stringify(data.restrictedSkillIds) !==
            JSON.stringify(skill.restrictedSkillIds);
        const result = await updateSkillTreeForUpdate(
          ctx.drizzle,
          data,
          skill,
          changesGraph ? graph : undefined,
        );
        if (result.rowsAffected !== 1)
          return errorResponse("Skill tree changed. Refresh and try again.");

        await Promise.all([
          insertActionLogForUpdate(ctx.drizzle, ctx, diff, skill),
          callDiscordContent(user.username, skill.name, diff, skill.image),
        ]);
      }

      return { success: true, message: `Data updated: ${diff.join(". ")}` };
    }),

  // Admin: Delete skill
  delete: protectedProcedure
    .input(idSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const [user, skill, usersWithSkill, dependents, requiredItems, requiredJutsus] =
        await Promise.all([
          findUserById(ctx.drizzle, ctx.userId),
          findSkillTreeForDelete(ctx.drizzle, input),
          listUserSkillForDelete(ctx.drizzle, input),
          listSkillTreeForDelete(ctx.drizzle, input),
          listItemForDelete(ctx.drizzle, input),
          listJutsuForDelete(ctx.drizzle, input),
        ]);
      if (!user || !canChangeContent(user.role)) {
        return errorResponse("You are not authorized to delete this content");
      }
      // A hidden skill, or a skill in a hidden folder, is invisible to this role.
      if (!skill || !isSkillVisible(skill, canAccessHiddenSkillTree(user.role))) {
        return errorResponse("Skill not found");
      }
      const reservedError = reservedContentDeletionError("skillTree", skill.id);
      if (reservedError) return errorResponse(reservedError);
      if (requiredItems.length || requiredJutsus.length) {
        return errorResponse(
          "Cannot delete a skill required by items or jutsu. Remove their requirements first",
        );
      }
      if (dependents.length)
        return errorResponse(
          "Remove references to this skill from prerequisites or restrictions before deleting it.",
        );
      if (usersWithSkill.length > 0) {
        return errorResponse("Cannot delete skill that users have purchased");
      }

      const result = await deleteSkillTreeForDelete(ctx.drizzle, skill);
      if (result.rowsAffected !== 1)
        return errorResponse("Skill tree changed. Refresh and try again.");
      await insertActionLogForDelete(ctx.drizzle, ctx, skill);

      await callDiscordContent(user.username, `Deleted skill: ${skill.name}`, [
        "skill deleted",
      ]);

      return { success: true, message: "Skill deleted successfully" };
    }),

  // Reset user's skill points (clear all skills and refund points)
  resetSkillPoints: protectedProcedure
    .meta({ mcp: { description: "Reset user's skill tree" } })
    .input(resetSkillPointsSchema)
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      // Fetch user data
      const updatedUser = await fetchUpdatedUser({
        client: ctx.drizzle,
        userId: ctx.userId,
      });
      const { user } = updatedUser;
      // Guard
      if (!user) return errorResponse("User not found");
      // Another session may have reset them already; never spend a reset on nothing
      if (!user.userSkills?.length)
        return errorResponse("You have no activated skills to reset");

      // Determine if this reset is free: always for staff, otherwise within the monthly
      // SKILL_TREE_RESET_FREE allowance every federal status has
      const federalStatus = getUserFederalStatus(user);
      const {
        isFree: isFreeReset,
        isStaff: isStaffFreeReset,
        used: freeResetsUsed,
        next: monthlySkillResets,
      } = getResetAllowance(user);
      const freeNote = freeAllowanceNote(
        SKILL_TREE_RESET_FREE,
        federalStatus,
        freeResetsUsed,
        isStaffFreeReset,
      );

      // Guard: another session may have spent the free reset the player confirmed
      if (input?.expectFree && !isFreeReset) {
        return errorResponse(
          "Your free reset has already been used. Nothing was reset or charged.",
        );
      }

      // Guard: if not free, ensure user can afford
      if (!isFreeReset && user.reputationPoints < COST_SKILL_RESET) {
        return errorResponse(
          `Not enough reputation points. Need ${COST_SKILL_RESET} reputation points.`,
        );
      }

      // MySQL cannot charge the reset and delete skills in one statement.
      // Deactivating instead would let players reuse revoked special unlocks.
      const reset = await retryOnDeadlock(() =>
        ctx.drizzle.transaction(async (tx) => {
          const result = await updateUserDataForResetSkillPoints(
            tx,
            user,
            isFreeReset,
            monthlySkillResets,
          );
          if (result.rowsAffected !== 1) return false;
          await deleteUserSkills(tx, ctx.userId);
          return true;
        }),
      );
      if (!reset)
        return errorResponse(
          "Your skills, reset allowance or reputation balance changed. Refresh and try again",
        );

      const resetActionLogDetails = !isFreeReset
        ? {
            changes: [`Skill tree reset (-${COST_SKILL_RESET} reps)`],
            relatedMsg: `Charged ${COST_SKILL_RESET} reputation points`,
            relatedValue: COST_SKILL_RESET,
          }
        : isStaffFreeReset
          ? {
              changes: ["Skill tree reset (free staff)"],
              relatedMsg: SKILL_RESET_STAFF_RELATED_MSG,
              relatedValue: 0,
            }
          : {
              changes: [`Skill tree reset (free ${federalStatus} - monthly)`],
              relatedMsg: freeNote,
              relatedValue: 0,
            };

      await insertActionLogForResetSkillPoints(
        ctx.drizzle,
        ctx,
        user,
        resetActionLogDetails,
      );

      return {
        success: true,
        ...getResetSkillPointsUserUpdate({
          updatedUserRequiresUserRefresh: updatedUser.requiresUserRefresh,
          isFreeReset,
          monthlySkillResets,
          user,
        }),

        message: `Skill points reset!${isFreeReset ? ` (${freeNote})` : ""}`,
      };
    }),

  // Info: whether current user has a free reset available this month
  getResetInfo: protectedProcedure
    .meta({
      mcp: { description: "Get skill reset info and free resets" },
    })
    .query(async ({ ctx }) => {
      // Query
      const user = await findUserById(ctx.drizzle, ctx.userId);
      // Guard
      if (!user) return { isFree: false, freeResetsUsed: 0, freeResetsRemaining: 0 };
      // Derived
      const { isFree, used, remaining } = getResetAllowance(user);
      // Return
      return { isFree, freeResetsUsed: used, freeResetsRemaining: remaining };
    }),

  // Reset all users' skill points (staff only)
  resetAllUsersSkillPoints: protectedProcedure
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx }) => {
      // Fetch user data to check permissions
      const user = await findUserById(ctx.drizzle, ctx.userId);
      if (!user) return errorResponse("User not found");

      // Check if user has permission to unequip all users
      if (!canUnequipAllUsers(user)) {
        return errorResponse(
          "You don't have permission to reset all users' skill trees",
        );
      }

      // Delete in batches to avoid PlanetScale/Vitess timeouts (vttablet EOF on large single deletes)
      const BATCH_SIZE = 500;
      let totalDeleted = 0;
      let hadUndeletedRows = false;

      while (true) {
        const batch = await selectUserSkillForResetAllUsersSkillPoints(
          ctx.drizzle,
          BATCH_SIZE,
        );

        if (batch.length === 0) break;

        const ids = batch.map((row) => row.id);
        const result = await deleteUserSkillForResetAllUsersSkillPoints(
          ctx.drizzle,
          ids,
        );
        if (result.rowsAffected === 0) {
          hadUndeletedRows = true;
          break;
        }
        totalDeleted += result.rowsAffected;
      }

      if (totalDeleted === 0) {
        return errorResponse(
          hadUndeletedRows
            ? "Failed to reset skill trees"
            : "No skill tree entries to reset",
        );
      }

      if (hadUndeletedRows) {
        await insertActionLogForResetAllUsersSkillPoints(
          ctx.drizzle,
          ctx,
          user,
          totalDeleted,
        );
        return errorResponse(
          `Partial reset: ${totalDeleted} entries cleared, but some entries could not be deleted`,
        );
      }

      // Log the action
      await insertActionLogForResetAllUsersSkillPoints2(ctx.drizzle, ctx, user);

      // Batch deletion cannot bound concurrent inserts or the caller's final skill sources.
      return {
        success: true,
        message: `Reset skill trees (${totalDeleted} entries cleared)`,
      };
    }),

  // ============================================
  // FOLDER ENDPOINTS
  // ============================================

  // Get all folders (with optional hidden filter for admins)
  getAllFolders: publicProcedure
    .meta({ mcp: { description: "Get all skill tree folders" } })
    .input(
      z
        .object({
          includeHidden: z.boolean().optional(),
        })
        .nullish(),
    )
    .query(async ({ ctx, input }) => {
      const [viewerRole, folders] = await Promise.all([
        fetchContentViewerRole(ctx.drizzle, ctx.userId),
        listSkillTreeFolderForGetAllFolders(ctx.drizzle),
      ]);
      const isStaff = canAccessHiddenSkillTree(viewerRole);
      return folders.filter(
        (folder) => (input?.includeHidden && isStaff) || !folder.hidden,
      );
    }),

  // Get folder stats (owned/total skill counts per folder for current user)
  getFolderStats: protectedProcedure
    .meta({ mcp: { description: "Get skill folder progress stats" } })
    .query(async ({ ctx }) => {
      // Fetch all data in parallel for efficiency
      const [allFolders, skills, userSkillsData, viewerRole] = await Promise.all([
        listSkillTreeFolderForGetAllFolders(ctx.drizzle),
        listSkillTreeForGetFolderStats(ctx.drizzle),
        fetchUserSkills(ctx.drizzle, ctx.userId),
        fetchContentViewerRole(ctx.drizzle, ctx.userId),
      ]);
      const includeHidden = canAccessHiddenSkillTree(viewerRole);
      const folders = allFolders.filter((folder) => includeHidden || !folder.hidden);
      const ownedIds = new Set(userSkillsData.map((entry) => entry.skillId));
      const allSkills = skills.filter(
        (skill) =>
          isSkillVisible(skill, includeHidden) &&
          (skill.skillType !== "SPECIAL" || ownedIds.has(skill.id)),
      );

      // Get activated skill IDs (only activated skills count toward progression)
      const ownedSkillIds = new Set(
        userSkillsData.filter((us) => us.activated).map((us) => us.skillId),
      );

      // Calculate stats per folder
      const folderStats = folders.map((folder) => {
        const folderSkills = allSkills.filter((s) => s.folderId === folder.id);
        const totalSkills = folderSkills.length;
        const ownedSkills = folderSkills.filter((s) => ownedSkillIds.has(s.id)).length;
        return {
          folderId: folder.id,
          folderName: folder.name,
          folderImage: folder.image,
          totalSkills,
          ownedSkills,
        };
      });

      // Also add stats for skills without a folder (if any)
      const unassignedSkills = allSkills.filter((s) => !s.folderId);
      if (unassignedSkills.length > 0) {
        folderStats.push({
          folderId: "",
          folderName: "Uncategorized",
          folderImage: "",
          totalSkills: unassignedSkills.length,
          ownedSkills: unassignedSkills.filter((s) => ownedSkillIds.has(s.id)).length,
        });
      }

      return folderStats;
    }),

  // Admin: Create new folder
  createFolder: protectedProcedure
    .input(skillTreeFolderSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Check permissions
      const user = await findUserById(ctx.drizzle, ctx.userId);
      if (!user || !canChangeContent(user.role)) {
        return errorResponse("You are not authorized to create folders");
      }
      if (input.hidden && !canAccessHiddenSkillTree(user.role)) {
        return errorResponse("You are not authorized to create hidden folders");
      }

      const id = nanoid();
      await insertSkillTreeFolderForCreateFolder(ctx.drizzle, id, input);

      return { success: true, message: id };
    }),

  // Admin: Update folder
  updateFolder: protectedProcedure
    .input(z.object({ id: z.string(), data: skillTreeFolderSchema }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Check permissions and fetch folder in parallel
      const [user, folder] = await Promise.all([
        findUserById(ctx.drizzle, ctx.userId),
        findSkillTreeFolderForUpdateFolder(ctx.drizzle, input),
      ]);
      if (!user || !canChangeContent(user.role)) {
        return errorResponse("You are not authorized to edit folders");
      }
      const canViewHidden = canAccessHiddenSkillTree(user.role);
      // A hidden folder is invisible to this role, so it can neither edit nor publish it.
      if (!folder || (folder.hidden && !canViewHidden)) {
        return errorResponse("Folder not found");
      }
      if (input.data.hidden && !canViewHidden) {
        return errorResponse("You are not authorized to hide folders");
      }

      const result = await updateSkillTreeFolderForUpdateFolder(
        ctx.drizzle,
        input,
        folder,
      );
      if (result.rowsAffected === 0) {
        return errorResponse("Folder changed. Refresh and try again");
      }

      return { success: true, message: "Folder updated successfully" };
    }),

  // Admin: Delete folder (with guard for non-empty folders)
  deleteFolder: protectedProcedure
    .input(idSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Check permissions, fetch folder, and fetch skills in folder in parallel
      const [user, folder, skillsInFolder] = await Promise.all([
        findUserById(ctx.drizzle, ctx.userId),
        findSkillTreeFolderForDeleteFolder(ctx.drizzle, input),
        listSkillTreeForDeleteFolder(ctx.drizzle, input),
      ]);
      if (!user || !canChangeContent(user.role)) {
        return errorResponse("You are not authorized to delete folders");
      }
      // A hidden folder is invisible to this role.
      if (!folder || (folder.hidden && !canAccessHiddenSkillTree(user.role))) {
        return errorResponse("Folder not found");
      }
      const reservedError = reservedContentDeletionError("skillTreeFolder", folder.id);
      if (reservedError) return errorResponse(reservedError);
      if (skillsInFolder.length > 0) {
        return errorResponse(
          `Cannot delete folder that contains ${skillsInFolder.length} skill(s). Please move or delete skills first.`,
        );
      }

      await deleteSkillTreeFolderForDeleteFolder(ctx.drizzle, input);

      return { success: true, message: "Folder deleted successfully" };
    }),

  // Admin: Reorder folders (batch update folder ordering)
  reorderFolders: protectedProcedure
    .input(
      z.object({
        folderOrders: z.array(z.object({ id: z.string(), order: z.number() })),
      }),
    )
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Check permissions
      const user = await findUserById(ctx.drizzle, ctx.userId);
      if (!user || !canChangeContent(user.role)) {
        return errorResponse("You are not authorized to reorder folders");
      }

      // Update each folder's order in parallel
      await Promise.all(
        input.folderOrders.map(({ id, order }) =>
          updateSkillTreeFolderForReorderFolders(ctx.drizzle, order, id),
        ),
      );

      return { success: true, message: "Folders reordered successfully" };
    }),
});

/**
 * Builds the where conditions for the skill tree database filter
 * @param input - The input object containing the filter criteria
 * @returns The where conditions for the skill tree database filter
 */
export const skillTreeDatabaseFilter = (input: SkillTreeFilteringSchema) => {
  const filters = [];

  if (input.name) {
    filters.push(like(skillTree.name, `%${input.name}%`));
  }

  const effectFilter = input.effect?.length
    ? or(
        ...input.effect.map(
          (e) =>
            sql`JSON_SEARCH(${skillTree.effects}, 'one', ${e}, NULL, '$[*].type') IS NOT NULL`,
        ),
      )
    : undefined;
  if (effectFilter) filters.push(effectFilter);

  if (input.tier) {
    filters.push(eq(skillTree.tier, input.tier));
  }

  if (input.costSkillPoints) {
    filters.push(eq(skillTree.costSkillPoints, input.costSkillPoints));
  }

  // Viewer permissions are enforced separately from the requested hidden filter.
  if (input.hidden !== undefined) {
    filters.push(eq(skillTree.hidden, input.hidden));
  }

  // Filter by folder ID
  if (input.folderId) {
    if (input.folderId === "uncategorized") {
      filters.push(isNull(skillTree.folderId));
    } else {
      filters.push(eq(skillTree.folderId, input.folderId));
    }
  }

  return filters;
};
