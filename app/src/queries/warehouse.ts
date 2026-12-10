/**
 * Database access for village Warehouses; authorization and transaction scopes stay in callers.
 */
import {
  and,
  desc,
  eq,
  inArray,
  isNull,
  lt,
  lte,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { nanoid } from "nanoid";
import type { WarehouseLogType } from "@/drizzle/constants";
import {
  item,
  staffAudit,
  userData,
  userItem,
  village,
  villageStructure,
  villageWarehouse,
  war,
  warehouseDepositLedger,
  warehouseLog,
  warehouseMember,
  warehouseStock,
} from "@/drizzle/schema";
import type { CargoLine } from "@/libs/caravan";
import { liveStaffAuditParticipantJoins } from "@/queries/staffAudit";
import { serverError } from "@/server/api/trpc";
import type { DrizzleClient } from "@/server/db";
import { missingUserMessage } from "@/server/utils/sentry";

/**
 * The trade screens' viewer: the profile fields their rules read, with the village row in
 * the same statement. Throws NOT_FOUND for a missing user, as `fetchUser` does.
 */
export const findTradeViewer = async <
  VillageRelation extends
    | true
    | {
        columns?: Partial<Record<keyof typeof village.$inferSelect, true>>;
        with?: { structures: true | { orderBy: SQL } };
      },
>(
  client: Pick<DrizzleClient, "query">,
  userId: string,
  villageRelation: VillageRelation,
) => {
  const viewer = await client.query.userData.findFirst({
    columns: {
      userId: true,
      villageId: true,
      clanId: true,
      joinedVillageAt: true,
      anbuId: true,
      isOutlaw: true,
      isBanned: true,
      isElder: true,
      isAi: true,
    },
    where: eq(userData.userId, userId),
    with: { village: villageRelation },
  });
  if (!viewer) throw serverError("NOT_FOUND", missingUserMessage(userId));
  return viewer;
};

/** The village a Warehouse screen reads: the whole row, with structures as `fetchVillage` orders them. */
export const warehouseVillageRelation = {
  with: { structures: { orderBy: desc(villageStructure.name) } },
};

/** A village or settlement that can own Warehouse items, with its type. */
export const findWarehouseVillage = (
  client: Pick<DrizzleClient, "query">,
  villageId: string,
) =>
  client.query.village.findFirst({
    columns: { id: true, type: true, name: true },
    where: and(
      eq(village.id, villageId),
      inArray(village.type, ["VILLAGE", "OUTLAW", "HIDEOUT", "STRONGHOLD"]),
    ),
  });

/** Production settings of a village's Warehouse. */
export const findVillageWarehouse = (
  client: Pick<DrizzleClient, "query">,
  villageId: string,
) =>
  client.query.villageWarehouse.findFirst({
    where: eq(villageWarehouse.villageId, villageId),
  });

/** Start the production clock of a Warehouse that has none yet. */
export const insertVillageWarehouse = (
  client: Pick<DrizzleClient, "insert">,
  villageId: string,
  now: Date,
) =>
  client
    .insert(villageWarehouse)
    .values({
      villageId,
      productionItemIds: [],
      productionSettledAt: now,
      updatedAt: now,
    })
    .onDuplicateKeyUpdate({ set: { villageId: sql`${villageWarehouse.villageId}` } });

/** Stock rows of a Warehouse with the item details the page shows. */
export const listWarehouseStock = (
  client: Pick<DrizzleClient, "select">,
  villageId: string,
) =>
  client
    .select({
      itemId: warehouseStock.itemId,
      quantity: warehouseStock.quantity,
      reserved: warehouseStock.reserved,
      name: item.name,
      image: item.image,
    })
    .from(warehouseStock)
    .innerJoin(item, eq(item.id, warehouseStock.itemId))
    .where(eq(warehouseStock.villageId, villageId))
    .orderBy(item.name);

/** Items marked for Warehouses that a village owns, for the Kage's production choice. */
export const listProducibleItems = (
  client: Pick<DrizzleClient, "select">,
  productionVillageId: string,
) =>
  client
    .select(warehouseItemColumns)
    .from(item)
    .where(
      and(
        eq(item.warehouseItem, true),
        eq(item.villageId, productionVillageId),
        eq(item.hidden, false),
      ),
    )
    .orderBy(item.name);

/** Warehouse eligibility of specific items. */
export const listWarehouseItems = (
  client: Pick<DrizzleClient, "select">,
  itemIds: string[],
) =>
  itemIds.length === 0
    ? Promise.resolve([])
    : client
        .select({ ...warehouseItemColumns, isEventItem: item.isEventItem })
        .from(item)
        .where(inArray(item.id, itemIds));

/** Item fields behind Warehouse eligibility and display. */
const warehouseItemColumns = {
  id: item.id,
  name: item.name,
  image: item.image,
  itemType: item.itemType,
  canStack: item.canStack,
  warehouseItem: item.warehouseItem,
  villageId: item.villageId,
  hidden: item.hidden,
};

/**
 * Create empty stock rows so the guarded statements of production, deposits and caravans
 * delivering or bringing cargo home can add to them in place.
 */
export const ensureWarehouseStock = (
  client: Pick<DrizzleClient, "insert">,
  villageId: string,
  itemIds: string[],
) =>
  itemIds.length === 0
    ? Promise.resolve()
    : client
        .insert(warehouseStock)
        .values(itemIds.map((itemId) => ({ villageId, itemId })))
        .onDuplicateKeyUpdate({ set: { itemId: sql`${warehouseStock.itemId}` } });

/**
 * Credit due production and advance the clock in one guarded statement, so concurrent
 * readers settle each cycle once. The settings revision must match the selection read.
 */
export const settleWarehouseProduction = (
  client: Pick<DrizzleClient, "execute">,
  input: {
    villageId: string;
    itemIds: string[];
    quantity: number;
    settledAt: Date;
    nextSettledAt: Date;
    updatedAt: Date;
  },
) =>
  client.execute(sql`
    UPDATE ${villageWarehouse}
    ${
      input.itemIds.length > 0 && input.quantity > 0
        ? sql`INNER JOIN ${warehouseStock} ON ${warehouseStock.villageId} = ${villageWarehouse.villageId} AND ${inArray(warehouseStock.itemId, input.itemIds)}`
        : sql``
    }
    SET ${villageWarehouse.productionSettledAt} = ${input.nextSettledAt}
    ${
      input.itemIds.length > 0 && input.quantity > 0
        ? sql`, ${warehouseStock.quantity} = ${warehouseStock.quantity} + ${input.quantity}`
        : sql``
    }
    WHERE ${villageWarehouse.villageId} = ${input.villageId}
      AND ${villageWarehouse.productionSettledAt} = ${input.settledAt}
      AND ${villageWarehouse.updatedAt} = ${input.updatedAt}
  `);

/** Replace the production selection if it is unchanged since it was read. */
export const updateWarehouseProduction = (
  client: Pick<DrizzleClient, "update">,
  villageId: string,
  itemIds: string[],
  expectedUpdatedAt: Date,
  now: Date,
) =>
  client
    .update(villageWarehouse)
    .set({ productionItemIds: itemIds, updatedAt: now })
    .where(
      and(
        eq(villageWarehouse.villageId, villageId),
        eq(villageWarehouse.updatedAt, expectedUpdatedAt),
      ),
    );

/** A player's deposit ledgers. */
export const listDepositLedgers = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
) =>
  client
    .select()
    .from(warehouseDepositLedger)
    .where(eq(warehouseDepositLedger.userId, userId));

