import { afterEach, expect, it } from "bun:test";
import { cleanup, render, within } from "@testing-library/react";
import { HUNTING_REQUIRED_EXP } from "@/drizzle/constants";
import { CombatNotices, CombatRewards, HuntingRewards } from "@/layout/CombatRewards";
import { WIN_TRACKER_TASKS } from "@/libs/combat/settlement";
import type { CombatResult, DroppedItem } from "@/libs/combat/types";
import { quarry } from "@/libs/hunting/quarry";
import type { HuntingReceipt } from "@/validators/hunting";

afterEach(cleanup);

it("reads battle notices in sections: quest progress, war, then equipment", () => {
  const view = render(
    <CombatNotices
      notices={[
        "Kunai has broken and cannot be used until repaired!",
        "Hidden Leaf's shrine captured! Hidden Leaf lost 5 war HP!",
        "The courier <b>staggers</b> and vanishes.",
        "Kunai durability is now 40%. Consider repairing it soon!",
      ]}
    />,
  );
  const sections = view
    .getAllByRole("region")
    .map((section) => [
      section.getAttribute("aria-label"),
      [...section.querySelectorAll("p")].map((line) => line.textContent),
    ]);
  expect(sections).toEqual([
    ["Quest update", ["The courier staggers and vanishes."]],
    ["War update", ["Hidden Leaf's shrine captured! Hidden Leaf lost 5 war HP!"]],
    [
      "Equipment",
      [
        "Kunai has broken and cannot be used until repaired!",
        "Kunai durability is now 40%. Consider repairing it soon!",
      ],
    ],
  ]);
  expect(view.getByText("staggers").tagName).toBe("B");
});

it("shows one copy of a shared outcome when several opponents report it", () => {
  const view = render(
    <CombatNotices notices={["Hold the line.", "Fall back.", "Fall back."]} />,
  );
  const quest = view.getByRole("region", { name: "Quest update" });
  expect([...quest.querySelectorAll("p")].map((line) => line.textContent)).toEqual([
    "Hold the line.",
    "Fall back.",
  ]);
});

it("shows no notice sections for a battle without notices", () => {
  const view = render(<CombatNotices notices={[]} />);
  expect(view.queryAllByRole("region")).toEqual([]);
});

it("preserves ordinary rewards, mastery names, signed territory changes, bounties and loot", () => {
  const result = combatResult({
    experience: 10.125,
    earnedExperience: 20,
    offence: 1,
    defence: 2,
    strength: 3,
    intelligence: 4,
    willpower: 5,
    speed: 6,
    masteryGains: { ninjutsuMastery: 7, taijutsuMastery: 0 },
    villagePrestige: 8,
    villageTokens: -9,
    clanPoints: 10,
    money: 11,
    seichiSilver: 12,
    lpDiff: 13,
    pvpExperience: 14,
    weeklyPvpKills: 2,
    warHealthInfo: { Akikaze: 15, Hyorin: -16, Unchanged: 0 },
    shrineInfo: { 724: -17, 723: 0 },
    villageWarShrineDisplay: { Siege: 18 },
    bountiesClaimed: [{ bountyId: "bounty", hunterId: "hero", amountRyo: 19 }],
    droppedItems: [
      {
        itemId: "loot",
        name: "Boar hide",
        userItemId: "looted-row",
        fromUserId: "foe",
      },
    ],
  });
  const view = render(
    <CombatRewards result={result} isOutlaw={false} showPvpEnergy={true} />,
  );
  const summary = view.getByRole("region", { name: "Combat rewards" });
  for (const reward of [
    "Experience Points: 10",
    "Unassigned Experience: 20",
    "Offence: 1",
    "Defence: 2",
    "Strength: 3",
    "Intelligence: 4",
    "Willpower: 5",
    "Speed: 6",
    "Ninjutsu Mastery: 7",
    "Village Prestige: 8",
    "Village Tokens: -9",
    "Clan points: 10",
    "Money gained: 11",
    "Seichi Silver: 12",
    "Ranked PvP LP: +13.00",
    "PvP Experience: +14.00",
    "Weekly PvP kills: +2",
    "Akikaze War HP: +15.00",
    "Hyorin War HP: -16.00",
    "Shrine HP in sector 724: -17.00",
    "War Shrine HP (Siege): +18.00",
    "Bounty claimed: 19 Ryo",
    "Looted:",
    "Boar hide",
    "PvP Energy reward: 0",
  ])
    expect(summary.textContent).toContain(reward);
  for (const hidden of [
    "Taijutsu Mastery",
    "Unchanged",
    "sector 723",
    "Quest Energy",
    "No battle rewards",
  ])
    expect(summary.textContent).not.toContain(hidden);
});

