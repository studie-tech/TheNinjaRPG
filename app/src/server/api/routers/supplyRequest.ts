import { z } from "zod";
import {
  getSupplyRequestInventoryUpdate,
  getSupplyRequestUserUpdate,
  getTaskRollUserUpdate,
} from "@/deltas/supplyRequest";
import {
  OCCUPATIONS,
  PROFESSION_TASK_ROLL_LIMIT,
  PROFESSION_TASK_SILVER,
  SUPPLY_REQUEST_BUNDLE_SIZE,
  SUPPLY_REQUEST_DAILY_LIMIT,
} from "@/drizzle/constants";
import {
  getProfessionTask,
  getProfessionTaskOffer,
  planTaskTurnIn,
  taskRollsUsed,
} from "@/libs/professionTask";
import { filterQuestTrackersForDbPersist, getNewTrackers } from "@/libs/quest";
import { getExperienceTrackerTasks } from "@/libs/quest/rewards";
import {
  getSupplyRequestReward,
  isSupplyStackAvailable,
  matchesSupplyProfession,
  supplyExperienceField,
  supplyRequestBlockMessage,
  supplyRequestsUsed,
} from "@/libs/supplyRequest";
import { fetchTaskSources, rememberTaskTarget } from "@/queries/professionTask";
import { fetchUser } from "@/queries/profile";
import {
  listSupplyRequestStacks,
  submitSupplyRequestAtomically,
} from "@/queries/supplyRequest";
import { fetchUpdatedUser } from "@/routers/profile";
import { errorResponse, protectedProcedure } from "@/server/api/trpc";
import type { DrizzleClient } from "@/server/db";
import {
  actionReadinessResponse,
  prepareActionReadiness,
} from "@/server/utils/actionReadiness";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";
import { handleQuestConsequences } from "@/server/utils/questConsequences";
import { getNextUserSnapshotAt, nextUtcDayAt } from "@/utils/time";
import { inventoryQuantityChangeSchema } from "@/validators/inventory";
import { dateInputSchema } from "@/validators/misc";
import { userDeltaResponseSchema } from "@/validators/userCache";

const reviewedTask = z.object({
  taskDay: z.iso.date(),
  itemId: z.string().min(1).max(191),
  quantity: z.int().positive(),
  experience: z.int().positive(),
  occupation: z.enum(OCCUPATIONS),
  auctionMaxPrice: z.int().positive(),
  rolls: z.int().min(0).max(PROFESSION_TASK_ROLL_LIMIT).default(0),
});

const matchesReviewedTask = (
  task: NonNullable<ReturnType<typeof getProfessionTask>>,
  input: z.output<typeof reviewedTask>,
) =>
  task.day === input.taskDay &&
  task.itemId === input.itemId &&
  task.occupation === input.occupation &&
  task.quantity === input.quantity &&
  task.experience === input.experience &&
  task.auctionMaxPrice === input.auctionMaxPrice &&
  task.rolls === input.rolls;

