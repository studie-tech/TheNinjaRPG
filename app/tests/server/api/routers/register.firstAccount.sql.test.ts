import { beforeEach, expect, it } from "bun:test";
import {
  actionLog,
  bloodline,
  bloodlineRolls,
  historicalIp,
  questHistory,
  userAttribute,
  userData,
  userItem,
  village,
} from "@/drizzle/schema";
import { hashIp } from "@/server/utils/ipHash";
import {
  insertRegistrationContent,
  registerCharacter,
} from "../../../setup/registration";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const IP = "203.0.113.41";

const register = (userId: string, userIp?: string) =>
  registerCharacter(
    userId,
    { username: userId, bloodlineId: "firstacct-bloodline" },
    { userIp },
  );

describeWithDatabase("createCharacter first-account signal", () => {
  beforeEach(async () => {
    await resetTables(
      actionLog,
      bloodline,
      bloodlineRolls,
      historicalIp,
      questHistory,
      userAttribute,
      userData,
      userItem,
      village,
    );
    await insertRegistrationContent("firstacct");
  });

  it("reports the first account registered from an IP", async () => {
    expect(await register("FirstNinja", IP)).toMatchObject({
      success: true,
      isFirstAccount: true,
    });
  });

  it("does not report a further account registered from the same IP", async () => {
    await register("FirstNinja", IP);
    expect(await register("AltNinja", IP)).toMatchObject({
      success: true,
      isFirstAccount: false,
    });
  });

  it("does not report an account whose IP another account used before", async () => {
    await (await getTestDatabase())
      .insert(historicalIp)
      .values({ userId: "VeteranNinja", ip: IP, ipHash: hashIp(IP) });
    expect(await register("FirstNinja", IP)).toMatchObject({
      success: true,
      isFirstAccount: false,
    });
  });

  it("does not report an account when the signup IP is unknown", async () => {
    expect(await register("FirstNinja")).toMatchObject({
      success: true,
      isFirstAccount: false,
    });
  });
});
