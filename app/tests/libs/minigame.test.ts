import { describe, expect, it } from "bun:test";
import { sleepLocationError } from "@/libs/home";
import {
  MINIGAME_ELIGIBILITY,
  type MinigameLookup,
  minigameAnswerFrom,
  minigamePvpRefusal,
  protectionEnd,
  publicStatus,
  toMinigameLookup,
} from "@/libs/minigame";

const now = new Date("2026-12-09T12:00:00.000Z");
const ago = (ms: number) => new Date(now.getTime() - ms);
const MIN = 60_000;

const eligible = Object.fromEntries(
  MINIGAME_ELIGIBILITY.map((condition) => [condition, true]),
) as Omit<MinigameLookup, "status" | "session">;

describe("publicStatus", () => {
  it("shows a live presence as MINIGAME", () => {
    expect(publicStatus({ status: "MINIGAME", minigameSeenAt: ago(MIN) }, now)).toBe(
      "MINIGAME",
    );
  });

  it("shows a lapsed presence as AWAKE", () => {
    expect(
      publicStatus({ status: "MINIGAME", minigameSeenAt: ago(8 * MIN) }, now),
    ).toBe("AWAKE");
    expect(publicStatus({ status: "MINIGAME", minigameSeenAt: null }, now)).toBe(
      "AWAKE",
    );
  });

  it("keeps other statuses", () => {
    expect(publicStatus({ status: "ASLEEP", minigameSeenAt: ago(MIN) }, now)).toBe(
      "ASLEEP",
    );
    expect(publicStatus({ status: "AWAKE" }, now)).toBe("AWAKE");
  });
});

describe("protectionEnd", () => {
  it("adds the lapse time while the row is MINIGAME", () => {
    expect(
      protectionEnd({ status: "MINIGAME", minigameSeenAt: ago(2 * MIN) })?.getTime(),
    ).toBe(now.getTime() + 6 * MIN);
  });

  it("is the stored leave time once the row left", () => {
    expect(
      protectionEnd({ status: "AWAKE", minigameSeenAt: ago(MIN) })?.getTime(),
    ).toBe(now.getTime() - MIN);
  });

  it("is null without a presence", () => {
    expect(protectionEnd({ status: "AWAKE", minigameSeenAt: null })).toBeNull();
    expect(protectionEnd({ status: "MINIGAME" })).toBeNull();
  });
});

describe("minigamePvpRefusal", () => {
  it("refuses while live", () => {
    expect(
      minigamePvpRefusal({ status: "MINIGAME", minigameSeenAt: ago(MIN) }, now),
    ).toBe("You are in a minigame. Leave the minigame first.");
  });

  it("refuses 1 s after a leave and allows 61 s after", () => {
    expect(
      minigamePvpRefusal({ status: "AWAKE", minigameSeenAt: ago(1000) }, now),
    ).toBe("You left a minigame a moment ago. You can start a fight in 59 s.");
    expect(
      minigamePvpRefusal({ status: "AWAKE", minigameSeenAt: ago(61_000) }, now),
    ).toBeNull();
  });

  it("refuses 1 s after a lapse and allows 61 s after", () => {
    expect(
      minigamePvpRefusal(
        { status: "MINIGAME", minigameSeenAt: ago(8 * MIN + 1000) },
        now,
      ),
    ).toBe("You left a minigame a moment ago. You can start a fight in 59 s.");
    expect(
      minigamePvpRefusal(
        { status: "MINIGAME", minigameSeenAt: ago(8 * MIN + 61_000) },
        now,
      ),
    ).toBeNull();
  });

  it("never refuses without a presence", () => {
    expect(
      minigamePvpRefusal({ status: "AWAKE", minigameSeenAt: null }, now),
    ).toBeNull();
  });

  it("names another raider", () => {
    expect(
      minigamePvpRefusal({ status: "AWAKE", minigameSeenAt: ago(1000) }, now, "Kiri"),
    ).toBe("Kiri left a minigame a moment ago.");
  });
});

describe("minigameAnswerFrom", () => {
  it("ends an inactive session first", () => {
    expect(
      minigameAnswerFrom({ status: "ASLEEP", session: false, ...eligible }),
    ).toEqual({ protected: false, ended: true });
    expect(minigameAnswerFrom(undefined)).toEqual({ protected: false, ended: true });
  });

  it("gives another status as its reason", () => {
    expect(
      minigameAnswerFrom({ status: "ASLEEP", session: true, ...eligible }),
    ).toEqual({ protected: false, reason: "ASLEEP" });
    expect(
      minigameAnswerFrom({ status: "BATTLE", session: true, ...eligible }),
    ).toEqual({ protected: false, reason: "BATTLE" });
  });

  it("gives the first failing eligibility condition", () => {
    expect(
      minigameAnswerFrom({
        status: "AWAKE",
        session: true,
        ...eligible,
        noWarCamp: false,
        notAggressor: false,
      }),
    ).toEqual({ protected: false, reason: "noWarCamp" });
  });

  it("answers protected for a MINIGAME row that passes everything", () => {
    expect(
      minigameAnswerFrom({ status: "MINIGAME", session: true, ...eligible }),
    ).toEqual({ protected: true });
    expect(minigameAnswerFrom({ status: "AWAKE", session: true, ...eligible })).toEqual(
      { protected: false },
    );
  });

  it("reads driver booleans", () => {
    expect(
      toMinigameLookup({
        status: "AWAKE",
        session: "1",
        ...Object.fromEntries(MINIGAME_ELIGIBILITY.map((key) => [key, 1])),
        sleepLocation: 0,
      }),
    ).toMatchObject({ session: true, sleepLocation: false, notBanned: true });
  });
});

describe("sleepLocationError", () => {
  const home = { sector: 5 };
  it("lets non-outlaws sleep only in their own village's sector", () => {
    expect(
      sleepLocationError({ isOutlaw: false, sector: 5, village: home }, null),
    ).toBe(null);
    expect(
      sleepLocationError({ isOutlaw: false, sector: 6, village: home }, null),
    ).toBe("Wrong sector");
  });

  it("lets outlaws sleep in the wilderness and outlaw bases only", () => {
    expect(sleepLocationError({ isOutlaw: true, sector: 9 }, null)).toBeNull();
    expect(sleepLocationError({ isOutlaw: true, sector: 9 }, "HIDEOUT")).toBeNull();
    expect(sleepLocationError({ isOutlaw: true, sector: 9 }, "SAFEZONE")).toBe(
      "You can't sleep in a village as an outlaw",
    );
  });

  it("never allows the war-torn battleground", () => {
    expect(sleepLocationError({ isOutlaw: true, sector: 335 }, null)).toBe(
      "You cannot sleep in the war-torn battleground",
    );
  });
});
