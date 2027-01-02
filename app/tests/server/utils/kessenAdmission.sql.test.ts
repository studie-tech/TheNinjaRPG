import { afterEach, beforeEach, expect, it, spyOn } from "bun:test";
import { eq } from "drizzle-orm";
import { kessenMatch } from "@/drizzle/schema";
import { Pusher } from "@/libs/pusher";
import { admitKessenMatch, updateKessenMatchForTurn } from "@/queries/kessen";
import { admitKessenMatchAfterOverlap as rawAdmitKessenMatchAfterOverlap } from "@/server/utils/kessenAdmission";
import type { KessenStoredMatch } from "@/validators/kessen";
import { withAfterTasks } from "../../setup/after";
import { aroundStatements } from "../../setup/statements";
import {
  describeWithDatabase,
  getTestDatabase,
  recordQueries,
  resetTables,
} from "../../setup/testDatabase";

const admitKessenMatchAfterOverlap = withAfterTasks(rawAdmitKessenMatchAfterOverlap);
const now = new Date();
const db = () => getTestDatabase();
const read = async () => (await (await db()).query.kessenMatch.findFirst())!;
const admission = {
  when: (values: Record<string, unknown>) =>
    Object.keys(values).length === 1 && "state" in values,
};

const candidate = async (kind: "NPC" | "FRIENDLY" = "NPC") => {
  await (await db()).insert(kessenMatch).values({
    id: "candidate",
    userId: "player",
    opponentId: kind === "NPC" ? null : "opponent",
    kind,
    engineVersion: 1,
    seed: "candidate",
    state: { launchPending: true, result: null, plays: 0 },
  });
  return read();
};

const turn = async () => {
  const row = await read();
  await updateKessenMatchForTurn(await db(), row, {
    state: { ...row.state, plays: row.version } as unknown as KessenStoredMatch,
    now,
  });
};

