import { after } from "next/server";
import { z } from "zod";
import { getAcceptRequestUserUpdate, getLeaveSenseiUserUpdate } from "@/deltas/sensei";
import { SENSEI_MAX_ACTIVE_STUDENTS, SENSEI_REQUIRED_RANK } from "@/drizzle/constants";
import type { UserData } from "@/drizzle/schema";
import { getServerPusher } from "@/libs/pusher";
import { hasRequiredRank } from "@/libs/rank";
import { fetchUser } from "@/queries/profile";
import {
  fetchStudents,
  updateUserDataForAcceptRequest,
  updateUserDataForRemoveStudent,
} from "@/queries/sensei";
import { fetchRequests, insertRequest } from "@/queries/sparring";
import { fetchRequest, updateRequestState } from "@/routers/sparring";
import {
  baseServerResponse,
  createTRPCRouter,
  errorResponse,
  protectedProcedure,
} from "@/server/api/trpc";
import { recordOnboardingTask } from "@/server/utils/onboardingTasks";
import { idSchema } from "@/validators/misc";
import { userDeltaResponseSchema } from "@/validators/userCache";

const pusher = getServerPusher();

export const senseiRouter = createTRPCRouter({
  getStudents: protectedProcedure
    .meta({ mcp: { description: "Get students of a sensei" } })
    .input(z.object({ userId: z.string() }))
    .query(async ({ ctx, input }) => {
      return await fetchStudents(ctx.drizzle, input.userId);
    }),
  getRequests: protectedProcedure
    .meta({ mcp: { description: "Get pending sensei requests" } })
    .query(async ({ ctx }) => {
      return fetchRequests(ctx.drizzle, ["SENSEI"], 3600 * 24, ctx.userId);
    }),
  createRequest: protectedProcedure
    .meta({
      mcp: { description: "Request to become sensei or student" },
    })
    .input(z.object({ targetId: z.string() }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const [user, target, recent] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchUser(ctx.drizzle, input.targetId),
        fetchRequests(ctx.drizzle, ["SENSEI"], 10, ctx.userId),
      ]);
      // Guard
      if (recent.length > 0) {
        return errorResponse("Max 1 sensei request per 10 seconds");
      }
      const pairingError =
        user.rank === "GENIN"
          ? senseiPairingError({ sensei: target, student: user })
          : senseiPairingError({ sensei: user, student: target });
      if (pairingError) return errorResponse(pairingError);
      // Mutate
      await insertRequest(ctx.drizzle, user.userId, target.userId, "SENSEI");
      notifySenseiUpdate(input.targetId);
      // Asking for a sensei is the story step; whether a Jonin accepts is up to them.
      if (user.rank === "GENIN") {
        after(() =>
          recordOnboardingTask({
            client: ctx.drizzle,
            userId: user.userId,
            task: "get_sensei",
            questData: user.questData,
          }),
        );
      }
      return { success: true, message: "Request created" };
    }),
  rejectRequest: protectedProcedure
    .meta({ mcp: { description: "Reject a sensei request" } })
    .input(idSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const request = await fetchRequest(ctx.drizzle, input.id, "SENSEI");
      if (request.receiverId !== ctx.userId) {
        return errorResponse("You can only reject requests for yourself");
      }
      if (request.status !== "PENDING") {
        return errorResponse("You can only reject pending requests");
      }
      notifySenseiUpdate(request.senderId);
      return await updateRequestState(ctx.drizzle, input.id, "REJECTED", "SENSEI");
    }),
  cancelRequest: protectedProcedure
    .meta({ mcp: { description: "Cancel your sensei request" } })
    .input(idSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const request = await fetchRequest(ctx.drizzle, input.id, "SENSEI");
      if (request.senderId !== ctx.userId) {
        return errorResponse("You can only cancel requests created by you");
      }
      if (request.status !== "PENDING") {
        return errorResponse("You can only cancel pending requests");
      }
      return await updateRequestState(ctx.drizzle, input.id, "CANCELLED", "SENSEI");
    }),
  acceptRequest: protectedProcedure
    .meta({ mcp: { description: "Accept a sensei request" } })
    .input(idSchema)
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const [request, user] = await Promise.all([
        fetchRequest(ctx.drizzle, input.id, "SENSEI"),
        fetchUser(ctx.drizzle, ctx.userId),
      ]);
      // Derived
      const studentId = user.rank === "GENIN" ? user.userId : request.senderId;
      const senseiId = user.rank === "GENIN" ? request.senderId : user.userId;
      // Guards
      if (request.receiverId !== ctx.userId) {
        return errorResponse("Not your challenge to accept");
      }
      if (request.status !== "PENDING") {
        return errorResponse("Challenge not pending");
      }
      if (user.rank === "GENIN" && user.senseiId) {
        return errorResponse("You already have a sensei");
      }
      // Fetch the requester and the sensei's students
      const [sender, students] = await Promise.all([
        fetchUser(ctx.drizzle, request.senderId),
        fetchStudents(ctx.drizzle, senseiId),
      ]);
      const activeStudents = students.filter((s) => s.rank === "GENIN");
      // Ranks and villages may have changed since the request was sent
      const pairingError =
        user.rank === "GENIN"
          ? senseiPairingError({ sensei: sender, student: user })
          : senseiPairingError({ sensei: user, student: sender });
      if (pairingError) return errorResponse(pairingError);
      if (activeStudents.length >= SENSEI_MAX_ACTIVE_STUDENTS) {
        return errorResponse(
          `Can only have ${SENSEI_MAX_ACTIVE_STUDENTS} active students`,
        );
      }
      // Mutate. No row means the student found a sensei or left Genin meanwhile
      const result = await updateUserDataForAcceptRequest(
        ctx.drizzle,
        senseiId,
        studentId,
      );
      if (result.rowsAffected !== 0) {
        await updateRequestState(ctx.drizzle, input.id, "ACCEPTED", "SENSEI");
        notifySenseiUpdate(request.senderId);
        return {
          success: true,
          message: "Request accepted",
          ...getAcceptRequestUserUpdate({ userRank: user.rank, senseiId }),
        };
      }
      return errorResponse("Student already has a sensei or is no longer Genin");
    }),
  removeStudent: protectedProcedure
    .meta({
      mcp: { description: "Remove a student from your training" },
    })
    .input(z.object({ studentId: z.string() }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Query
      const [student, sensei] = await Promise.all([
        fetchUser(ctx.drizzle, input.studentId),
        fetchUser(ctx.drizzle, ctx.userId),
      ]);
      // Guard
      if (student.senseiId !== sensei.userId) {
        return errorResponse("Student is not yours");
      }
      if (student.rank !== "GENIN") {
        return errorResponse("Can only remove Genin students");
      }
      // Update
      await updateUserDataForRemoveStudent(ctx.drizzle, student);
      return { success: true, message: "Student removed" };
    }),
  leaveSensei: protectedProcedure
    .meta({ mcp: { description: "Leave your current sensei" } })
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx }) => {
      // Query
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      // Guard
      if (!user.senseiId) {
        return errorResponse("You do not have a sensei");
      }
      // Update
      await updateUserDataForRemoveStudent(ctx.drizzle, user);
      return { success: true, message: "Left sensei", ...getLeaveSenseiUserUpdate() };
    }),
});

/**
 * Explain why two players cannot form a sensei bond: both must share a village, the
 * sensei must hold {@link SENSEI_REQUIRED_RANK} or higher and the student must be Genin.
 */
const senseiPairingError = ({
  sensei,
  student,
}: {
  sensei: Pick<UserData, "rank" | "villageId">;
  student: Pick<UserData, "rank" | "villageId">;
}) => {
  if (sensei.villageId !== student.villageId) return "Sensei must be from same village";
  if (!hasRequiredRank(sensei.rank, SENSEI_REQUIRED_RANK)) {
    return "Genin can only learn from Jonin and higher";
  }
  if (student.rank !== "GENIN") return "Can only teach Genin";
  return undefined;
};

/** Point the other party of a sensei request to the training grounds. */
const notifySenseiUpdate = (userId: string) => {
  void pusher.trigger(userId, "event", {
    type: "userMessage",
    message: "Updates in sensei system",
    route: "/traininggrounds",
    routeText: "To Training Grounds",
  });
};