/** Create a player's ledger for an item so a deposit can claim it with a guarded update. */
export const ensureDepositLedger = (
  client: Pick<DrizzleClient, "insert">,
  userId: string,
  itemId: string,
) =>
  client
    .insert(warehouseDepositLedger)
    .values({ userId, itemId })
    .onDuplicateKeyUpdate({ set: { userId: sql`${warehouseDepositLedger.userId}` } });

/**
 * Deposit from a stack in one statement: claim the deposit cooldown and bonus state read for
 * it, shrink the stack to `nextQuantity` under `stackWhere`, and credit the stock row
 * `ensureWarehouseStock` created. Each assignment is a value or its own column, and nothing
 * changes unless all three rows match, so the deposit lands once. A stack emptied to 0 is
 * left for `deleteEmptyUserItem`.
 */
export const depositFromStack = (
  client: Pick<DrizzleClient, "execute">,
  input: DepositLedgerClaim & {
    villageId: string;
    credited: number;
    userItemId: string;
    nextQuantity: number;
    stackWhere: SQL | undefined;
    auditId?: string;
  },
) =>
  client.execute(sql`
    UPDATE ${warehouseDepositLedger}
    INNER JOIN ${userItem} ON ${userItem.id} = ${input.userItemId}
    INNER JOIN ${warehouseStock}
      ON ${warehouseStock.villageId} = ${input.villageId} AND ${warehouseStock.itemId} = ${input.itemId}
    ${input.auditId ? sql`INNER JOIN ${staffAudit} ON ${staffAudit.id} = ${input.auditId} AND ${staffAudit.actorId} = ${input.userId} AND ${staffAudit.appliedAt} IS NULL ${liveStaffAuditParticipantJoins()}` : sql``}
    SET ${input.auditId ? sql`${staffAudit.appliedAt} = CURRENT_TIMESTAMP(3),` : sql``}
        ${warehouseDepositLedger.lastDepositAt} = ${sql.param(input.now, warehouseDepositLedger.lastDepositAt)},
        ${warehouseDepositLedger.withdrawnUnits} = ${input.next.withdrawnUnits},
        ${warehouseDepositLedger.bonusCarry} = ${input.next.bonusCarry},
        ${userItem.quantity} = ${input.nextQuantity},
        ${warehouseStock.quantity} = ${warehouseStock.quantity} + ${input.credited}
    WHERE ${depositLedgerClaimWhere(input)} AND ${input.stackWhere ?? sql`FALSE`}
  `);

