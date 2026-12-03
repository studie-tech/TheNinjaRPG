import { expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import type { RowDataPacket } from "mysql2/promise";
import {
  actionLog,
  contentProposal,
  contentProposalBasis,
  contentProposalChange,
  jutsu,
  userData,
} from "@/drizzle/schema";
import * as socials from "@/libs/socials";
import { contentReviewRouter } from "@/server/api/routers/contentReview";
import { insertJutsus, insertUsers } from "../setup/factories";
import { readMigration, withMigrationSandbox } from "../setup/migrations";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../setup/testDatabase";

const migration = await readMigration("0205_square_carmella_unuscione.sql");
const baseline = [
  "ActivityStreakReward",
  "AiProfile",
  "Battle",
  "Bloodline",
  "ContentProposalChange",
  "DataBattleAction",
  "DataBattleTurnOrder",
  "Dungeon",
  "DungeonRun",
  "HuntingHabitat",
  "HuntingSession",
  "Item",
  "Jutsu",
  "PetSpecies",
  "Quest",
  "QuestHistory",
  "RaidDamageThreshold",
  "RewardPackage",
  "SageMode",
  "SkillTree",
  "Title",
  "Tournament",
  "TournamentRecord",
  "UserData",
  "UserRaidBuff",
  "UserTitle",
  "War",
];

describeWithDatabase("Elder position migration", () => {
  it("preserves offices, battle state, content and colliding analytics cohorts", async () => {
    await withMigrationSandbox({ snapshot: "0202", baseline }, async ({ query }) => {
      await query(
        "INSERT INTO UserData (userId, username, gender, `rank`) VALUES ('elder', 'Elder', 'Other', 'ELDER'), ('elite', 'Elite', 'Other', 'ELITE JONIN')",
      );
      await query("ALTER TABLE DataBattleAction MODIFY id int NOT NULL AUTO_INCREMENT");
      await query(
        "INSERT INTO DataBattleAction (type, contentId, battleType, battleWon, userRank, count) VALUES ('jutsu', 'same', 'COMBAT', 1, 'JONIN', 2), ('jutsu', 'same', 'COMBAT', 1, 'ELDER', 3)",
      );
      await query(
        "INSERT INTO RewardPackage (id, name, description, rewards) VALUES ('package', 'Package', 'Elder reward', ?)",
        [
          JSON.stringify({
            reward_rank: "ELDER",
            description: "ELDER",
            name: "ELDER",
            reward_packages: [{ name: "ELDER", rewards: { reward_rank: "ELDER" } }],
          }),
        ],
      );
      const fighters = [
        { userId: "first", rank: "JONIN" },
        { userId: "second", rank: "ELDER", level: 100, username: "ELDER" },
      ];
      await query(
        "INSERT INTO Battle (id, background, battleType, usersState, usersEffects, groundEffects, extraState) VALUES ('battle', 'default', 'COMBAT', ?, '[]', '[]', ?)",
        [
          JSON.stringify(fighters),
          JSON.stringify({
            balanceParticipants: [{ userId: "second", rank: "ELDER" }],
            jutsus: {
              elder: { requiredRank: "ELDER", description: "ELDER", name: "ELDER" },
            },
            questData: [
              {
                reward_rank: "ELDER",
                objectives: [{ description: "ELDER", text: "ELDER" }],
              },
            ],
            profileCacheSnapshots: { second: { rank: "ELDER" } },
          }),
        ],
      );
      const quest = {
        reward: { reward_rank: "ELDER", reward_items: [{ ids: ["ELDER"], number: 1 }] },
        objectives: [
          {
            description: "ELDER",
            nextObjectiveId: [{ text: "ELDER" }],
            reward_rank: "ELDER",
          },
        ],
        description: '"rank": "ELDER"',
      };
      await query(
        "INSERT INTO Quest (id, name, questType, content) VALUES ('quest', 'ELDER', 'story', ?)",
        [JSON.stringify(quest)],
      );
      await query(migration);
      const [quests] = await query<RowDataPacket[]>("SELECT name, content FROM Quest");
      expect(quests[0]).toMatchObject({
        name: "ELDER",
        content: {
          ...quest,
          reward: {
            reward_rank: "JONIN",
            reward_items: [{ ids: ["ELDER"], number: 1 }],
          },
          objectives: [
            {
              description: "ELDER",
              nextObjectiveId: [{ text: "ELDER" }],
              reward_rank: "JONIN",
            },
          ],
        },
      });
      const [users] = await query<RowDataPacket[]>(
        "SELECT userId, `rank`, isElder FROM UserData ORDER BY userId",
      );
      expect(
        users.map((row) => ({
          userId: row.userId as string,
          rank: row.rank as string,
          isElder: row.isElder as number,
        })),
      ).toEqual([
        { userId: "elder", rank: "JONIN", isElder: 1 },
        { userId: "elite", rank: "ELITE JONIN", isElder: 0 },
      ]);
      const [analytics] = await query<RowDataPacket[]>(
        "SELECT userRank, count FROM DataBattleAction",
      );
      expect(
        analytics.map((row) => ({
          userRank: row.userRank as string,
          count: row.count as number,
        })),
      ).toEqual([{ userRank: "JONIN", count: 5 }]);
      const [packages] = await query<RowDataPacket[]>(
        "SELECT rewards FROM RewardPackage",
      );
      expect(packages[0]?.rewards).toEqual({
        reward_rank: "JONIN",
        description: "ELDER",
        name: "ELDER",
        reward_packages: [{ name: "ELDER", rewards: { reward_rank: "JONIN" } }],
      });
      const [battles] = await query<RowDataPacket[]>(
        "SELECT usersState, extraState FROM Battle",
      );
      expect(battles[0]?.extraState).toEqual({
        balanceParticipants: [{ userId: "second", rank: "JONIN" }],
        jutsus: {
          elder: { requiredRank: "JONIN", description: "ELDER", name: "ELDER" },
        },
        questData: [
          {
            reward_rank: "JONIN",
            objectives: [{ description: "ELDER", text: "ELDER" }],
          },
        ],
        profileCacheSnapshots: { second: { rank: "JONIN" } },
      });
      expect(battles[0]?.usersState).toEqual([
        fighters[0],
        { ...fighters[1], rank: "JONIN", isElder: true },
      ]);
    });
  });

  it("keeps migrated Jutsu proposals reversible without changing Jonin values or prose", async () => {
    await resetTables(
      actionLog,
      contentProposal,
      contentProposalBasis,
      contentProposalChange,
      jutsu,
      userData,
    );
    const database = await getTestDatabase();
    await insertUsers([{ userId: "migration-editor", role: "CONTENT-ADMIN" }]);
    const fixtures = [
      { id: "elder-before", before: "ELDER", after: "JONIN", restored: "JONIN" },
      { id: "elder-applied", before: "CHUNIN", after: "ELDER", restored: "CHUNIN" },
      { id: "ordinary-jonin", before: "CHUNIN", after: "JONIN", restored: "CHUNIN" },
    ];
    const description = 'ELDER: "requiredRank": "ELDER"';
    const discord = vi
      .spyOn(socials, "callDiscordContent")
      .mockResolvedValue(undefined);
    try {
      await withMigrationSandbox({ snapshot: "0202", baseline }, async ({ query }) => {
        for (const fixture of fixtures) {
          await query(
            "INSERT INTO ContentProposalChange (id, proposalId, entityType, entityId, `before`, `after`, applied) VALUES (?, ?, 'JUTSU', ?, ?, ?, ?)",
            [
              fixture.id,
              fixture.id,
              fixture.id,
              JSON.stringify({ requiredRank: fixture.before, description }),
              JSON.stringify({ requiredRank: fixture.after, description: "Applied" }),
              JSON.stringify({ requiredRank: fixture.after, description: "Applied" }),
            ],
          );
        }
        const otherPayloads = [
          {
            entityType: "AI",
            value: { rank: "ELDER", username: "ELDER" },
            expected: { rank: "JONIN", username: "ELDER" },
          },
          {
            entityType: "QUEST",
            value: {
              content: {
                reward: { reward_rank: "ELDER" },
                objectives: [{ reward_rank: "ELDER", description }],
              },
            },
            expected: {
              content: {
                reward: { reward_rank: "JONIN" },
                objectives: [{ reward_rank: "JONIN", description }],
              },
            },
          },
        ];
        for (const { entityType, value } of otherPayloads) {
          await query(
            "INSERT INTO ContentProposalChange (id, proposalId, entityType, `before`, `after`, applied) VALUES (?, ?, ?, ?, ?, NULL)",
            [
              entityType,
              entityType,
              entityType,
              JSON.stringify(value),
              JSON.stringify(value),
            ],
          );
        }
        await query(migration);
        for (const { entityType, expected } of otherPayloads) {
          const [rows] = await query<RowDataPacket[]>(
            "SELECT `before`, `after`, applied FROM ContentProposalChange WHERE id = ?",
            [entityType],
          );
          expect(rows[0]).toMatchObject({
            before: expected,
            after: expected,
            applied: null,
          });
        }
        const [changes] = await query<
          (RowDataPacket & {
            id: string;
            before: Record<string, unknown>;
            after: Record<string, unknown>;
            applied: Record<string, unknown>;
          })[]
        >(
          "SELECT id, `before`, `after`, applied FROM ContentProposalChange ORDER BY id",
        );
        await insertJutsus(
          fixtures.map(({ id }) => ({
            id,
            requiredRank: "JONIN",
            description: "Applied",
            hidden: true,
          })),
        );
        const reviewer = await callerFor(contentReviewRouter, "migration-editor");
        for (const fixture of fixtures) {
          const change = changes.find(({ id }) => id === fixture.id)!;
          await database.insert(contentProposal).values({
            id: fixture.id,
            title: "Adjust Jutsu",
            rationale: "Adjust the rank and description",
            category: "BALANCE",
            source: "STAFF",
            status: "APPLIED",
          });
          await database.insert(contentProposalChange).values({
            ...change,
            proposalId: fixture.id,
            entityType: "JUTSU",
            entityId: fixture.id,
          });
          expect(await reviewer.revert({ id: fixture.id })).toMatchObject({
            success: true,
          });
          expect(change.before).toEqual({
            requiredRank: fixture.restored,
            description,
          });
          expect(change.after).toEqual({
            requiredRank: "JONIN",
            description: "Applied",
          });
          expect(change.applied).toEqual(change.after);
          expect(
            await database.query.jutsu.findFirst({ where: eq(jutsu.id, fixture.id) }),
          ).toMatchObject({ requiredRank: fixture.restored, description });
          expect(
            await database.query.contentProposal.findFirst({
              where: eq(contentProposal.id, fixture.id),
            }),
          ).toMatchObject({ status: "REVERTED" });
        }
      });
    } finally {
      discord.mockRestore();
    }
  });
});
