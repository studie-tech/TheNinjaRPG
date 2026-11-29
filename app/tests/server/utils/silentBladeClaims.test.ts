import { describe, expect, it } from "bun:test";
import { nanoid } from "nanoid";
import { decodeSbActions, encodeSbActions } from "@/libs/silentBlade/actionLog";
import { SB_TPS, sbNoTraining } from "@/libs/silentBlade/content";
import type { SbAction } from "@/libs/silentBlade/sim";
import { signRunToken, verifyRunToken } from "@/server/utils/runTokens";
import {
  checkSilentBladeClaimTiming,
  SB_TOKEN_LIFETIME_MS,
  verifySilentBladeRun,
} from "@/server/utils/silentBladeClaims";
import { chakraStormRunTokenSchema } from "@/validators/chakraStorm";
import {
  SB_MAX_ACTIONS,
  type SilentBladeRunToken,
  silentBladeRunTokenSchema,
} from "@/validators/silentBlade";
import { playSbBot } from "../../libs/silentBlade/bot";

const token = (overrides: Partial<SilentBladeRunToken> = {}): SilentBladeRunToken => ({
  game: "silentBlade",
  v: 1,
  userId: "sb-user",
  nonce: nanoid(),
  level: { kind: "contract", region: "horizon", index: 2 },
  training: sbNoTraining(),
  issuedAt: 1_000_000,
  ...overrides,
});

describe("Silent Blade run tokens", () => {
  it("round-trips a signed payload and refuses another game's or an altered one", () => {
    const payload = token();
    const signed = signRunToken(payload);
    expect(verifyRunToken(signed, silentBladeRunTokenSchema)).toEqual(payload);
    expect(verifyRunToken(signed, chakraStormRunTokenSchema)).toBeNull();
    const [, mac] = signed.split(".");
    const forged = Buffer.from(
      JSON.stringify({
        ...payload,
        level: { kind: "contract", region: "horizon", index: 0 },
      }),
    ).toString("base64url");
    expect(verifyRunToken(`${forged}.${mac}`, silentBladeRunTokenSchema)).toBeNull();
  });
});

describe("Silent Blade action log", () => {
  it("round-trips every action kind and refuses malformed text", () => {
    const log: [number, SbAction][] = [
      [0, ["move", 4]],
      [3, ["move", -1]],
      [3, ["smoke"]],
      [40, ["move", 15]],
      [90, ["quit"]],
    ];
    expect(decodeSbActions(encodeSbActions(log), SB_MAX_ACTIONS)).toEqual(log);
    expect(decodeSbActions("", SB_MAX_ACTIONS)).toEqual([]);
    for (const bad of ["x", "3m", "1m4;;", "-1m3", "1z"])
      expect(decodeSbActions(bad, SB_MAX_ACTIONS)).toBeNull();
    expect(decodeSbActions("1m1;1m2", 1)).toBeNull();
  });
});

describe("Silent Blade claims", () => {
  it("refuses expired tokens for good and too-fast runs for now", () => {
    const run = token();
    expect(
      checkSilentBladeClaimTiming({
        token: run,
        endTick: 10,
        now: run.issuedAt + SB_TOKEN_LIFETIME_MS + 1,
      })?.permanent,
    ).toBe(true);
    expect(
      checkSilentBladeClaimTiming({
        token: run,
        endTick: 60 * SB_TPS,
        now: run.issuedAt + 1_000,
      })?.permanent,
    ).toBe(false);
    expect(
      checkSilentBladeClaimTiming({
        token: run,
        endTick: 30 * SB_TPS,
        now: run.issuedAt + 40_000,
      }),
    ).toBeNull();
  });

  it("pays what the replay of a cleared contract earned", async () => {
    const run = token();
    const { state, log } = playSbBot(run.level);
    const decoded = decodeSbActions(encodeSbActions(log), SB_MAX_ACTIONS);
    if (!decoded) throw new Error("log did not decode");
    const result = await verifySilentBladeRun({
      token: run,
      actions: decoded,
      endTick: state.tick,
      sliceTicks: 37,
    });
    expect(result).toEqual({
      ok: true,
      won: state.won,
      stars: expect.arrayContaining(["cleared"]),
      ticks: state.tick,
      takedowns: state.takedowns,
      alarms: state.alarms,
      pouchMarks: state.marks,
      starMarks: state.level.starMarks,
    });
  });

  it("refuses a log that does not end where it claims, or that does not fit", async () => {
    const run = token();
    const { state, log } = playSbBot(run.level);
    expect(
      (
        await verifySilentBladeRun({
          token: run,
          actions: log,
          endTick: state.tick - 1,
        })
      ).ok,
    ).toBe(false);
    expect(
      (
        await verifySilentBladeRun({
          token: run,
          actions: [...log, [state.tick + 5, ["move", 2]]],
          endTick: state.tick,
        })
      ).ok,
    ).toBe(false);
    // A different contract replays the same log to a different, unfinished run.
    expect(
      (
        await verifySilentBladeRun({
          token: token({ level: { kind: "contract", region: "mei", index: 6 } }),
          actions: log,
          endTick: state.tick,
        })
      ).ok,
    ).toBe(false);
  });
});
