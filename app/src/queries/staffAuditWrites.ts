import { and, eq, sql } from "drizzle-orm";
import type { UserRole } from "@/drizzle/constants";
import { RYO_CAP, StaffApprovalGroups } from "@/drizzle/constants";
import {
  bankTransfers,
  item,
  jutsu,
  staffApplication,
  staffApplicationApproval,
  staffAudit,
  storeUserIdAlias,
  userData,
  userItem,
  userJutsu,
} from "@/drizzle/schema";
import { petExperienceGainSql } from "@/libs/pets/experience";
import { nextSnapshotSql } from "@/queries/concurrency";
import {
  liveStaffAuditParticipantJoins,
  staffAuditHistoryJoin,
} from "@/queries/staffAudit";
import type { DrizzleClient } from "@/server/db";

/** Value and receipt are existing rows: one guarded joined UPDATE commits both or neither. */
export const adjustSilverWithAudit = (
  client: Pick<DrizzleClient, "execute">,
  id: string,
  userId: string,
  delta: number,
) =>
  client.execute(sql`UPDATE ${userData}
    INNER JOIN ${staffAudit} ON ${staffAudit.id} = ${id} AND ${staffAudit.targetId} = ${userData.userId} AND ${staffAudit.appliedAt} IS NULL
    ${liveStaffAuditParticipantJoins()}
    SET ${userData.seichiSilver} = ${userData.seichiSilver} + ${delta}, ${staffAudit.appliedAt} = CURRENT_TIMESTAMP(3)
    WHERE ${userData.userId} = ${userId} AND ${userData.seichiSilver} + ${delta} >= 0`);

/** A stale owned-copy snapshot cannot publish an item adjustment that did not happen. */
export const adjustItemWithAudit = (
  client: Pick<DrizzleClient, "execute">,
  id: string,
  input: { userItemId: string; userId: string; level: number },
  owned: {
    itemId: string;
    level: number;
    experience: number;
    quantity: number;
    item: { updatedAt: Date; hidden: boolean };
  },
) =>
  client.execute(sql`UPDATE ${userItem}
    INNER JOIN ${item} ON ${item.id} = ${userItem.itemId} AND ${eq(item.updatedAt, owned.item.updatedAt)} AND ${item.hidden} = ${owned.item.hidden}
    INNER JOIN ${staffAudit} ON ${staffAudit.id} = ${id} AND ${staffAudit.targetId} = ${userItem.userId} AND ${staffAudit.appliedAt} IS NULL
    ${liveStaffAuditParticipantJoins()}
    SET ${userItem.level} = ${input.level}, ${userItem.updatedAt} = ${nextSnapshotSql(userItem.updatedAt)}, ${staffAudit.appliedAt} = CURRENT_TIMESTAMP(3)
    WHERE ${and(eq(userItem.id, input.userItemId), eq(userItem.userId, input.userId), eq(userItem.itemId, owned.itemId), eq(userItem.level, owned.level), eq(userItem.experience, owned.experience), eq(userItem.quantity, owned.quantity), sql`${userItem.quantity} > 0`)}`);

/** Owned-jutsu version guards keep the public before/after snapshot truthful under concurrent training. */
export const adjustJutsuWithAudit = (
  client: Pick<DrizzleClient, "execute">,
  id: string,
  input: { userId: string; jutsuId: string; level: number; reskinId?: string | null },
  owned: {
    id: string;
    level: number;
    updatedAt: Date;
    reskinId: string | null;
    jutsu: { updatedAt: Date; hidden: boolean };
  },
) =>
  client.execute(sql`UPDATE ${userJutsu}
    INNER JOIN ${jutsu} ON ${jutsu.id} = ${userJutsu.jutsuId} AND ${eq(jutsu.updatedAt, owned.jutsu.updatedAt)} AND ${jutsu.hidden} = ${owned.jutsu.hidden}
    INNER JOIN ${staffAudit} ON ${staffAudit.id} = ${id} AND ${staffAudit.targetId} = ${userJutsu.userId} AND ${staffAudit.appliedAt} IS NULL
    ${liveStaffAuditParticipantJoins()}
    SET ${userJutsu.level} = ${input.level}, ${userJutsu.reskinId} = ${input.reskinId === undefined ? owned.reskinId : input.reskinId},
      ${userJutsu.updatedAt} = ${nextSnapshotSql(userJutsu.updatedAt)}, ${staffAudit.appliedAt} = CURRENT_TIMESTAMP(3)
    WHERE ${and(
      eq(userJutsu.id, owned.id),
      eq(userJutsu.userId, input.userId),
      eq(userJutsu.jutsuId, input.jutsuId),
      eq(userJutsu.level, owned.level),
      owned.reskinId === null
        ? sql`${userJutsu.reskinId} IS NULL`
        : eq(userJutsu.reskinId, owned.reskinId),
      eq(userJutsu.updatedAt, owned.updatedAt),
    )}`);

