import { expect, it } from "bun:test";
import type { RowDataPacket } from "mysql2/promise";
import { readMigration, withMigrationSandbox } from "../setup/migrations";
import { describeWithDatabase } from "../setup/testDatabase";

const migration = await readMigration("0205_square_carmella_unuscione.sql");
const baseline = [
  "ActivityStreakReward",
  "AiProfile",
  "Battle",
  "Bloodline",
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
});