/** Profession tasks and supply requests share protected inventory and quest settlement. */
export const supplyRequestProcedures = {
  getProfessionTask: protectedProcedure
    .input(z.object({ occupation: z.enum(OCCUPATIONS).nullable() }))
    .query(async ({ ctx, input }) => {
      const [user, stacks, sources] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        listSupplyRequestStacks(ctx.drizzle, ctx.userId),
        input.occupation
          ? fetchTaskSources(ctx.drizzle, input.occupation, ctx.userId)
          : undefined,
      ]);
      const now = new Date();
      const blocked = supplyRequestBlockMessage(user, now, true);
      const task =
        sources && !blocked && user.occupation === input.occupation
          ? getProfessionTask(user, sources, now)
          : undefined;
      // Keep the offer stable if the player ranks up while collecting the goods.
      const saved = task && user.professionTaskTargets?.[task.occupation];
      if (task && (saved?.day !== task.day || saved.itemId !== task.itemId)) {
        const write = await rememberTaskTarget(ctx.drizzle, user, task);
        if (!write.rowsAffected) {
          // A simultaneous first view can have recorded the same offer.
          const latest = await fetchUser(ctx.drizzle, ctx.userId);
          const target = latest.professionTaskTargets?.[task.occupation];
          if (
            target?.day !== task.day ||
            target.itemId !== task.itemId ||
            taskRollsUsed(latest.professionTaskTargets, task.day) !== task.rolls ||
            latest.occupation !== task.occupation ||
            supplyRequestBlockMessage(latest, now, true)
          ) {
            return {
              task: undefined,
              owned: 0,
              blocked: "Your occupation or task changed. Reopen Tasks to review it.",
              nextResetAt: nextUtcDayAt(now),
            };
          }
        }
      }
      const owned = task
        ? stacks
            .filter(
              (stack) =>
                stack.itemId === task.itemId && isSupplyStackAvailable(stack, now, 1),
            )
            .reduce((total, stack) => total + stack.quantity, 0)
        : 0;
      return { task, owned, blocked, nextResetAt: nextUtcDayAt(now) };
    }),
  rollProfessionTask: protectedProcedure
    .input(
      reviewedTask.extend({
        rolls: z.int().nonnegative(),
        rollCost: z.int().positive(),
      }),
    )
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      const [updatedUser, sources] = await Promise.all([
        fetchUpdatedUser({
          client: ctx.drizzle,
          userId: ctx.userId,
          rejectIsolatedPyramid: true,
        }),
        fetchTaskSources(ctx.drizzle, input.occupation, ctx.userId),
      ]);
      if (!updatedUser.user) return errorResponse("Character could not be loaded.");
      const now = new Date();
      const readiness = prepareActionReadiness(
        updatedUser.user,
        updatedUser.settings,
        now,
      );
      if (readiness.error) return errorResponse(readiness.error);
      const user = readiness.user;
      const blocked = supplyRequestBlockMessage(user, now, true);
      if (blocked) return errorResponse(blocked);
      const saved = user.professionTaskTargets?.[input.occupation];
      const changed = "Your task changed. Review it before rolling again.";
      if (
        user.occupation !== input.occupation ||
        saved?.day !== input.taskDay ||
        saved.itemId !== input.itemId
      )
        return errorResponse(changed);
      const offer = getProfessionTaskOffer(user, sources, now);
      if (!offer || !matchesReviewedTask(offer.task, input))
        return errorResponse(changed);
      const { task, replacement } = offer;
      if (task.rolls >= PROFESSION_TASK_ROLL_LIMIT)
        return errorResponse("You have used all of today's rolls.");
      if (!replacement || task.rollCost === null)
        return errorResponse("No other mission is available at your rank.");
      if (task.rollCost !== input.rollCost) return errorResponse(changed);
      if (user.money < task.rollCost)
        return errorResponse("You do not have enough Ryo to roll another mission.");
      const updatedAt = getNextUserSnapshotAt(user.updatedAt, now);
      const write = await rememberTaskTarget(
        ctx.drizzle,
        user,
        { ...replacement, rolls: task.rolls + 1 },
        { cost: task.rollCost, now, updatedAt, readiness },
      );
      if (!write.rowsAffected) return errorResponse(changed);
      return actionReadinessResponse(
        {
          success: true,
          message: `Rolled a new mission for ${task.rollCost.toLocaleString()} Ryo.`,
          ...getTaskRollUserUpdate(
            task.rollCost,
            updatedAt,
            updatedUser.requiresUserRefresh,
            updatedUser.requiresProgressionRefresh,
          ),
        },
        readiness,
        ctx.drizzle,
      );
    }),
  getSupplyRequest: protectedProcedure.query(async ({ ctx }) => {
    const [user, stacks] = await Promise.all([
      fetchUser(ctx.drizzle, ctx.userId),
      listSupplyRequestStacks(ctx.drizzle, ctx.userId),
    ]);
    const now = new Date();
    return {
      occupation: user.occupation,
      blocked: supplyRequestBlockMessage(user, now),
      remaining: SUPPLY_REQUEST_DAILY_LIMIT - supplyRequestsUsed(user, now),
      nextResetAt: nextUtcDayAt(now),
      stacks: stacks
        .filter(
          (stack) =>
            isSupplyStackAvailable(stack, now) &&
            matchesSupplyProfession(stack.item, user.occupation) &&
            (stack.item.auctionMaxPrice ?? 0) > 0,
        )
        .map((stack) => ({
          id: stack.id,
          itemId: stack.itemId,
          quantity: stack.quantity,
          updatedAt: stack.updatedAt,
          name: stack.item.name,
          image: stack.item.image,
          auctionMaxPrice: stack.item.auctionMaxPrice ?? 0,
        })),
    };
  }),
  submitSupplyRequest: protectedProcedure
    .input(
      z.union([
        reviewedTask,
        z.object({
          userItemId: z.string().min(1).max(191),
          quantity: z.int().positive().multipleOf(SUPPLY_REQUEST_BUNDLE_SIZE),
          expectedQuantity: z.int().positive(),
          expectedUpdatedAt: dateInputSchema,
          occupation: z.enum(OCCUPATIONS),
          auctionMaxPrice: z.int().positive(),
        }),
      ]),
    )
    .output(
      userDeltaResponseSchema.extend({
        inventoryChanges: z.array(inventoryQuantityChangeSchema).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const isTask = "taskDay" in input;
      const [updatedUser, stacks, sources] = await Promise.all([
        fetchUpdatedUser({
          client: ctx.drizzle,
          userId: ctx.userId,
          rejectIsolatedPyramid: true,
        }),
        listSupplyRequestStacks(
          ctx.drizzle,
          ctx.userId,
          isTask ? undefined : input.userItemId,
          isTask ? input.itemId : undefined,
        ),
        isTask
          ? fetchTaskSources(ctx.drizzle, input.occupation, ctx.userId)
          : undefined,
      ]);
      const initialUser = updatedUser.user;
      if (!initialUser) return errorResponse("Character could not be loaded.");
      const now = new Date();
      const readiness = prepareActionReadiness(initialUser, updatedUser.settings, now);
      if (readiness.error) return errorResponse(readiness.error);
      const user = readiness.user;
      const blocked = supplyRequestBlockMessage(user, now, isTask);
      if (blocked) return errorResponse(blocked);
      if (!user.occupation || user.occupation !== input.occupation)
        return errorResponse("Your profession changed. Review your supplies again.");
      const occupation = user.occupation;
      const task = sources ? getProfessionTask(user, sources, now) : undefined;
      const auctionMaxPrice = input.auctionMaxPrice;
      if (isTask && (!task || !matchesReviewedTask(task, input)))
        return errorResponse("Your task changed. Review today's task and try again.");
      const available = stacks.filter(
        (stack) =>
          isSupplyStackAvailable(stack, now, isTask ? 1 : SUPPLY_REQUEST_BUNDLE_SIZE) &&
          matchesSupplyProfession(stack.item, occupation) &&
          stack.item.auctionMaxPrice === auctionMaxPrice,
      );
      const plan = planTaskTurnIn(available, input.quantity);
      const stack = plan[0]?.stack;
      if (
        !stack ||
        (!isTask &&
          (stack.quantity !== input.expectedQuantity ||
            +stack.updatedAt !== +input.expectedUpdatedAt))
      )
        return errorResponse(
          "These supplies changed or are unavailable. Review your inventory and try again.",
        );
      const reward = task ?? getSupplyRequestReward(auctionMaxPrice, input.quantity);
      const supplyUsed = supplyRequestsUsed(user, now);
      const field = supplyExperienceField(user.occupation);
      if (
        !Number.isSafeInteger(user.money + reward.ryo) ||
        !Number.isSafeInteger(reward.experience) ||
        (task && user.seichiSilver > 2147483647 - PROFESSION_TASK_SILVER) ||
        user[field] + reward.experience > 2147483647
      )
        return errorResponse("This submission exceeds the profession reward limit.");
      const updatedAt = getNextUserSnapshotAt(user.updatedAt, now);
      const nextUser = {
        ...user,
        [field]: user[field] + reward.experience,
        ...(task
          ? { professionTaskAt: now, seichiSilver: user.seichiSilver + task.silver }
          : { supplyRequestAt: now, supplyRequestCount: supplyUsed + 1 }),
      };
      const { trackers, consequences, notifications, questIdsUpdated } = getNewTrackers(
        nextUser,
        getExperienceTrackerTasks({
          reward_medical_experience: 0,
          reward_crafting_experience:
            user.occupation === "CRAFTING" ? reward.experience : 0,
          reward_gathering_experience:
            user.occupation === "GATHERING" ? reward.experience : 0,
          reward_hunting_experience:
            user.occupation === "HUNTER" ? reward.experience : 0,
        }),
      );
      nextUser.questData = filterQuestTrackersForDbPersist(trackers, user, true);
      const result = await handleQuestConsequences(
        ctx.drizzle,
        nextUser,
        consequences,
        notifications,
        {
          readiness,
          alwaysClaimUserState: true,
          partyTrackers: trackers,
          claimUserState: async ({
            userId,
            updatedAt: expectedUpdatedAt,
            set = {},
            where,
            readiness,
          }) => {
            const claim = (client: Pick<DrizzleClient, "execute" | "select">) =>
              submitSupplyRequestAtomically(
                client,
                { userId, updatedAt: expectedUpdatedAt, occupation },
                plan,
                {
                  ryo: reward.ryo,
                  experience: reward.experience,
                  supplyUsed,
                  taskItemUpdatedAt: task?.updatedAt,
                  taskTargets: user.professionTaskTargets,
                  auctionMaxPrice,
                  claimedAt: now,
                  updatedAt,
                  questData: nextUser.questData ?? [],
                },
                readiness,
                { set, where },
              );
            if (plan.length === 1)
              return {
                success: (await claim(ctx.drizzle)).rowsAffected === 2,
                claimedAt: updatedAt,
              };
            // A joined UPDATE can match only part of a split delivery. Up to 100
            // stacks exceed MySQL's join limit for guarding every row by alias.
            const changed = new Error("Incomplete profession delivery");
            try {
              await retryOnDeadlock(() =>
                ctx.drizzle.transaction(async (tx) => {
                  const result = await claim(tx);
                  if (result.rowsAffected !== plan.length + 1) throw changed;
                }),
              );
              return { success: true, claimedAt: updatedAt };
            } catch (error) {
              if (error !== changed) throw error;
              return { success: false, claimedAt: updatedAt };
            }
          },
        },
      );
      if (!result.claimed)
        return errorResponse(
          "Your supplies or character changed. Refresh the request and try again.",
        );
      return actionReadinessResponse(
        {
          success: true,
          message: [
            `Submitted ${input.quantity}x ${stack.item.name} for ${reward.ryo.toLocaleString()} Ryo${task ? "," : " and"} ${reward.experience.toLocaleString()} ${user.occupation.toLowerCase()} EXP${task ? ` and ${task.silver} Seichi Silver` : ""}.`,
            ...result.notifications,
          ].join("\n"),
          ...getSupplyRequestUserUpdate(
            {
              user: { ...nextUser, updatedAt, questData: trackers },
              updatedUser,
              consequences,
              questIdsUpdated,
              allConsumptions: plan.map(({ stack }) => ({ userItemId: stack.id })),
            },
            reward.ryo,
            task?.silver,
          ),
          inventoryChanges: getSupplyRequestInventoryUpdate(
            plan,
            updatedAt,
            {
              craftingItemsChanged: updatedUser.craftingItemsChanged,
              startedQueuedJobs: updatedUser.startedQueuedJobs,
              failRewardItemsGranted:
                updatedUser.failRewardItemsGranted || result.failRewardItemsGranted,
            },
            consequences,
          ),
        },
        readiness,
        ctx.drizzle,
        result.committedActivity,
      );
    }),
};
