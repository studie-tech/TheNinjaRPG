import { expect, it } from "bun:test";
import { drizzle } from "drizzle-orm/mysql-proxy";
import {
  updateUserDataForMoveInSector,
  updateUserDataForStartGlobalMove,
} from "@/queries/travel";
import type { DrizzleClient } from "@/server/db";
import { QuestTracker } from "@/validators/objectives";

it.each(["walk", "travel"])(
  "guards the departure timer and keeps reordered training progress on auto-wake during %s",
  (action) => {
    const client = drizzle(async () => ({ rows: [] })) as unknown as DrizzleClient;
    const attempt = { historyId: "attempt", startedAt: 1, mapId: "coast", revision: 1 };
    const field = QuestTracker.parse({
      id: "copper",
      fieldWork: {
        ...attempt,
        timer: { id: "timer", start: 1, deadline: 12001, bonus: 0 },
      },
    });
    const training = (value: number) =>
      QuestTracker.parse({
        id: "mastery",
        goals: [{ id: "minutes", value }],
      });
    const initial = {
      updatedAt: new Date(),
      sector: 1,
      questData: [field, training(0)],
    };
    const progress = training(10);
    const readiness = { set: { questData: [progress, field] }, where: undefined };
    const destination = { x: 7, y: 8 };
    const query = (
      action === "walk"
        ? updateUserDataForMoveInSector(
            client,
            1,
            initial,
            destination,
            "",
            "user",
            1,
            { curLongitude: 5, curLatitude: 6 },
            null,
            readiness,
          )
        : updateUserDataForStartGlobalMove(
            client,
            { sector: 2 },
            destination,
            new Date(),
            { userId: "user" },
            1,
            initial,
            readiness,
          )
    ).toSQL();
    expect(query.params).toContain("$[0].fieldWork.timer.id");
    expect(query.params).toContain("timer");
    expect(query.params).toContain(
      JSON.stringify([progress, { ...field, fieldWork: attempt }]),
    );
    expect(field.fieldWork?.timer?.id).toBe("timer");
  },
);