it("keeps small stat gains readable instead of rounding them to zero", () => {
  const view = render(
    <CombatRewards
      result={combatResult({ offence: 0.04, defence: 0.4 })}
      isOutlaw={false}
      showPvpEnergy={false}
    />,
  );
  const text = view.getByRole("region", { name: "Combat rewards" }).textContent;
  expect(text).toContain("Offence: 0.04");
  expect(text).toContain("Defence: 0.4");
});

it("preserves losses and outlaw notoriety while hiding nonpositive stat gains", () => {
  const view = render(
    <CombatRewards
      result={combatResult({
        outcome: "Lost",
        money: -25,
        villagePrestige: -2,
        lpDiff: -3,
        experience: -4,
        masteryGains: { ninjutsuMastery: -5 },
      })}
      isOutlaw={true}
      showPvpEnergy={false}
    />,
  );
  const text = view.getByRole("region", { name: "Combat rewards" }).textContent;
  for (const reward of ["Money lost: -25", "Notoriety: -2", "Ranked PvP LP: -3.00"])
    expect(text).toContain(reward);
  for (const hidden of [
    "Experience Points",
    "Ninjutsu Mastery",
    "Village Prestige",
    "PvP Energy",
  ])
    expect(text).not.toContain(hidden);
});

it("keeps the PvP Energy explanation tied to the eligible battle", () => {
  const result = combatResult({ energyReward: 8 });
  const view = render(
    <CombatRewards result={result} isOutlaw={false} showPvpEnergy={true} />,
  );
  expect(view.container.textContent).toContain(
    "PvP Energy reward: 8 (restored up to capacity)",
  );
  view.rerender(
    <CombatRewards result={result} isOutlaw={false} showPvpEnergy={false} />,
  );
  expect(view.container.textContent).toContain("No battle rewards.");
  expect(view.container.textContent).not.toContain("Energy");
});

it("explains weekly kills that do not advance PvP kill quests", () => {
  const note = "not for PvP kill quests or village missions";
  const result = combatResult({ pvpExperience: 3, weeklyPvpKills: 1 });
  const view = render(
    <CombatRewards result={result} isOutlaw={false} showPvpEnergy={false} />,
  );
  expect(view.container.textContent).toContain("Weekly PvP kills: +1");
  expect(view.container.textContent).not.toContain(note);
  view.rerender(
    <CombatRewards
      result={result}
      isOutlaw={false}
      showPvpEnergy={false}
      countsForPvpKillQuests={false}
    />,
  );
  expect(view.container.textContent).toContain("Weekly PvP kills: +1");
  expect(view.container.textContent).toContain(note);
  view.rerender(
    <CombatRewards
      result={{ ...result, weeklyPvpKills: 0 }}
      isOutlaw={false}
      showPvpEnergy={false}
      countsForPvpKillQuests={false}
    />,
  );
  expect(view.container.textContent).not.toContain(note);
});

it("advances PvP kill quests only from open-world combat wins", () => {
  expect(WIN_TRACKER_TASKS.COMBAT).toBe("pvp_kills");
  for (const battleType of ["VILLAGE_PROTECTOR", "SHRINE_WAR", "RANKED_PVP"] as const)
    expect(WIN_TRACKER_TASKS[battleType]).toBeUndefined();
});

it("renders a persisted hunting receipt once and retains additional combat rewards", () => {
  const receipt = huntingReceipt();
  const result = combatResult({ hunting: receipt });
  const view = render(
    <>
      <HuntingRewards receipt={receipt} />
      <CombatRewards result={result} isOutlaw={false} showPvpEnergy={false} />
    </>,
  );
  const summary = view.getByRole("region", { name: "Hunting result" });
  expect(summary.textContent).toContain("Victory Settled · Forest Boar Hunt");
  expect(tileTexts(within(summary).getByRole("list", { name: "Materials:" }))).toEqual([
    "Boar hide ×2",
    "Bonus Boar tusk",
  ]);
  expect(summary.textContent).toContain("+250 hunting experience");
  expect(summary.textContent).toContain("1 successful hunt remaining");
  expect(view.queryByRole("region", { name: "Combat rewards" })).toBeNull();
  view.rerender(
    <>
      <HuntingRewards receipt={receipt} />
      <CombatRewards
        result={{ ...result, money: 5 }}
        isOutlaw={false}
        showPvpEnergy={false}
      />
    </>,
  );
  expect(view.getByRole("region", { name: "Combat rewards" }).textContent).toContain(
    "Money gained: 5",
  );
});

