import { describe, expect, it } from "bun:test";
import type { CombatPlaybackStep } from "@/libs/combat/playback";
import type { ReturnedBattle } from "@/libs/combat/types";
import { createCombatPlayback } from "@/libs/rendering/scenes/combatPlayback";

const cue = (id: string) => ({ id, animation: "slash", longitude: 0, latitude: 0 });
const fighter = (health = 100, spriteAction?: ReturnType<typeof cue>) =>
  ({
    userId: "foe",
    longitude: 0,
    latitude: 0,
    curHealth: health,
    spriteAction,
  }) as never;
const battle = (version: number, overrides: Partial<ReturnedBattle> = {}) =>
  ({
    id: "battle",
    version,
    usersState: [fighter()],
    usersEffects: [],
    groundEffects: [],
    ...overrides,
  }) as unknown as ReturnedBattle;
const step = (version: number, users: object[] = []): CombatPlaybackStep =>
  ({
    version,
    actorId: "foe",
    userIds: ["foe"],
    users,
    addedEffectIds: [],
    removedEffectIds: [],
  }) as CombatPlaybackStep;
const idle = {
  instant: false,
  moving: false,
  cue: () => 1,
  projectilesArrived: (now: number) => now >= 650,
};

describe("combat replay director", () => {
  const attack = (version: number) =>
    battle(version, { usersState: [fighter(100, cue(String(version)))] });

  it("only recovers time lost to the frame cap with another strike waiting", () => {
    const playback = createCombatPlayback(battle(1));
    playback.receive(attack(2));
    playback.tick({ ...idle, now: 0 });
    expect(playback.catchUpMs(500, 100)).toBe(0);
    playback.receive(attack(3));
    expect(playback.catchUpMs(50, 100)).toBe(0);
    expect(playback.catchUpMs(123, 100)).toBe(0);
    expect(playback.catchUpMs(50, 100)).toBe(10);
    expect(playback.catchUpMs(95, 100)).toBe(5);
    expect(playback.catchUpMs(50, 100)).toBe(8);
    expect(playback.catchUpMs(50, 100)).toBe(0);
  });

  it("discards deferred time when the queue drains, playback skips or a battle rewinds", () => {
    const playback = createCombatPlayback(battle(1));
    const queue = (version: number) => {
      playback.receive(attack(version));
      playback.tick({ ...idle, now: 0 });
      playback.receive(attack(version + 1));
      expect(playback.catchUpMs(50, 100)).toBe(0);
      playback.catchUpMs(300, 100);
      expect(playback.catchUpMs(50, 100)).toBe(10);
    };
    queue(2);
    playback.tick({ ...idle, now: 100 });
    playback.tick({ ...idle, now: 250 });
    playback.receive(attack(4));
    expect(playback.catchUpMs(50, 100)).toBe(0);
    playback.catchUpMs(300, 100);
    playback.tick({ ...idle, now: 350, instant: true });
    queue(5);
    playback.receive(battle(1));
    queue(2);
  });

  it("holds the damage until the equipped weapon arrives without effect art", () => {
    const playback = createCombatPlayback(battle(1));
    const action = { ...cue("star"), animation: "throw" };
    const next = battle(2, { usersState: [fighter(20, action)] });
    playback.receive(next);
    const tick = (now: number) =>
      playback.tick({
        ...idle,
        now,
        cue: () => now / 2300,
        timing: () => ({ startedAt: 0, durationMs: 2300, impact: 775 / 2300 }),
        contact: (_actor, id, at, allowEquipmentFlight) => {
          expect(allowEquipmentFlight).toBe(true);
          expect(id).toBe("star");
          expect(at).toBe(775);
          return { arrivalAt: at + 430 };
        },
      });
    const guard = tick(0);
    expect(tick(775)).toBe(guard);
    expect(tick(1204)).toBe(guard);
    expect(tick(1205)).toBe(next);
  });

  it("lands on the exact contact sample even after fractional frame intervals", () => {
    const playback = createCombatPlayback(battle(1));
    const action = { ...cue("jab"), animation: "punch" };
    const next = battle(2, { usersState: [fighter(0, action)] });
    playback.receive(next);
    const startedAt = 4000;
    const durationMs = (1000 * 32) / 30;
    const releases: number[] = [];
    const tick = (now: number) =>
      playback.tick({
        ...idle,
        now,
        cue: () => (now - startedAt) / durationMs,
        timing: () => ({ startedAt, durationMs, impact: 14 / 32 }),
        contact: (_actor, _id, at) => {
          releases.push(at);
          return undefined;
        },
      });
    const windup = tick(startedAt);
    let at = startedAt;
    for (let frame = 1; frame <= 14; frame++) at += 1000 / 30;
    expect(tick(at - 0.001)).toBe(windup);
    expect(tick(at)).toBe(next);
    expect(releases).toEqual([at]);
  });

  it("lands a hook at the victim before revealing the resulting pull", () => {
    const previous = battle(1, {
      usersState: [
        fighter(),
        { userId: "target", longitude: 4, latitude: 0, curHealth: 100 } as never,
      ],
    });
    const next = battle(2, {
      usersState: [
        fighter(),
        { userId: "target", longitude: 1, latitude: 0, curHealth: 60 } as never,
      ],
      usersEffects: [
        {
          id: "hook",
          type: "visual",
          creatorId: "foe",
          targetId: "target",
          projectileAnimation: "hook-art",
        },
      ] as ReturnedBattle["usersEffects"],
      playback: [
        {
          ...step(2, [{ userId: "target", longitude: 1, curHealth: 60 }]),
          userIds: ["foe", "target"],
          addedEffectIds: ["hook"],
          hits: [{ userId: "target", amount: -40 }],
        },
      ],
    });
    const playback = createCombatPlayback(previous);
    playback.receive(next);
    const travelling = playback.tick({ ...idle, now: 0 });
    expect(travelling.groundEffects[0]?.longitude).toBe(4);
    expect(travelling.usersState[1]?.longitude).toBe(4);
    expect(playback.tick({ ...idle, now: 250 })).toBe(travelling);
    expect(playback.tick({ ...idle, now: 650 })).toBe(next);
    expect(playback.takeHits()).toEqual([{ userId: "target", amount: -40 }]);
  });
  it("holds health and logged hits until a projectile arrives, including actors without a strike cue", () => {
    const previous = battle(1);
    const next = battle(2, {
      usersState: [fighter(60)],
      groundEffects: [
        {
          id: "bolt",
          type: "visual",
          creatorId: "foe",
          longitude: 4,
          latitude: 0,
          projectileAnimation: "bolt-art",
        },
      ] as ReturnedBattle["groundEffects"],
      playback: [
        {
          ...step(2, [{ userId: "foe", curHealth: 60 }]),
          addedEffectIds: ["bolt"],
          hits: [{ userId: "foe", amount: -40 }],
        },
      ],
    });
    const playback = createCombatPlayback(previous);
    playback.receive(next);
    const travelling = playback.tick({ ...idle, now: 0 });
    expect(travelling.usersState[0]?.curHealth).toBe(100);
    expect(travelling.groundEffects[0]?.projectileOnly).toBe(true);
    expect(playback.logVersion()).toBe(1);
    expect(playback.takeHits()).toBeUndefined();
    expect(playback.tick({ ...idle, now: 200 })).toBe(travelling);
    expect(playback.tick({ ...idle, now: 650 })).toBe(next);
    expect(playback.takeHits()).toEqual([{ userId: "foe", amount: -40 }]);
    expect(playback.logVersion()).toBeUndefined();
    expect(playback.actorId("foe")).toBe("foe");
  });
  it("keeps the landed attacker when a no-cue projectile advances to another actor", () => {
    const previous = battle(1, {
      usersState: [
        fighter(),
        { userId: "next", longitude: 0, latitude: 0, curHealth: 100 } as never,
        { userId: "victim", longitude: 4, latitude: 0, curHealth: 100 } as never,
      ],
    });
    const next = battle(3, {
      usersState: [
        fighter(),
        { userId: "victim", longitude: 4, latitude: 0, curHealth: 60 } as never,
        { userId: "next", longitude: 2, latitude: 0, curHealth: 100 } as never,
      ],
      groundEffects: [
        {
          id: "bolt",
          type: "visual",
          creatorId: "foe",
          longitude: 4,
          latitude: 0,
          projectileAnimation: "art",
        },
      ] as ReturnedBattle["groundEffects"],
      playback: [
        {
          ...step(2, [{ userId: "victim", curHealth: 60 }]),
          addedEffectIds: ["bolt"],
          userIds: ["foe", "next", "victim"],
          hits: [{ userId: "victim", amount: -40 }],
        },
        {
          ...step(3, [{ userId: "next", longitude: 2 }]),
          actorId: "next",
          userIds: ["foe", "next", "victim"],
          hits: [],
        },
      ],
    });
    const playback = createCombatPlayback(previous);
    playback.receive(next);
    playback.tick({ ...idle, now: 0 });
    playback.tick({ ...idle, now: 650 });
    expect(playback.takeHits()).toEqual([{ userId: "victim", amount: -40 }]);
    expect(playback.actorId()).toBe("next");
    expect(playback.actorId("victim")).toBe("foe");
    playback.tick({ ...idle, now: 660, moving: true });
    expect(playback.actorId("victim")).toBe("next");
  });
  it("presents an update immediately when nothing needs replaying", () => {
    const playback = createCombatPlayback(battle(1));
    const next = battle(2);
    playback.receive(next);
    expect(playback.tick({ ...idle, now: 0 })).toBe(next);
    expect(playback.isPlaying()).toBe(false);
  });

  it("holds the windup when a target is still walking from a separate update", () => {
    const target = (longitude: number, curHealth = 100) =>
      ({ userId: "target", longitude, latitude: 0, curHealth }) as never;
    const playback = createCombatPlayback(
      battle(1, { usersState: [fighter(), target(4)] }),
    );
    const walk = battle(2, { usersState: [fighter(), target(1)] });
    playback.receive(walk);
    expect(playback.tick({ ...idle, now: 0 })).toBe(walk);
    const strike = battle(3, { usersState: [fighter(100, cue("a")), target(1, 60)] });
    const hits = [{ userId: "target", amount: -40 }];
    playback.receive(strike, hits);
    expect(playback.tick({ ...idle, now: 96, moving: true })).toBe(walk);
    expect(playback.tick({ ...idle, now: 700, moving: true })).toBe(walk);
    expect(playback.takeHits()).toBeUndefined();
    const windup = playback.tick({ ...idle, now: 736 });
    expect(windup.usersState[0]?.spriteAction?.id).toBe("a");
    expect(windup.usersState[1]?.curHealth).toBe(100);
    expect(
      playback.tick({
        ...idle,
        now: 1072,
        cue: (_actor, _cue, now) => (now - 736) / 840,
      }),
    ).toBe(strike);
    expect(playback.takeHits()).toEqual(hits);
    expect(playback.actorId("target")).toBe("foe");
  });

  it("recovers if the field never signals the end of movement", () => {
    const playback = createCombatPlayback(battle(1));
    const strike = battle(2, { usersState: [fighter(40, cue("a"))] });
    playback.receive(strike);
    playback.tick({ ...idle, now: 0, moving: true });
    expect(playback.tick({ ...idle, now: 4000, moving: true })).toBe(strike);
    expect(playback.isPlaying()).toBe(false);
  });

  it("waits for the walk, then the strike frame, before revealing the hit", () => {
    const playback = createCombatPlayback(battle(1));
    const next = battle(3, { usersState: [fighter(40, cue("a"))] });
    next.playback = [
      step(1, [{ userId: "foe", longitude: 2 }]),
      step(2, [{ userId: "foe", curHealth: 40, spriteAction: cue("a") }]),
    ];
    playback.receive(next);
    const shown = (input: Partial<typeof idle> & { now: number }) =>
      playback.tick({ ...idle, ...input }).usersState[0]!;

    expect(shown({ now: 0 }).longitude).toBe(2);
    expect(playback.logVersion()).toBe(1);
    // Still walking: the strike has not started.
    expect(shown({ now: 100, moving: true }).spriteAction).toBeUndefined();
    const windup = shown({ now: 200, cue: () => 0 });
    expect(windup.spriteAction?.id).toBe("a");
    expect(windup.curHealth).toBe(100);
    expect(playback.logVersion()).toBe(1);
    expect(shown({ now: 300, cue: () => 0.39 }).curHealth).toBe(100);
    expect(shown({ now: 400, cue: () => 0.4 }).curHealth).toBe(40);
    expect(playback.logVersion()).toBe(2);
    expect(playback.isPlaying()).toBe(true);
    playback.tick({ ...idle, now: 500 });
    playback.tick({ ...idle, now: 700 });
    expect(playback.presented()).toBe(next);
    expect(playback.isPlaying()).toBe(false);
    expect(playback.logVersion()).toBeUndefined();
  });

  it("plays an announced action's windup only after its announcement", () => {
    const announced: number[] = [];
    const playback = createCombatPlayback(battle(1), {
      announce: (frame, now) => {
        announced.push(now);
        return frame.cueId ? 750 : 0;
      },
    });
    const next = battle(2, { usersState: [fighter(40, cue("a"))] });
    next.playback = [
      step(2, [{ userId: "foe", curHealth: 40, spriteAction: cue("a") }]),
    ];
    playback.receive(next);
    const shown = (now: number, progress = 0) =>
      playback.tick({ ...idle, now, cue: () => progress }).usersState[0]!;

    // The field holds still while the announcement reads; the cue has not started.
    expect(shown(0).spriteAction).toBeUndefined();
    expect(announced).toEqual([0]);
    expect(playback.isPlaying()).toBe(true);
    expect(playback.logVersion()).toBe(1);
    expect(shown(749, 1).spriteAction).toBeUndefined();
    expect(shown(749, 1).curHealth).toBe(100);
    // Then the strike plays and lands as before, timed from its own start. The renderer has
    // not seen the new cue yet, so its stale progress must not land the hit on release.
    const windup = shown(750, 1);
    expect(windup.spriteAction?.id).toBe("a");
    expect(windup.curHealth).toBe(100);
    expect(playback.logVersion()).toBe(1);
    expect(shown(800, 0.5).curHealth).toBe(40);
    expect(playback.logVersion()).toBe(2);
    expect(announced).toEqual([0]);
  });

  it("does not hold actions without an announcement", () => {
    const playback = createCombatPlayback(battle(1), { announce: () => 0 });
    const next = battle(2, { usersState: [fighter(100, cue("a"))] });
    next.playback = [step(2, [{ userId: "foe", spriteAction: cue("a") }])];
    playback.receive(next);
    expect(
      playback.tick({ ...idle, now: 0, cue: () => 0 }).usersState[0]?.spriteAction?.id,
    ).toBe("a");
  });

  it("queues a later response behind the actions still replaying", () => {
    const playback = createCombatPlayback(battle(1));
    const first = battle(2, { usersState: [fighter(100, cue("a"))] });
    first.playback = [step(1, [{ userId: "foe", spriteAction: cue("a") }])];
    const second = battle(3, {
      usersState: [{ ...(fighter() as object), longitude: 4 }] as never,
    });
    second.playback = [step(2, [{ userId: "foe", longitude: 4 }])];
    playback.receive(first);
    playback.tick({ ...idle, now: 0, cue: () => 0 });
    playback.receive(second);
    expect(
      playback.tick({ ...idle, now: 10, cue: () => 0 }).usersState[0]?.longitude,
    ).toBe(0);
    playback.tick({ ...idle, now: 20 });
    playback.tick({ ...idle, now: 200 });
    expect(playback.tick({ ...idle, now: 210 }).usersState[0]?.longitude).toBe(4);
  });

  it("catches up an overtaken action: no announcement and no clip tail", () => {
    const announced: string[] = [];
    const playback = createCombatPlayback(battle(1), {
      announce: (frame) => {
        announced.push(frame.cueId ?? "");
        return frame.cueId ? 750 : 0;
      },
    });
    const first = battle(3, { usersState: [fighter(80, cue("b"))] });
    first.playback = [
      step(2, [{ userId: "foe", curHealth: 90, spriteAction: cue("a") }]),
      step(3, [{ userId: "foe", curHealth: 80, spriteAction: cue("b") }]),
    ];
    playback.receive(first);
    // The first action is announced and replays at full length.
    playback.tick({ ...idle, now: 0, cue: () => 0 });
    expect(announced).toEqual(["a"]);
    // The player acts again before the first update has finished replaying.
    const second = battle(4, { usersState: [fighter(70, cue("c"))] });
    second.playback = [
      step(4, [{ userId: "foe", curHealth: 70, spriteAction: cue("c") }]),
    ];
    playback.receive(second);
    playback.tick({ ...idle, now: 750, cue: () => 0 });
    expect(
      playback.tick({ ...idle, now: 800, cue: () => 0.5 }).usersState[0]?.curHealth,
    ).toBe(90);
    // Landed, held for the impact, then the queued action starts without waiting for the clip.
    playback.tick({ ...idle, now: 920, cue: () => 0.6 });
    const caughtUp = playback.tick({ ...idle, now: 921, cue: () => 0 });
    expect(caughtUp.usersState[0]?.spriteAction?.id).toBe("b");
    expect(announced).toEqual(["a"]);
    playback.tick({ ...idle, now: 950, cue: () => 0.5 });
    expect(playback.presented().usersState[0]?.curHealth).toBe(80);
    playback.tick({ ...idle, now: 1070, cue: () => 0.6 });
    // The newest update plays normally again: announced first.
    playback.tick({ ...idle, now: 1071, cue: () => 0 });
    expect(announced).toEqual(["a", "c"]);
  });

  it("keeps an overtaken throw through release, arrival and the impact hold", () => {
    const playback = createCombatPlayback(battle(1));
    const action = { ...cue("star"), animation: "throw" };
    const next = battle(2, { usersState: [fighter(60, action)] });
    const hits = [{ userId: "foe", amount: -40 }];
    const events: string[] = [];
    const tick = (now: number) =>
      playback.tick({
        ...idle,
        now,
        cue: () => now / 5500,
        timing: () => ({ startedAt: 0, durationMs: 5500, impact: 0.6 }),
        contact: (_actor, id, at, allowEquipmentFlight) => {
          expect(allowEquipmentFlight).toBe(true);
          events.push(`release ${id} at ${at}`);
          return { arrivalAt: 4200 };
        },
        finishCue: (_actor, id) => events.push(`finish ${id}`),
      });

    playback.receive(next, hits);
    const windup = tick(0);
    playback.receive(attack(3));
    for (const now of [50, 1500, 3299]) expect(tick(now)).toBe(windup);
    expect(events).toEqual([]);
    expect(tick(3300)).toBe(windup);
    expect(events).toEqual(["release star at 3300"]);
    expect(tick(4199)).toBe(windup);
    expect(playback.takeHits()).toBeUndefined();
    expect(tick(4200)).toBe(next);
    expect(playback.takeHits()).toEqual(hits);
    expect(tick(4319)).toBe(next);
    expect(tick(4320).usersState[0]?.spriteAction?.id).toBe("3");
    expect(events).toEqual(["release star at 3300", "finish star"]);
    expect(playback.takeHits()).toBeUndefined();
  });

  it("skips queued updates two or more behind the newest one", () => {
    const playback = createCombatPlayback(battle(1));
    const [second, third, fourth, fifth] = [2, 3, 4, 5].map((version) => {
      const next = battle(version, {
        usersState: [fighter(100 - version, cue(`${version}`))],
      });
      next.playback = [
        step(version, [
          { userId: "foe", curHealth: 100 - version, spriteAction: cue(`${version}`) },
        ]),
      ];
      return next;
    }) as [ReturnedBattle, ReturnedBattle, ReturnedBattle, ReturnedBattle];
    playback.receive(second);
    playback.tick({ ...idle, now: 0, cue: () => 0 });
    playback.receive(third);
    playback.catchUpMs(350, 100);
    expect(playback.catchUpMs(50, 100)).toBe(10);
    playback.receive(fourth);
    playback.receive(fifth);
    // Pruning the delayed batch also discards its deferred scene time.
    expect(playback.catchUpMs(50, 100)).toBe(0);
    const struck = new Set<string>();
    for (let now = 1; now < 2000; now += 10) {
      const shown = playback.tick({ ...idle, now, cue: () => 1 });
      const id = shown.usersState[0]?.spriteAction?.id;
      if (id) struck.add(id);
    }
    // The update already playing finishes; the one overtaken twice never plays.
    expect([...struck]).toEqual(["2", "4", "5"]);
    expect(playback.presented()).toBe(fifth);
  });

  it("retires a skipped strike before the other fighter starts a counter", () => {
    const turn = (version: number, attack?: string, reply?: string, health = 100) =>
      battle(version, {
        usersState: [
          fighter(100, attack ? cue(attack) : undefined),
          {
            userId: "other",
            longitude: 1,
            latitude: 0,
            curHealth: health,
            spriteAction: reply ? cue(reply) : undefined,
          } as never,
        ],
      });
    const playback = createCombatPlayback(turn(1));
    const finished: string[] = [];
    const tick = (now: number, moving = false) =>
      playback.tick({
        ...idle,
        now,
        moving,
        finishCue: (actor, id) => finished.push(`${actor}/${id}`),
      });
    playback.receive(turn(2, "first"));
    tick(0);
    playback.receive(turn(3, "skip", undefined, 75), [
      { userId: "other", amount: -25 },
    ]);
    playback.receive(turn(4, "skip", "reply", 75));
    const last = turn(5, "again", "reply", 50);
    playback.receive(last);

    tick(20);
    expect(finished).toEqual([]);
    const guard = tick(160);
    expect(guard.usersState[0]?.spriteAction?.id).toBe("skip");
    expect(guard.usersState[1]?.curHealth).toBe(75);
    expect(guard.usersState[1]?.spriteAction).toBeUndefined();
    expect(finished).toEqual(["foe/first", "foe/skip"]);
    expect(playback.actorId("other")).toBe("foe");
    expect(playback.takeHits()).toBeUndefined();
    expect(tick(180, true)).toBe(guard);
    expect(tick(220, true)).toBe(guard);
    expect(tick(260).usersState[1]?.spriteAction?.id).toBe("reply");
    tick(280);
    tick(420);
    tick(440);
    tick(580);
    expect(finished).toEqual(["foe/first", "foe/skip", "other/reply", "foe/again"]);
    expect(playback.presented()).toBe(last);
  });

  it("keeps a discarded strike out of the remaining steps of a capped batch", () => {
    const playback = createCombatPlayback(battle(1));
    const strike = cue("skip");
    const final = battle(10, {
      usersState: [fighter(30, strike)],
      playback: [
        step(1, [{ userId: "foe", spriteAction: strike, curHealth: 30 }]),
        ...Array.from({ length: 8 }, (_, i) => step(i + 2)),
      ],
    });
    playback.receive(final);
    const finished: string[] = [];
    const tick = (now: number) =>
      playback.tick({ ...idle, now, finishCue: (_, id) => finished.push(id) });
    expect(tick(0).usersState[0]?.curHealth).toBe(30);
    expect(finished).toEqual(["skip"]);
    for (let i = 1; i <= 12; i++) tick(i);
    expect(finished).toEqual(["skip"]);
    expect(playback.presented()).toBe(final);
  });

  it("gives up sooner on overtaken art that never reports back", () => {
    const playback = createCombatPlayback(battle(1));
    const first = battle(2, { usersState: [fighter(40, cue("a"))] });
    first.playback = [
      step(2, [{ userId: "foe", curHealth: 40, spriteAction: cue("a") }]),
    ];
    playback.receive(first);
    playback.tick({ ...idle, now: 0, cue: () => 0 });
    const second = battle(3);
    second.playback = [step(3)];
    playback.receive(second);
    playback.tick({ ...idle, now: 1500, cue: () => 0 });
    expect(playback.logVersion()).toBe(3);
  });

  it("skips to the live battle for reduced motion and hidden pages", () => {
    const playback = createCombatPlayback(battle(1));
    const next = battle(2, { usersState: [fighter(40, cue("a"))] });
    next.playback = [step(1, [{ userId: "foe", spriteAction: cue("a") }])];
    playback.receive(next);
    playback.tick({ ...idle, now: 0, cue: () => 0 });
    expect(playback.tick({ ...idle, now: 1, instant: true })).toBe(next);
    expect(playback.isPlaying()).toBe(false);
  });

  it("restarts for a different battle and for older recovered versions", () => {
    const playback = createCombatPlayback(battle(5));
    const other = battle(1, { id: "other" });
    playback.receive(other);
    expect(playback.tick({ ...idle, now: 0 })).toBe(other);
  });

  it("refreshes an equal version in place without replaying", () => {
    const playback = createCombatPlayback(battle(2));
    const refetched = battle(2);
    playback.receive(refetched);
    expect(playback.tick({ ...idle, now: 0 })).toBe(refetched);
    expect(playback.isPlaying()).toBe(false);
  });

  it("keeps the arrow and its damage queued until the release pose and arrival", () => {
    const playback = createCombatPlayback(battle(1));
    const action = { ...cue("bow"), animation: "shoot" };
    const next = battle(2, {
      usersState: [fighter(60, action)],
      groundEffects: [
        {
          id: "arrow",
          type: "visual",
          creatorId: "foe",
          longitude: 4,
          latitude: 0,
          projectileAnimation: "arrow-art",
        },
      ] as ReturnedBattle["groundEffects"],
      playback: [
        {
          ...step(2, [{ userId: "foe", curHealth: 60, spriteAction: action }]),
          addedEffectIds: ["arrow"],
          hits: [{ userId: "foe", amount: -40 }],
        },
      ],
    });
    playback.receive(next);
    const tick = (now: number) =>
      playback.tick({
        ...idle,
        now,
        cue: () => now / 1033,
        projectilesArrived: () => now >= 900,
      });
    const windup = tick(0);
    expect(tick(16)).toBe(windup);
    expect(tick(720)).toBe(windup);
    const flight = tick(736);
    expect(flight.groundEffects[0]?.projectileOnly).toBe(true);
    expect(tick(896).usersState[0]?.curHealth).toBe(100);
    expect(playback.takeHits()).toBeUndefined();
    expect(tick(912)).toBe(next);
    expect(playback.takeHits()).toEqual([{ userId: "foe", amount: -40 }]);
  });

  it("waits for a late-loaded bow to release and recover, even across a slow flight", () => {
    const playback = createCombatPlayback(battle(1));
    const action = { ...cue("draw"), animation: "shoot" };
    const next = battle(2, {
      usersState: [fighter(60, action)],
      groundEffects: [
        {
          id: "arrow",
          type: "visual",
          creatorId: "foe",
          longitude: 7,
          latitude: 0,
          projectileAnimation: "art",
        },
      ] as ReturnedBattle["groundEffects"],
      playback: [
        {
          ...step(2, [{ userId: "foe", curHealth: 60, spriteAction: action }]),
          addedEffectIds: ["arrow"],
          hits: [{ userId: "foe", amount: -40 }],
        },
      ],
    });
    playback.receive(next);
    const releases: [string, string, number][] = [];
    const tick = (now: number) =>
      playback.tick({
        ...idle,
        now,
        cue: () => Math.max(0, (now - 2000) / 5520),
        contact: (actor, id, now, allowEquipmentFlight) => {
          expect(allowEquipmentFlight).toBe(false);
          releases.push([actor, id, now]);
          return undefined;
        },
        timing: (actor, id) => {
          expect([actor, id]).toEqual(["foe", "draw"]);
          return now < 2000
            ? undefined
            : { startedAt: 2000, durationMs: 5520, impact: 3320 / 5520 };
        },
        projectilesArrived: () => now >= 6770,
      });
    const windup = tick(0);
    for (const now of [100, 2000, 2016, 3000, 4000, 5319])
      expect(tick(now)).toBe(windup);
    expect(releases).toEqual([]);
    const flight = tick(5350);
    expect(flight.groundEffects[0]?.projectileOnly).toBe(true);
    expect(tick(6769)).toBe(flight);
    expect(playback.takeHits()).toBeUndefined();
    expect(tick(6770)).toBe(next);
    expect(playback.takeHits()).toEqual([{ userId: "foe", amount: -40 }]);
    tick(7519);
    expect(playback.isPlaying()).toBe(true);
    tick(7520);
    expect(releases).toEqual([["foe", "draw", 5350]]);
    expect(playback.isPlaying()).toBe(false);
    expect(playback.takeHits()).toBeUndefined();
  });

  it("bounds a stalled clock and ignores invalid or stale timings", () => {
    for (const [startedAt, durationMs, limit] of [
      [0, 5500, 5750],
      [3000, 8000, 9000],
      [-1, 5500, 4000],
      [0, Infinity, 4000],
      [0, NaN, 4000],
      [4000, 5500, 4000],
    ] as const) {
      const playback = createCombatPlayback(battle(1));
      const next = battle(2, { usersState: [fighter(40, cue("a"))] });
      playback.receive(next);
      const tick = (now: number) =>
        playback.tick({
          ...idle,
          now,
          cue: () => 0,
          timing: () => ({ startedAt, durationMs, impact: 0.6 }),
        });
      tick(0);
      tick(Math.max(1, Math.min(3000, startedAt)));
      tick(limit - 1);
      expect(playback.isPlaying()).toBe(true);
      expect(tick(limit)).toBe(next);
      expect(playback.isPlaying()).toBe(false);
    }
  });

  it("lands a long authored clip's hit promptly, then lets the clip finish", () => {
    const playback = createCombatPlayback(battle(1));
    const next = battle(2, { usersState: [fighter(40, cue("a"))] });
    next.playback = [
      step(1, [{ userId: "foe", curHealth: 40, spriteAction: cue("a") }]),
    ];
    playback.receive(next);
    playback.tick({ ...idle, now: 0, cue: () => 0 });
    expect(
      playback.tick({ ...idle, now: 100, cue: () => 0.05 }).usersState[0]?.curHealth,
    ).toBe(100);
    expect(
      playback.tick({ ...idle, now: 849, cue: () => 0.3 }).usersState[0]?.curHealth,
    ).toBe(100);
    expect(
      playback.tick({ ...idle, now: 850, cue: () => 0.31 }).usersState[0]?.curHealth,
    ).toBe(40);
    expect(playback.isPlaying()).toBe(true);
    playback.tick({ ...idle, now: 1000, cue: () => 0.8 });
    expect(playback.isPlaying()).toBe(true);
    const finished: string[][] = [];
    playback.tick({ ...idle, now: 1300, finishCue: (...ids) => finished.push(ids) });
    expect(finished).toEqual([["foe", "a"]]);
    expect(playback.isPlaying()).toBe(false);
  });

  it("releases an action whose artwork never reports back", () => {
    const playback = createCombatPlayback(battle(1));
    const next = battle(2, { usersState: [fighter(40, cue("a"))] });
    next.playback = [
      step(1, [{ userId: "foe", curHealth: 40, spriteAction: cue("a") }]),
    ];
    playback.receive(next);
    playback.tick({ ...idle, now: 0, cue: () => 0 });
    const expired: string[][] = [];
    const finishCue = (...ids: string[]) => expired.push(ids);
    playback.tick({ ...idle, now: 3999, cue: () => 0, finishCue });
    expect(expired).toEqual([]);
    expect(playback.tick({ ...idle, now: 4000, cue: () => 0, finishCue })).toBe(next);
    playback.tick({ ...idle, now: 4050, finishCue });
    expect(expired).toEqual([["foe", "a"]]);
    expect(playback.isPlaying()).toBe(false);
  });

  it("drops the oldest actions from a long backlog", () => {
    const playback = createCombatPlayback(battle(1));
    const next = battle(21);
    next.playback = Array.from({ length: 20 }, (_, index) => step(index + 1));
    playback.receive(next);
    const seen = new Set<number>();
    for (let now = 0; now < 100; now++) {
      playback.tick({ ...idle, now });
      const version = playback.logVersion();
      if (version !== undefined) seen.add(version);
    }
    expect(seen.size).toBeLessThanOrEqual(8);
    expect(seen.has(20)).toBe(true);
    expect(playback.presented()).toBe(next);
  });

  it("hands the scene each landed strike's logged lines once", () => {
    const playback = createCombatPlayback(battle(1));
    const next = battle(2, { usersState: [fighter(20, cue("a"))] });
    next.playback = [
      {
        ...step(1, [{ userId: "foe", curHealth: 20, spriteAction: cue("a") }]),
        hits: [
          { userId: "foe", amount: -550 },
          { userId: "foe", amount: -250 },
        ],
      },
    ];
    playback.receive(next);
    playback.tick({ ...idle, now: 0, cue: () => 0 });
    // The windup lands nothing, so the scene measures it by its net change.
    expect(playback.takeHits()).toBeUndefined();
    playback.tick({ ...idle, now: 10, cue: () => 0.6 });
    expect(playback.takeHits()).toEqual([
      { userId: "foe", amount: -550 },
      { userId: "foe", amount: -250 },
    ]);
    expect(playback.takeHits()).toBeUndefined();
  });

  it("falls back to net change when a skip leaves lines unlanded", () => {
    const playback = createCombatPlayback(battle(1));
    const next = battle(2, { usersState: [fighter(40, cue("a"))] });
    next.playback = [
      {
        ...step(1, [{ userId: "foe", spriteAction: cue("a") }]),
        hits: [{ userId: "foe", amount: -60 }],
      },
    ];
    playback.receive(next);
    playback.tick({ ...idle, now: 0, cue: () => 0 });
    playback.takeHits();
    playback.tick({ ...idle, now: 1, instant: true });
    expect(playback.takeHits()).toBeUndefined();
  });

  it("leaves steps without lines to the net change", () => {
    const playback = createCombatPlayback(battle(1));
    const next = battle(2, { usersState: [fighter(40)] });
    next.playback = [step(1, [{ userId: "foe", curHealth: 40 }])];
    playback.receive(next);
    playback.tick({ ...idle, now: 0 });
    expect(playback.takeHits()).toBeUndefined();
  });
});

