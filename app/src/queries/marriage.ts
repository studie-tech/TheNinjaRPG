/**
 * Database access for marriage; authorization and transaction scopes stay in callers.
 */
import type { SQL } from "drizzle-orm";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import type { UserAssociation } from "@/drizzle/constants";
import { userAssociation, userData, userRequest } from "@/drizzle/schema";
import type { DrizzleClient } from "@/server/db";

/**
 * Load a user's associations of the given types with both participant records present,
 * ordered by creation.
 */
export const fetchAssociations = async (
  client: DrizzleClient,
  userId: string,
  types: UserAssociation[],
) => {
  const results = await client.query.userAssociation.findMany({
    where: and(
      or(eq(userAssociation.userOne, userId), eq(userAssociation.userTwo, userId)),
      inArray(userAssociation.associationType, types),
    ),
    with: {
      userOne: { columns: { username: true, userId: true, avatar: true } },
      userTwo: { columns: { username: true, userId: true, avatar: true } },
    },
    orderBy: (table, { asc }) => [asc(table.createdAt)],
  });
  return results.filter((x) => x.userOne && x.userTwo);
};

/**
 * Marry two users when both still have a free marriage slot and they are not married to
 * each other yet. The insert reads both users' marriages, so a concurrent marriage of
 * either user is counted: InnoDB makes it wait for this statement or picks one of the two
 * as a deadlock victim, which the client re-issues against the committed result. Only
 * marriages whose partners both still exist count, as on the marriage page.
 * @returns The statement result; no affected row means a slot or the pair was taken.
 */
export const insertMarriageWithinSlots = (
  client: Pick<DrizzleClient, "execute">,
  senderId: string,
  receiverId: string,
) =>
  client.execute(sql`
    INSERT INTO ${userAssociation} (id, userOne, userTwo, associationType)
    SELECT ${nanoid()}, sender.userId, receiver.userId, 'MARRIAGE'
    FROM ${userData} AS sender
    INNER JOIN ${userData} AS receiver ON receiver.userId = ${receiverId}
    WHERE sender.userId = ${senderId}
      AND sender.marriageSlots > (${marriageCount(sql.raw("sender.userId"))})
      AND receiver.marriageSlots > (${marriageCount(sql.raw("receiver.userId"))})
      AND NOT EXISTS (
        SELECT 1 FROM ${userAssociation} AS pair
        WHERE pair.associationType = 'MARRIAGE'
          AND ((pair.userOne = sender.userId AND pair.userTwo = receiver.userId)
            OR (pair.userOne = receiver.userId AND pair.userTwo = sender.userId))
      )
  `);

/**
 * Propose marriage unless, since `since`, the pair has a pending proposal in either
 * direction, the receiver rejected this sender, or the sender has already sent the
 * receiver `maxSent` proposals, so cancelling and proposing again cannot pile up rows on
 * the receiver's list. The insert reads the pair's proposals, so concurrent proposals of
 * one pair add a single row.
 * @returns The statement result; no affected row means the proposal was refused.
 */
export const insertMarriageProposal = (
  client: Pick<DrizzleClient, "execute">,
  senderId: string,
  receiverId: string,
  since: Date,
  maxSent: number,
) =>
  client.execute(sql`
    INSERT INTO ${userRequest} (id, senderId, receiverId, status, type)
    SELECT ${nanoid()}, ${senderId}, ${receiverId}, 'PENDING', 'MARRIAGE'
    FROM DUAL
    WHERE NOT EXISTS (
      SELECT 1 FROM ${userRequest} AS earlier
      WHERE earlier.type = 'MARRIAGE'
        AND earlier.createdAt > ${since}
        AND (
          (earlier.status = 'PENDING'
            AND ((earlier.senderId = ${senderId} AND earlier.receiverId = ${receiverId})
              OR (earlier.senderId = ${receiverId} AND earlier.receiverId = ${senderId})))
          OR (earlier.status = 'REJECTED'
            AND earlier.senderId = ${senderId} AND earlier.receiverId = ${receiverId})
        )
    )
    AND (
      SELECT COUNT(*) FROM ${userRequest} AS sent
      WHERE sent.type = 'MARRIAGE'
        AND sent.createdAt > ${since}
        AND sent.senderId = ${senderId}
        AND sent.receiverId = ${receiverId}
    ) < ${maxSent}
  `);

/**
 * Updates an existing association in the database
 * @param client - The database client
 * @param associationId - The ID of the association to update
 * @param currentAssociationType - The current type of association
 * @param associationType - The new type of association
 */
export const updateAssociation = async (
  client: DrizzleClient,
  associationId: string,
  currentAssociationType: UserAssociation,
  associationType: UserAssociation,
) => {
  await client
    .update(userAssociation)
    .set({ associationType: associationType })
    .where(
      and(
        eq(userAssociation.id, associationId),
        eq(userAssociation.associationType, currentAssociationType),
      ),
    );
};

/**
 * Deletes an association from the database
 * @param client - The database client
 * @param associationId - The ID of the association to delete
 */
export const deleteAssociation = async (
  client: DrizzleClient,
  associationId: string,
) => {
  await client.delete(userAssociation).where(eq(userAssociation.id, associationId));
};

/** Count the marriages of the user `userId` names whose partners both still exist. */
const marriageCount = (userId: SQL) => sql`
  SELECT COUNT(*) FROM ${userAssociation} AS married
  INNER JOIN ${userData} AS partnerOne ON partnerOne.userId = married.userOne
  INNER JOIN ${userData} AS partnerTwo ON partnerTwo.userId = married.userTwo
  WHERE married.associationType = 'MARRIAGE'
    AND (married.userOne = ${userId} OR married.userTwo = ${userId})
`;