it("gives each native harvest a single material identity", () => {
  const materials = quarry.map((q) => q.harvest.itemId);
  expect(new Set(materials).size).toBe(materials.length);
});

it("describes only the first credited native material without changing the receipt", () => {
  const receipt = huntingReceipt();
  const ferret = quarry[0].harvest;
  const steel = quarry[1].harvest;
  const pelt = {
    itemId: ferret.itemId,
    name: "Rust Ferret Pelt",
    quantity: 3,
    bonus: true,
  };
  const shard = {
    itemId: steel.itemId,
    name: "Shard of Willful Steel",
    quantity: 2,
    bonus: false,
  };
  const show = (
    materials: HuntingReceipt["materials"],
    outcome: HuntingReceipt["outcome"] = "Won",
  ) => <HuntingRewards receipt={{ ...receipt, outcome, materials }} />;
  const view = render(show([{ ...pelt, itemId: "other" }]));
  expect(view.queryByText(ferret.line)).toBeNull();
  view.rerender(show([{ ...pelt, quantity: 0 }]));
  expect(view.queryByText(ferret.line)).toBeNull();
  view.rerender(show([...receipt.materials, pelt, shard]));
  expect(view.getAllByText(ferret.line)).toHaveLength(1);
  expect(view.queryByText(steel.line)).toBeNull();
  expect(view.container.textContent).toContain("Bonus Rust Ferret Pelt ×3");
  expect(view.container.textContent).toContain("Shard of Willful Steel ×2");
  view.rerender(show([shard]));
  expect(view.getByText(steel.line)).toBeDefined();
  expect(view.queryByText(ferret.line)).toBeNull();
  for (const outcome of ["Fled", "Draw", "Lost"] as const) {
    view.rerender(show([pelt], outcome));
    expect(view.queryByText(ferret.line)).toBeNull();
  }
  view.rerender(show([]));
  expect(view.queryByText(ferret.line)).toBeNull();
});

it.each(["C RANK", "B RANK", "A RANK", "S RANK"] as const)(
  "points to Achievements only at the battle that earns %s",
  (rank) => {
    const totalExperience = HUNTING_REQUIRED_EXP[rank];
    const receipt = { ...huntingReceipt(), totalExperience, remaining: 9 };
    const view = render(<HuntingRewards receipt={receipt} inBattleResult />);
    expect(view.getAllByText(/Profile → Achievements/)).toHaveLength(1);
    expect(view.container.textContent).toContain("9 successful hunts remaining");
    view.rerender(<HuntingRewards receipt={receipt} />);
    expect(view.queryByText(/Profile → Achievements/)).toBeNull();
    view.rerender(
      <HuntingRewards
        receipt={{ ...receipt, totalExperience: totalExperience + receipt.experience }}
        inBattleResult
      />,
    );
    expect(view.queryByText(/Profile → Achievements/)).toBeNull();
  },
);

it.each(["Lost", "Fled", "Draw"] as const)(
  "retains hunting recovery guidance for %s",
  (outcome) => {
    const view = render(
      <HuntingRewards receipt={{ ...huntingReceipt(), outcome }} inBattleResult />,
    );
    expect(view.container.textContent).toContain(`${outcome} · Forest Boar Hunt`);
    expect(view.container.textContent).toContain(
      "No completion rewards. Your hunt allowance and preparation are preserved;",
    );
    expect(view.queryByRole("list")).toBeNull();
    expect(view.container.textContent).not.toContain("Guaranteed");
    expect(view.queryByText(/Profile → Achievements/)).toBeNull();
  },
);

it("shows the final-hunt cooldown and handles a receipt without material drops", () => {
  const view = render(
    <HuntingRewards
      receipt={{
        ...huntingReceipt(),
        materials: [],
        remaining: 0,
        cooldownUntil: "2026-10-18T10:30:00.000Z",
      }}
    />,
  );
  expect(view.queryByRole("list")).toBeNull();
  expect(view.container.textContent).toContain("0 successful hunts remaining");
  expect(view.container.textContent).toContain("Contract cooldown until");
  expect(view.container.textContent).toContain("+250 hunting experience");
});