/** Record withdrawn units, which earn no deposit bonus when they come back. */
export const addWithdrawnUnits = (
  client: Pick<DrizzleClient, "insert">,
  userId: string,
  itemId: string,
  quantity: number,
) =>
  client
    .insert(warehouseDepositLedger)
    .values({ userId, itemId, withdrawnUnits: quantity })
    .onDuplicateKeyUpdate({
      set: {
        withdrawnUnits: sql`${warehouseDepositLedger.withdrawnUnits} + ${quantity}`,
      },
    });

/** A player's Warehouse membership row. */
export const findWarehouseMember = (
  client: Pick<DrizzleClient, "query">,
  userId: string,
) =>
  client.query.warehouseMember.findFirst({ where: eq(warehouseMember.userId, userId) });

/**
 * Create a player's membership row or start their allowance on a new UTC day, before a
 * withdrawal counts against it. A request still dated an earlier day never rewinds it, and
 * its claim then fails on the day guard. The used count resets first, while the day it
 * compares still holds the stored value.
 */
export const startWarehouseAllowanceDay = (
  client: Pick<DrizzleClient, "execute">,
  userId: string,
  day: string,
) => {
  const isNewDay = sql`(${warehouseMember.allowanceDay} IS NULL OR ${warehouseMember.allowanceDay} < ${day})`;
  return client.execute(sql`
    INSERT INTO ${warehouseMember} (userId, allowanceDay, allowanceUsed)
    VALUES (${userId}, ${day}, 0)
    ON DUPLICATE KEY UPDATE
      ${warehouseMember.allowanceUsed} = IF(${isNewDay}, 0, ${warehouseMember.allowanceUsed}),
      ${warehouseMember.allowanceDay} = IF(${isNewDay}, ${day}, ${warehouseMember.allowanceDay})
  `);
};

/**
 * Take unreserved stock and count it against the player's allowance for the UTC day in one
 * statement, so concurrent withdrawals cannot exceed either. The day is started first. An
 * allowance raised by a Kage approval, given as `approvedAt`, needs that approval to still
 * stand in this village.
 */
