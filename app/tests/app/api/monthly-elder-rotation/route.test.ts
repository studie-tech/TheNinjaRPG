import { afterEach, beforeEach, expect, it, setSystemTime, vi } from "bun:test";
import { GET } from "@/app/api/monthly-elder-rotation/route";
import * as gamesettings from "@/libs/gamesettings";
import * as elderQueries from "@/queries/elder";
import { timerClaimFixture } from "../../../setup/gameTimers";
import {
  resetServerModuleStubs,
  stubCronAuth,
  stubDatabase,
} from "../../../setup/serverModules";

const request = () => new Request("https://example.com/api/monthly-elder-rotation");
const statements: string[] = [];
let committed = false;

/**
 * A PlanetScale transaction session rejects a statement sent while another is still in
 * flight, so every transaction statement here fails the same way when they overlap.
 */
let inFlight = false;
const serial = (name: string, result: unknown) =>
  (async () => {
    if (inFlight) throw new Error("transaction in use: for query");
    inFlight = true;
    await new Promise<void>((resolve) => setTimeout(resolve, 1));
    statements.push(name);
    inFlight = false;
    return result;
  }) as never;

const claimMonth = () =>
  vi.spyOn(gamesettings, "lockWithMonthlyTimer").mockResolvedValue({
    ...timerClaimFixture(),
    isNewMonth: true,
    prevTime: new Date(0),
    response: Response.json("Wait until the next month to run this again"),
  });

beforeEach(() => {
  statements.length = 0;
  committed = false;
  inFlight = false;
  vi.spyOn(console, "error").mockImplementation(() => {});
  stubCronAuth(() => null);
  stubDatabase({
    transaction: async (callback: (tx: object) => Promise<unknown>) => {
      const result = await callback({});
      committed = true;
      return result;
    },
  });
  vi.spyOn(elderQueries, "listVillageForHandleCutoff").mockResolvedValue([
    { id: "village", name: "Village", kageId: "kage" },
  ]);
  vi.spyOn(elderQueries, "listClanForHandleRotation").mockResolvedValue([
    {
      id: "clan",
      name: "Clan",
      villageId: "village",
      leaderId: "leader",
      elderNomineeId: "nominee",
      elderCutoffRank: 1,
      activityPoints: 10,
      points: 0,
    },
  ]);
  vi.spyOn(elderQueries, "listUserDataForHandleRotationElders").mockImplementation(
    serial("list elders", [{ userId: "old", username: "old", villageId: "village" }]),
  );
  vi.spyOn(elderQueries, "updateUserDataForHandleRotation").mockImplementation(
    serial("demote", { rowsAffected: 1 }),
  );
  vi.spyOn(elderQueries, "listUserDataForHandleRotation").mockImplementation(
    serial("list nominees", [
      {
        userId: "nominee",
        username: "nominee",
        clanId: "clan",
        villageId: "village",
        isBanned: false,
        rank: "JONIN",
        anbuId: null,
        isElder: false,
      },
    ]),
  );
  vi.spyOn(elderQueries, "updateUserDataForHandleRotation2").mockImplementation(
    serial("promote", { rowsAffected: 1 }),
  );
  vi.spyOn(elderQueries, "updateClanForHandleRotation").mockImplementation(
    serial("reset clans", { rowsAffected: 1 }),
  );
  vi.spyOn(elderQueries, "insertActionLogForHandleRotation").mockImplementation(
    serial("log", { rowsAffected: 3 }),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  resetServerModuleStubs();
  setSystemTime();
});

it("runs the rotation's transaction statements one at a time", async () => {
  setSystemTime(new Date("2026-11-28T00:00:05.000Z"));
  claimMonth();
  const response = await GET(request());
  expect(response.status).toBe(200);
  expect(committed).toBe(true);
  expect(statements).toEqual([
    "list elders",
    "demote",
    "list nominees",
    "promote",
    "reset clans",
    "log",
  ]);
  expect(elderQueries.updateUserDataForHandleRotation2).toHaveBeenCalledWith(
    expect.anything(),
    ["nominee"],
    expect.arrayContaining([expect.objectContaining({ id: "clan" })]),
  );
});

it("lets a rotation missed on the deadline day run later that month", async () => {
  setSystemTime(new Date("2026-11-29T09:00:00.000Z"));
  const lock = claimMonth();
  expect((await GET(request())).status).toBe(200);
  expect(lock).toHaveBeenCalledWith(expect.anything(), "monthly-elder-rotation");
  expect(statements).toContain("promote");
});

it("refuses to rotate before the deadline day", async () => {
  setSystemTime(new Date("2026-11-27T09:00:00.000Z"));
  const lock = claimMonth();
  expect((await GET(request())).status).toBe(400);
  expect(lock).not.toHaveBeenCalled();
});