it("groups equal drops without a query provider", () => {
  const view = renderLoot(["hide", "kunai", "hide", "hide"]);
  const loot = view.getByRole("list", { name: "Looted:" });
  expect(tileTexts(loot)).toEqual(["hide name ×3", "kunai name"]);
});

it("shows a drop's picture on its rarity edge without repeating its name", () => {
  const view = renderLoot(["hide"], { image: "/hide.webp", rarity: "EPIC" });
  const tile = view.getByRole("listitem");
  expect(tile.querySelector('img[src*="hide.webp"]')).toBeTruthy();
  expect([...tile.querySelectorAll("img")].every((img) => img.alt === "")).toBe(true);
  expect(tile.querySelector(".border-violet-500")).toBeTruthy();
  expect(tile.textContent?.trim()).toBe("hide name");
});

it.each([
  { id: "legacy", art: undefined },
  { id: "blank", art: { image: "", rarity: "EPIC" } },
] as const)("keeps the name and a neutral parcel for $id art", ({ id, art }) => {
  const tile = renderLoot([id], art).getByRole("listitem");
  expect(tile.querySelector("img")).toBeNull();
  expect(tile.querySelector("svg")).toBeTruthy();
  expect(tile.querySelector(".border-border")).toBeTruthy();
  expect(tile.querySelector(".animate-pulse")).toBeNull();
  expect(tile.textContent?.trim()).toBe(`${id} name`);
});

it("adds up equal materials but keeps a bonus find apart from the guaranteed ones", () => {
  const hide = { itemId: "hide", name: "Boar hide" };
  const view = render(
    <HuntingRewards
      materialArt={{ hide: { image: "/hide.webp", rarity: "EPIC" } }}
      receipt={{
        ...huntingReceipt(),
        materials: [
          { ...hide, quantity: 2, bonus: false },
          { ...hide, quantity: 1, bonus: true },
          { ...hide, quantity: 3, bonus: false },
          { itemId: "relic", name: "", quantity: 1, bonus: false },
        ],
      }}
    />,
  );
  expect(view.container.querySelectorAll('img[src*="hide.webp"]')).toHaveLength(2);
  expect(tileTexts(view.getByRole("list"))).toEqual([
    "Boar hide ×5",
    "Bonus Boar hide",
    "Unknown item",
  ]);
});

/** Tiles as read aloud, in order. */
const tileTexts = (list: HTMLElement) =>
  within(list)
    .getAllByRole("listitem")
    .map((tile) => tile.textContent?.trim());

const renderLoot = (itemIds: string[], art?: DroppedItem["art"]) =>
  render(
    <CombatRewards
      result={combatResult({
        droppedItems: itemIds.map((itemId, index) => ({
          itemId,
          name: `${itemId} name`,
          art,
          userItemId: `row-${index}`,
          fromUserId: "foe",
        })),
      })}
      isOutlaw={false}
      showPvpEnergy={false}
    />,
  );

/** Explicit settled-result fixture keeps display coverage independent of combat calculations. */
function combatResult(overrides: Partial<CombatResult> = {}): CombatResult {
  return {
    outcome: "Won",
    didWin: 1,
    eloDiff: 0,
    lpDiff: 0,
    experience: 0,
    earnedExperience: 0,
    pvpStreak: 0,
    curHealth: 100,
    curStamina: 100,
    curChakra: 100,
    strength: 0,
    intelligence: 0,
    willpower: 0,
    speed: 0,
    money: 0,
    seichiSilver: 0,
    offence: 0,
    defence: 0,
    villagePrestige: 0,
    friendsLeft: 0,
    targetsLeft: 0,
    villageTokens: 0,
    anbuPoints: 0,
    warHealthChange: 0,
    shrineChangeHp: 0,
    warHealthInfo: {},
    shrineInfo: {},
    villageWarShrineInfo: {},
    villageWarShrineDisplay: {},
    clanPoints: 0,
    notifications: [],
    bountiesClaimed: [],
    droppedItems: [],
    ...overrides,
  };
}

/** A committed receipt can be rendered after battle or after refreshing the occupation board. */
function huntingReceipt(): HuntingReceipt {
  return {
    battleId: "hunt",
    outcome: "Won",
    contractName: "Forest Boar Hunt",
    experience: 250,
    totalExperience: 5000,
    remaining: 1,
    cooldownUntil: null,
    materials: [
      { itemId: "hide", name: "Boar hide", quantity: 2, bonus: false },
      { itemId: "tusk", name: "Boar tusk", quantity: 1, bonus: true },
    ],
  };
}