export const claimWithdrawal = (
  client: Pick<DrizzleClient, "execute">,
  input: {
    villageId: string;
    itemId: string;
    userId: string;
    quantity: number;
    day: string;
    allowance: number;
    approvedAt: Date | null;
    requireUntracked?: boolean;
  },
) =>
  client.execute(sql`
    UPDATE ${warehouseStock}
    INNER JOIN ${warehouseMember} ON ${warehouseMember.userId} = ${input.userId}
    INNER JOIN ${userData} ON ${userData.userId} = ${input.userId}
    SET ${warehouseStock.quantity} = ${warehouseStock.quantity} - ${input.quantity},
        ${warehouseMember.allowanceUsed} = ${warehouseMember.allowanceUsed} + ${input.quantity}
    WHERE ${input.requireUntracked ? sql`(${userData.role} = 'USER' AND ${userData.staffAccount} = FALSE AND ${userData.staffAuditTracked} = FALSE) AND` : sql``} ${warehouseStock.villageId} = ${input.villageId}
      AND ${warehouseStock.itemId} = ${input.itemId}
      AND ${warehouseStock.quantity} >= ${warehouseStock.reserved} + ${input.quantity}
      AND ${warehouseMember.allowanceDay} = ${input.day}
      AND ${warehouseMember.allowanceUsed} + ${input.quantity} <= ${input.allowance}
      ${
        input.approvedAt
          ? sql`AND ${warehouseMember.approvedVillageId} = ${input.villageId}
      AND ${warehouseMember.approvedAt} = ${sql.param(input.approvedAt, warehouseMember.approvedAt)}`
          : sql``
      }
  `);

/** Approved players of a village who are still its members. */
export const listWarehouseApprovals = (
  client: Pick<DrizzleClient, "select">,
  villageId: string,
) =>
  client
    .select({
      userId: warehouseMember.userId,
      approvedVillageId: warehouseMember.approvedVillageId,
      approvedAt: warehouseMember.approvedAt,
      approvedWarId: warehouseMember.approvedWarId,
      username: userData.username,
      villageId: userData.villageId,
      joinedVillageAt: userData.joinedVillageAt,
    })
    .from(warehouseMember)
    .innerJoin(userData, eq(userData.userId, warehouseMember.userId))
    .where(
      and(
        eq(warehouseMember.approvedVillageId, villageId),
        eq(userData.villageId, villageId),
      ),
    );

/** History rows for cargo lines moving through a village's Warehouse, each with its id. */
export const cargoLogs = (
  villageId: string,
  type: WarehouseLogType,
  lines: CargoLine[],
  userId?: string,
) =>
  lines.map((line) => ({
    id: nanoid(),
    villageId,
    userId,
    itemId: line.itemId,
    type,
    quantity: line.quantity,
  }));

/** Append Warehouse history rows; callers that report a row back give its id. */
export const insertWarehouseLogs = (
  client: Pick<DrizzleClient, "insert">,
  entries: {
    id?: string;
    villageId: string;
    userId?: string | null;
    itemId?: string | null;
    type: WarehouseLogType;
    quantity: number;
  }[],
  now: Date,
) =>
  entries.length === 0
    ? Promise.resolve()
    : client.insert(warehouseLog).values(
        entries.map((entry) => ({
          id: entry.id ?? nanoid(),
          villageId: entry.villageId,
          userId: entry.userId ?? null,
          itemId: entry.itemId ?? null,
          type: entry.type,
          quantity: entry.quantity,
          createdAt: now,
        })),
      );

/** Keep a deleted character's Warehouse history without linking it to a recreated one. */
export const unlinkWarehouseLogUser = (
  client: Pick<DrizzleClient, "update">,
  userId: string,
) =>
  client
    .update(warehouseLog)
    .set({ userId: null })
    .where(eq(warehouseLog.userId, userId));

/** One page of a Warehouse's history, newest first. */
export const listWarehouseLogs = (
  client: Pick<DrizzleClient, "select">,
  villageId: string,
  limit: number,
  cursor?: { createdAt: Date; id: string },
) =>
  client
    .select({
      id: warehouseLog.id,
      type: warehouseLog.type,
      quantity: warehouseLog.quantity,
      createdAt: warehouseLog.createdAt,
      itemName: item.name,
      username: userData.username,
    })
    .from(warehouseLog)
    .leftJoin(item, eq(item.id, warehouseLog.itemId))
    .leftJoin(userData, eq(userData.userId, warehouseLog.userId))
    .where(
      and(
        eq(warehouseLog.villageId, villageId),
        cursor
          ? or(
              lt(warehouseLog.createdAt, cursor.createdAt),
              and(
                eq(warehouseLog.createdAt, cursor.createdAt),
                lt(warehouseLog.id, cursor.id),
              ),
            )
          : undefined,
      ),
    )
    .orderBy(desc(warehouseLog.createdAt), desc(warehouseLog.id))
    .limit(limit + 1);

/**
 * Destroy a share of a raided Warehouse's unreserved stock together with the war receipt
 * step, so a retried settlement cannot destroy it twice.
 */