it("lands the recorded overkill once at impact and discards it on a seek", () => {
  const first = battle(1, { usersState: [fighter(1)] });
  const result = battle(2, { usersState: [fighter(0, cue("final"))] });
  const hits = [{ userId: "foe", amount: -4 }];
  const player = createCombatPlayback(first);
  player.receive(result, hits);
  player.tick({ ...idle, now: 0 });
  expect(player.takeHits()).toBeUndefined();
  player.tick({ ...idle, now: 500 });
  expect(player.takeHits()).toEqual(hits);
  player.tick({ ...idle, now: 800 });
  expect(player.takeHits()).toBeUndefined();
  player.receive(first);
  player.receive(result, hits);
  player.tick({ ...idle, now: 900, instant: true });
  expect(player.takeHits()).toBeUndefined();
});

it("shows logged health changes without a strike cue once", () => {
  const player = createCombatPlayback(battle(1));
  const hits = [
    { userId: "foe", amount: -7 },
    { userId: "foe", amount: 5 },
  ];
  player.receive(battle(2, { usersState: [fighter(98)] }), hits);
  player.tick({ ...idle, now: 10 });
  expect(player.takeHits()).toEqual(hits);
  player.receive(battle(2, { usersState: [fighter(98)] }), hits);
  expect(player.takeHits()).toBeUndefined();
});