/** Debit, credit and receipt share the same capacity/access guards; neither side can be delivered alone. */
export const transferBankWithAudit = (
  client: Pick<DrizzleClient, "execute">,
  id: string,
  senderId: string,
  targetId: string,
  amount: number,
) =>
  client.execute(sql`UPDATE ${userData} a
    INNER JOIN ${userData} b ON b.userId = ${targetId}
    INNER JOIN ${staffAudit} s ON s.id = ${id} AND s.actorId = a.userId AND s.targetId = b.userId AND s.appliedAt IS NULL
    INNER JOIN ${bankTransfers} t ON t.receiptId = s.id AND t.senderId = a.userId AND t.receiverId = b.userId AND t.amount = ${amount} AND t.completedAt IS NULL
    SET a.bank = a.bank - ${amount}, b.bank = b.bank + ${amount}, s.appliedAt = CURRENT_TIMESTAMP(3), t.completedAt = CURRENT_TIMESTAMP(3)
    WHERE a.userId = ${senderId} AND a.userId <> b.userId AND a.bank >= ${amount} AND b.bank <= ${RYO_CAP - amount}
      AND a.isBanned = false AND a.status <> 'BATTLE'
      AND NOT EXISTS (SELECT 1 FROM ${storeUserIdAlias} WHERE ${storeUserIdAlias.oldUserId} IN (a.userId, b.userId))`);

/** Experience and its companion share are credited with the same receipt. */
export const awardExperienceWithAudit = (
  client: Pick<DrizzleClient, "execute">,
  id: string,
  userId: string,
  amount: number,
) =>
  client.execute(sql`UPDATE ${userData} INNER JOIN ${staffAudit} ON ${staffAudit.id} = ${id} AND ${staffAudit.targetId} = ${userData.userId} AND ${staffAudit.appliedAt} IS NULL
    ${liveStaffAuditParticipantJoins()}
 SET ${userData.earnedExperience} = ${userData.earnedExperience} + ${amount}, ${userData.petExperience} = ${petExperienceGainSql(amount)}, ${staffAudit.appliedAt} = CURRENT_TIMESTAMP(3)
 WHERE ${userData.userId} = ${userId}`);

/** Promote only while every required group still approves; application, entitlement and receipt commit once. */
export const approveStaffWithAudit = (
  client: Pick<DrizzleClient, "execute">,
  id: string,
  app: { id: string; applicantUserId: string; targetRole: UserRole },
) =>
  client.execute(sql`UPDATE ${staffApplication} a
 JOIN ${userData} u ON u.userId = a.applicantUserId
 JOIN ${staffAudit} ON ${staffAudit.id} = ${id} AND ${staffAudit.targetId} = u.userId AND ${staffAudit.appliedAt} IS NULL AND u.role = ${staffAudit.targetRole}
 ${liveStaffAuditParticipantJoins()}
 ${staffAuditHistoryJoin(sql`u.userId`, sql`u.staffAuditTracked = false`, sql`${staffAudit.id}`)}
 SET auditHistory.isPublic = true, u.role = ${app.targetRole}, u.staffAuditTracked = true, a.state = 'APPROVED', a.updatedAt = CURRENT_TIMESTAMP(3), ${staffAudit.appliedAt} = CURRENT_TIMESTAMP(3)
 WHERE a.id = ${app.id} AND a.applicantUserId = ${app.applicantUserId} AND a.targetRole = ${app.targetRole} AND a.state <> 'APPROVED'
 AND (SELECT COUNT(DISTINCT p.\`group\`) FROM ${staffApplicationApproval} p WHERE p.applicationId = a.id AND p.state = 'APPROVED' AND p.\`group\` IN (${sql.join(
   StaffApprovalGroups.map((group) => sql`${group}`),
   sql`, `,
 )})) = ${StaffApprovalGroups.length}
 AND NOT EXISTS (SELECT 1 FROM ${staffApplicationApproval} p WHERE p.applicationId = a.id AND p.state = 'REJECTED')`);