export const destroyRaidedWarehouseStock = (
  client: Pick<DrizzleClient, "execute">,
  villageId: string,
  percent: number,
  stepGuard: SQL,
) =>
  client.execute(sql`
    UPDATE ${war}
    LEFT JOIN ${warehouseStock} ON ${warehouseStock.villageId} = ${villageId}
    SET ${war.settlement} = JSON_SET(${war.settlement}, '$.warehouseDelivered', true),
        ${warehouseStock.quantity} = ${warehouseStock.quantity} - FLOOR((${warehouseStock.quantity} - ${warehouseStock.reserved}) * ${percent} / 100)
    WHERE ${stepGuard}
  `);

/** Wars still being fought, for wartime approvals and trade between warring villages. */
export const listOpenWars = (client: Pick<DrizzleClient, "select">) =>
  client
    .select({
      id: war.id,
      attackerVillageId: war.attackerVillageId,
      defenderVillageId: war.defenderVillageId,
    })
    .from(war)
    .where(and(eq(war.status, "ACTIVE"), isNull(war.endedAt)));

/** A deposit's claim on the ledger state it was priced from. */
const depositLedgerClaimWhere = (input: DepositLedgerClaim) =>
  and(
    eq(warehouseDepositLedger.userId, input.userId),
    eq(warehouseDepositLedger.itemId, input.itemId),
    or(
      isNull(warehouseDepositLedger.lastDepositAt),
      lte(warehouseDepositLedger.lastDepositAt, input.cooldownStart),
    ),
    eq(warehouseDepositLedger.withdrawnUnits, input.expected.withdrawnUnits),
    eq(warehouseDepositLedger.bonusCarry, input.expected.bonusCarry),
  );

/** The ledger state a deposit read and the state it leaves. */
type DepositLedgerClaim = {
  userId: string;
  itemId: string;
  cooldownStart: Date;
  now: Date;
  expected: { withdrawnUnits: number; bonusCarry: number };
  next: { withdrawnUnits: number; bonusCarry: number };
};

/** Ensure an approval row exists before the guarded entitlement-and-receipt UPDATE. */
export const ensureWarehouseMember = (
  client: Pick<DrizzleClient, "insert">,
  userId: string,
) =>
  client
    .insert(warehouseMember)
    .values({ userId })
    .onDuplicateKeyUpdate({ set: { userId: sql`${warehouseMember.userId}` } });

/** Current Kage authority, recipient membership, access and receipt commit in one statement. */
export const setWarehouseApprovalWithAudit = (
  client: Pick<DrizzleClient, "execute">,
  id: string,
  input: {
    userId: string;
    villageId: string;
    actorId: string;
    approve: boolean;
    warId: string | null;
    now: Date;
  },
) =>
  client.execute(sql`UPDATE ${warehouseMember}
  INNER JOIN ${village} ON ${village.id} = ${input.villageId} AND ${village.kageId} = ${input.actorId}
  INNER JOIN ${staffAudit} ON ${staffAudit.id} = ${id} AND ${staffAudit.actorId} = ${input.actorId} AND ${staffAudit.targetId} = ${warehouseMember.userId} AND ${staffAudit.appliedAt} IS NULL
  ${liveStaffAuditParticipantJoins()}
  SET ${warehouseMember.approvedVillageId} = ${input.approve ? input.villageId : null},
      ${warehouseMember.approvedAt} = ${input.approve ? sql.param(input.now, warehouseMember.approvedAt) : null},
      ${warehouseMember.approvedWarId} = ${input.approve ? input.warId : null},
      ${staffAudit.appliedAt} = CURRENT_TIMESTAMP(3)
  WHERE ${warehouseMember.userId} = ${input.userId} AND auditTarget.villageId = ${input.villageId} AND auditActor.isBanned = FALSE AND auditTarget.isAi = FALSE
  ${input.approve ? (input.warId ? sql`AND EXISTS (SELECT 1 FROM ${war} WHERE ${war.id} = ${input.warId} AND ${war.status} = 'ACTIVE' AND ${war.endedAt} IS NULL)` : sql``) : sql`AND ${warehouseMember.approvedVillageId} = ${input.villageId} AND ${warehouseMember.approvedAt} IS NOT NULL`}`);