describeWithDatabase("Kessen match admission", () => {
  let push: ReturnType<typeof spyOn>;
  beforeEach(async () => {
    push = spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    await resetTables(kessenMatch);
  });
  afterEach(() => push.mockRestore());

  it("rejects admission whose statement executes after its opening deadline", async () => {
    const database = await db();
    const row = await candidate("FRIENDLY");
    const deadline = new Date(Date.now() + 100);
    await database
      .update(kessenMatch)
      .set({ turnDeadline: deadline })
      .where(eq(kessenMatch.id, row.id));
    const delayed = aroundStatements(
      database,
      kessenMatch,
      async (run) => {
        await new Promise((resolve) =>
          setTimeout(resolve, Math.max(0, deadline.getTime() - Date.now() + 20)),
        );
        return run();
      },
      admission,
    );
    expect(await admitKessenMatchAfterOverlap(delayed, await read())).toBeNull();
    expect(await read()).toMatchObject({ status: "EXPIRED", version: 2 });
    expect(push).toHaveBeenCalledWith(row.id, "event", { version: 2 });
  });

  it("retries admission when an on-time turn renews the clock before expiry commits", async () => {
    const database = await db();
    const row = await candidate("FRIENDLY");
    await database
      .update(kessenMatch)
      .set({ turnDeadline: new Date(Date.now() - 100) })
      .where(eq(kessenMatch.id, row.id));
    let renewed = false;
    const racing = aroundStatements(
      database,
      kessenMatch,
      async (run) => {
        if (!renewed) {
          renewed = true;
          await updateKessenMatchForTurn(database, await read(), {
            state: row.state as unknown as KessenStoredMatch,
            now: new Date(),
            deadline: new Date(Date.now() + 60_000),
          });
        }
        return run();
      },
      { when: (values) => values.status === "EXPIRED" },
    );
    expect(await admitKessenMatchAfterOverlap(racing, await read())).toMatchObject({
      status: "ACTIVE",
      version: 2,
    });
    expect((await read()).state.launchPending).toBeUndefined();
    expect(push).not.toHaveBeenCalled();
  });

  it.each(["NPC", "FRIENDLY"] as const)(
    "admits %s with one write and no reread",
    async (kind) => {
      const row = await candidate(kind);
      const database = await db();
      const measured = await recordQueries(() =>
        admitKessenMatchAfterOverlap(database, row),
      );
      expect(measured.roundTrips).toBe(1);
      expect(measured.result).toMatchObject({ status: "ACTIVE", version: 1 });
      expect(measured.result?.state.launchPending).toBeUndefined();
      expect((await read()).state.launchPending).toBeUndefined();
    },
  );

  it.each(["NPC", "FRIENDLY"] as const)(
    "retries %s at the opening turn's version",
    async (kind) => {
      const database = await db();
      const row = await candidate(kind);
      let raced = false;
      const client = aroundStatements(
        database,
        kessenMatch,
        async (run) => {
          if (!raced) {
            raced = true;
            await turn();
            expect((await read()).state.launchPending).toBe(true);
          }
          return run();
        },
        admission,
      );
      const admitted = await admitKessenMatchAfterOverlap(client, row);
      expect(admitted).toMatchObject({
        status: "ACTIVE",
        version: 2,
        state: { plays: 1 },
      });
      expect(admitted?.state.launchPending).toBeUndefined();
      expect(admitted).toEqual(await read());
    },
  );

  it("expires an overdue candidate even when its opening snapshot has no deadline", async () => {
    const database = await db();
    const row = await candidate("FRIENDLY");
    // Admission compares against the database clock, which can trail the test host.
    const deadline = new Date(Date.now() - 100);
    await database
      .update(kessenMatch)
      .set({ turnDeadline: deadline })
      .where(eq(kessenMatch.id, row.id));
    const result = await admitKessenMatchAfterOverlap(database, row);
    expect(result).toBeNull();
    const saved = await read();
    expect(saved).toMatchObject({ status: "EXPIRED", state: { result: null } });
    expect(saved.turnDeadline).toBeNull();
  });

  it("does not resurrect a pending marker from a turn read before admission", async () => {
    const database = await db();
    const row = await candidate();
    expect((await admitKessenMatch(database, row)).rowsAffected).toBe(1);
    expect(
      (
        await updateKessenMatchForTurn(database, row, {
          state: { ...row.state, plays: 1 } as unknown as KessenStoredMatch,
          now,
        })
      ).rowsAffected,
    ).toBe(1);
    expect(await read()).toMatchObject({ version: 2, state: { plays: 1 } });
    expect((await read()).state.launchPending).toBeUndefined();
  });

  it.each(["pending", "admitted", "result", "expired"] as const)(
    "resolves %s after bounded admission contention",
    async (winner) => {
      const database = await db();
      const row = await candidate();
      let attempts = 0;
      const contended = aroundStatements(
        database,
        kessenMatch,
        async (run) => {
          attempts++;
          await turn();
          return run();
        },
        admission,
      );
      const client = aroundStatements(
        contended,
        kessenMatch,
        async (run) => {
          if (winner === "admitted") await admitKessenMatch(database, await read());
          if (winner === "result" || winner === "expired") {
            await database
              .update(kessenMatch)
              .set({
                status: winner === "result" ? "FINISHED" : "EXPIRED",
                state: {
                  launchPending: true,
                  result: winner === "result" ? { winner: 0 } : null,
                },
              })
              .where(eq(kessenMatch.id, row.id));
          }
          return run();
        },
        { when: (values) => values.status === "EXPIRED" },
      );
      const admitted = await admitKessenMatchAfterOverlap(client, row);
      expect(attempts).toBe(3);
      const saved = await read();
      if (winner === "pending" || winner === "expired") {
        if (winner === "pending")
          expect(push).toHaveBeenCalledWith(row.id, "event", {
            version: saved.version,
          });
        else expect(push).not.toHaveBeenCalled();
        expect(admitted).toBeNull();
        expect(saved.status).toBe("EXPIRED");
      } else {
        expect(admitted).toEqual(saved);
        expect(saved.status).toBe(winner === "admitted" ? "ACTIVE" : "FINISHED");
      }
    },
  );

  it.each(["admitted", "result", "expired"] as const)(
    "accepts only authoritative %s rows after a failed CAS",
    async (winner) => {
      const database = await db();
      const row = await candidate();
      const client = aroundStatements(
        database,
        kessenMatch,
        async (run) => {
          if (winner === "admitted") await admitKessenMatch(database, row);
          else
            await database
              .update(kessenMatch)
              .set({
                status: winner === "result" ? "FINISHED" : "EXPIRED",
                state: { result: winner === "result" ? { winner: 0 } : null },
              })
              .where(eq(kessenMatch.id, row.id));
          await run();
          return { rowsAffected: 0 };
        },
        admission,
      );
      const admitted = await admitKessenMatchAfterOverlap(client, row);
      expect(admitted).toEqual(winner === "expired" ? null : await read());
    },
  );
});
