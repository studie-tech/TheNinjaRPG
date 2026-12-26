import { beforeEach, expect, it } from "bun:test";
import {
  contentProposal,
  contentProposalChange,
  contentProposalMedia,
} from "@/drizzle/schema";
import { fetchProposal, listContentProposalForGetQueue } from "@/queries/contentReview";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../setup/testDatabase";

const ID = "large-change-proposal";
// Bigger than MySQL's default 256 KB sort buffer, like the quest change that broke the desk.
const big = { description: "x".repeat(300_000) };

describeWithDatabase("content proposals with large changes", () => {
  beforeEach(async () => {
    await resetTables(contentProposal, contentProposalChange, contentProposalMedia);
    const db = await getTestDatabase();
    await db.insert(contentProposal).values({
      id: ID,
      title: "Large change",
      rationale: "Regression for Out of sort memory",
      category: "BALANCE",
      status: "APPLIED",
      source: "STAFF",
    });
    await db.insert(contentProposalChange).values([
      {
        id: "change-b",
        proposalId: ID,
        entityType: "QUEST",
        entityId: "quest-b",
        before: big,
        after: big,
        applied: big,
        sortOrder: 1,
      },
      {
        id: "change-a",
        proposalId: ID,
        entityType: "QUEST",
        entityId: "quest-a",
        before: {},
        after: {},
        sortOrder: 0,
      },
    ]);
    await db.insert(contentProposalMedia).values(
      [3, 1, 2].map((sortOrder) => ({
        id: `media-${sortOrder}`,
        proposalId: ID,
        changeId: "change-a",
        path: "image",
        source: "GENERATED" as const,
        kind: "IMAGE" as const,
        title: `Media ${sortOrder}`,
        sortOrder,
      })),
    );
  });

  it("loads one proposal with its changes and media in submission order", async () => {
    const proposal = await fetchProposal(await getTestDatabase(), ID);
    expect(proposal?.changes.map((change) => change.id)).toEqual([
      "change-a",
      "change-b",
    ]);
    expect(proposal?.media.map((media) => media.sortOrder)).toEqual([1, 2, 3]);
  });

  it("lists the queue tab holding the proposal", async () => {
    const rows = await listContentProposalForGetQueue(
      await getTestDatabase(),
      { status: "APPLIED", limit: 25 },
      true,
      { userId: "reviewer" },
      0,
    );
    expect(rows.map((row) => row.id)).toEqual([ID]);
    expect(rows[0]?.changes.map((change) => change.id)).toEqual([
      "change-a",
      "change-b",
    ]);
  });
});
