import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import * as navigation from "next/navigation";
import type { RouterOutputs } from "@/app/_trpc/client";
import * as client from "@/app/_trpc/client";
import Shrine from "@/app/[shell]/shrine/page";
import {
  MAP_RESERVED_SECTORS,
  VILLAGE_SYNDICATE_ID,
  WAR_ESPIONAGE_TARGET,
} from "@/drizzle/constants";
import * as combatEntry from "@/hooks/combatEntry";
import * as contentBox from "@/layout/ContentBox";
import * as countdown from "@/layout/Countdown";
import * as ramen from "@/layout/RamenShop";
import * as silo from "@/layout/ResourceSilo";
import * as warField from "@/layout/WarFieldActions";
import { defaultWarRules } from "@/validators/war";
import { mockUserContextValue } from "../../setup/userContext";

type SectorData = RouterOutputs["shrine"]["getSectorShrine"];
type ShrineBattle = RouterOutputs["shrine"]["getShrineBattles"][number];
const challenge = vi.fn();
const join = vi.fn();
const leave = vi.fn();
const attack = vi.fn();
let villageId: string | null;
let sideVillageId: string | null;
let sectorNumber: number;
let sectorData: SectorData;
let pollInterval: (query: { state: { data: SectorData } }) => number;
let battles: ShrineBattle[];

beforeEach(() => {
  vi.spyOn(combatEntry, "useCombatEntry").mockReturnValue({
    prepareCombatEntry: vi.fn(),
    loadBattle: vi.fn(),
  });
  vi.clearAllMocks();
  villageId = "neutral";
  sideVillageId = "attacker";
  sectorNumber = 101;
  battles = [];
  sectorData = {
    sectorData: {
      villageId: "defender",
      shrineLevel: 1,
      village: { name: "Defender" },
    },
    isHome: false,
    canDefendHiddenShrine: false,
    warData: [
      {
        id: "war",
        type: "VILLAGE_WAR",
        status: "ACTIVE",
        attackerVillageId: "attacker",
        defenderVillageId: "defender",
        attackerVillage: { name: "Attacker", sector: 100, villageGraphic: "/a.png" },
        defenderVillage: { name: "Defender", sector: 200, villageGraphic: "/b.png" },
        attackerShrineHp: 500,
        attackerShrineMaxHp: 1000,
        defenderShrineHp: 500,
        defenderShrineMaxHp: 1000,
        rules: defaultWarRules,
        objectiveState: {
          attackerEspionage: 100,
          defenderEspionage: 100,
          objectives: [{ sector: 101, villageId: "defender", destroyed: false }],
        },
        warAllies: [],
        warMercenaries: [],
      },
    ],
  } as unknown as SectorData;
  vi.spyOn(navigation, "useRouter").mockReturnValue({ push: vi.fn() } as never);
  vi.spyOn(contentBox, "default").mockImplementation(({ children }) => (
    <div>{children}</div>
  ));
  vi.spyOn(ramen, "default").mockReturnValue(null);
  vi.spyOn(silo, "ResourceSilo").mockReturnValue(<div>Resource Silo panel</div>);
  vi.spyOn(warField, "WarFieldActions").mockReturnValue(null);
  vi.spyOn(countdown, "default").mockReturnValue(null);
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({}),
    combat: { startShrineBattle: { useMutation: () => ({ mutate: attack }) } },
    raids: { getAvailableRaids: { useQuery: () => ({ data: { raids: [] } }) } },
    shrine: {
      getSectorShrine: {
        useQuery: (
          _input: unknown,
          options: { refetchInterval: typeof pollInterval },
        ) => {
          pollInterval = options.refetchInterval;
          return { data: sectorData };
        },
      },
      getUserQueuedShrineBattle: {
        useQuery: () => ({
          data: battles.some((b) => b.queue.some((q) => q.userId === "viewer"))
            ? { battleId: "party", sector: sectorNumber }
            : null,
        }),
      },
      getShrineBattles: { useQuery: () => ({ data: battles }) },
      challengeShrine: { useMutation: () => ({ mutate: challenge }) },
      joinShrineBattle: { useMutation: () => ({ mutate: join }) },
      leaveShrineBattle: { useMutation: () => ({ mutate: leave }) },
      initiateShrineBattle: { useMutation: () => ({ mutate: vi.fn() }) },
    },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const mount = (status: "AWAKE" | "QUEUED" = "AWAKE") => {
  // The viewer's village and sector are set per test, so serve them at mount.
  mockUserContextValue({
    data: { userId: "viewer", villageId, sector: sectorNumber, status },
  });
  const war = sectorData.warData![0]!;
  war.warMercenaries = sideVillageId
    ? [
        { userId: "viewer", sideVillageId } as NonNullable<
          typeof war.warMercenaries
        >[number],
      ]
    : [];
  return render(<Shrine />);
};

const queuedBattle = (viewerSide: ShrineBattle["viewerSide"]) => {
  battles = [
    {
      id: "party",
      createdAt: new Date(),
      queue: [],
      viewerSide,
    } as unknown as ShrineBattle,
  ];
};

describe("shrine page war affiliation", () => {
  for (const affiliation of ["neutral", VILLAGE_SYNDICATE_ID, null]) {
    for (const side of ["attacker", "defender"] as const) {
      it(`lets a hired ${affiliation} player join the ${side} party`, () => {
        villageId = affiliation;
        sideVillageId = side;
        queuedBattle(side === "attacker" ? "ATTACKER" : "DEFENDER");
        const view = mount();
        expect(Boolean(view.queryByText("No village found"))).toBe(false);
        fireEvent.click(
          view.getByRole("button", {
            name: side === "attacker" ? "Join Attack" : "Defend",
          }),
        );
        expect(join).toHaveBeenCalledWith({
          shrineBattleId: "party",
          side: side === "attacker" ? "ATTACKER" : "DEFENDER",
        });
        expect(
          Boolean(view.queryByRole("button", { name: "Create Shrine Attack Party" })),
        ).toBe(side === "attacker");
      });
    }
  }

  const worldWarShrine = (side: string, espionage: number, destroyed = false) => {
    villageId = side;
    sideVillageId = null;
    sectorData.sectorData = undefined;
    Object.assign(sectorData.warData![0]!, {
      type: "WORLD_WAR",
      combatStartedAt: new Date(Date.now() - 3_600_000),
      participants: ["attacker", "defender"].map((id) => ({
        villageId: id,
        warHealth: 100,
        espionage,
      })),
      warObjectives: [
        {
          villageId: "defender",
          sector: sectorNumber,
          hp: destroyed ? 0 : 100,
          maxHp: 100,
          destroyed,
          isTemporary: true,
        },
      ],
    });
  };

  it("polls quickly for a village at war but only at local objectives in a World War", () => {
    const ownedSector = sectorData.sectorData;
    mount();
    const interval = () => pollInterval({ state: { data: sectorData } });
    expect(interval()).toBe(10_000);

    worldWarShrine("attacker", WAR_ESPIONAGE_TARGET);
    expect(interval()).toBe(10_000);
    sectorData.warData![0]!.warObjectives = [];
    sectorData.sectorData = ownedSector;
    expect(interval()).toBe(30_000);
  });

  it.each(["attacker", "defender"])("checks World War espionage for the %s", (side) => {
    worldWarShrine(side, 0);
    queuedBattle(side === "attacker" ? "ATTACKER" : "DEFENDER");
    const view = mount();
    expect(view.queryByRole("button", { name: "Attack shrine" })).toBeNull();
    expect(
      !!view.queryByText(new RegExp(`needs ${WAR_ESPIONAGE_TARGET} espionage`)),
    ).toBe(side === "attacker");
    fireEvent.mouseDown(view.getByRole("tab", { name: "Team Battle" }), { button: 0 });
    expect(
      view.queryByRole("button", { name: "Create Shrine Attack Party" }),
    ).toBeNull();
    expect(view.queryByRole("button", { name: "Join Attack" })).toBeNull();
    expect(!!view.queryByRole("button", { name: "Defend" })).toBe(side === "defender");
  });

  it.each(["attacker", "defender"])(
    "keeps the %s out of an existing lobby at a destroyed World War shrine",
    (side) => {
      worldWarShrine(side, WAR_ESPIONAGE_TARGET, true);
      queuedBattle(side === "attacker" ? "ATTACKER" : "DEFENDER");
      const view = mount();
      fireEvent.mouseDown(view.getByRole("tab", { name: "Team Battle" }), {
        button: 0,
      });
      expect(view.getByText(/shrine has been destroyed/)).toBeDefined();
      expect(
        view.queryByRole("button", { name: /Defend|Join Attack|Create Shrine/ }),
      ).toBeNull();
      expect(view.queryByText(/You can join as a defender/)).toBeNull();
    },
  );

  it.each(["attacker", "defender", "hidden defender"])(
    "lets the queued %s leave a destroyed World War shrine",
    (side) => {
      const hidden = side === "hidden defender";
      worldWarShrine(
        hidden ? "defender" : side,
        hidden ? 0 : WAR_ESPIONAGE_TARGET,
        true,
      );
      if (hidden) sectorData.warData![0]!.warObjectives = [];
      queuedBattle(side === "attacker" ? "ATTACKER" : null);
      battles[0]!.queue.push({
        userId: "viewer",
        side: side === "attacker" ? "ATTACKER" : "DEFENDER",
        user: { username: "Viewer", rank: "JONIN", level: 20, avatar: null, villageId },
      } as ShrineBattle["queue"][number]);
      const view = mount("QUEUED");
      fireEvent.mouseDown(view.getByRole("tab", { name: "Team Battle" }), {
        button: 0,
      });
      expect(view.queryByRole("button", { name: /Start Battle/ })).toBeNull();
      if (hidden) expect(view.queryByText(/World War Shrine/)).toBeNull();
      fireEvent.click(view.getByRole("button", { name: "Leave" }));
      expect(leave).toHaveBeenCalledWith({ shrineBattleId: "party" });
    },
  );

  it("lets ordinary members defend a masked temporary World War shrine", () => {
    villageId = "defender";
    sideVillageId = null;
    sectorData.sectorData = undefined;
    Object.assign(sectorData.warData![0]!, {
      type: "WORLD_WAR",
      combatStartedAt: new Date(Date.now() - 3_600_000),
      participants: ["attacker", "defender"].map((id) => ({
        villageId: id,
        warHealth: 100,
        espionage: id === "attacker" ? WAR_ESPIONAGE_TARGET : 0,
      })),
      objectiveState: null,
      warObjectives: [],
    });
    const view = mount();
    expect(view.queryByRole("tab", { name: "Team Battle" })).toBeNull();
    queuedBattle("DEFENDER");
    sectorData.canDefendHiddenShrine = true;
    view.rerender(<Shrine />);
    expect(view.getByRole("tab", { name: "Team Battle" })).toBeDefined();
    expect(view.queryByText(/World War Shrine/)).toBeNull();
    expect(view.queryByRole("button", { name: /attack/i })).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Defend" }));
    expect(join).toHaveBeenCalledWith({ shrineBattleId: "party", side: "DEFENDER" });

    fireEvent.mouseDown(view.getByRole("tab", { name: "Sector Info" }), { button: 0 });
    expect(view.getByText(/Team Battle to defend/)).toBeDefined();
    expect(view.queryByText(/claim the sector/)).toBeNull();
    expect(view.queryByText(/World War Shrine/)).toBeNull();
  });

  it("lets a hired attacker create a shrine party", () => {
    const view = mount();
    fireEvent.click(view.getByRole("button", { name: "Create Shrine Attack Party" }));
    expect(challenge).toHaveBeenCalledWith({ sectorNumber: 101 });
  });

  describe("on a reserved sector", () => {
    const reserved = MAP_RESERVED_SECTORS[0]!;
    const objectiveOn = (sector: number) => {
      sectorNumber = reserved;
      const war = sectorData.warData![0]!;
      Object.assign(war, {
        attackerWarHealth: 100,
        defenderWarHealth: 100,
        combatStartedAt: new Date(Date.now() - 3600000),
      });
      war.objectiveState!.objectives = [
        { sector, villageId: "defender", destroyed: false },
      ] as NonNullable<typeof war.objectiveState>["objectives"];
    };

    it("opens an enemy objective to attackers", () => {
      objectiveOn(reserved);
      const view = mount();
      fireEvent.click(view.getByRole("button", { name: "Create Shrine Attack Party" }));
      expect(challenge).toHaveBeenCalledWith({ sectorNumber: reserved });
      expect(view.queryByText("This sector is reserved and cannot be attacked.")).toBe(
        null,
      );
    });

    it("stays protected outside an objective", () => {
      objectiveOn(101);
      const view = mount();
      expect(view.queryByRole("button", { name: "Create Shrine Attack Party" })).toBe(
        null,
      );
      expect(
        view.queryAllByText("This sector is reserved and cannot be attacked.").length,
      ).toBeGreaterThan(0);
    });
  });

  it.each(["attacker", "defender"])("preserves native %s party controls", (side) => {
    villageId = side;
    sideVillageId = null;
    queuedBattle(side === "attacker" ? "ATTACKER" : "DEFENDER");
    const view = mount();
    fireEvent.click(
      view.getByRole("button", {
        name: side === "attacker" ? "Join Attack" : "Defend",
      }),
    );
    expect(join).toHaveBeenCalledWith({
      shrineBattleId: "party",
      side: side === "attacker" ? "ATTACKER" : "DEFENDER",
    });
  });

  it.each(["attacker", "defender"])("preserves an ally's %s party controls", (side) => {
    sideVillageId = null;
    sectorData.warData![0]!.warAllies = [
      { villageId: "neutral", supportVillageId: side } as NonNullable<
        NonNullable<SectorData["warData"]>[number]["warAllies"]
      >[number],
    ];
    queuedBattle(side === "attacker" ? "ATTACKER" : "DEFENDER");
    const view = mount();
    fireEvent.click(
      view.getByRole("button", {
        name: side === "attacker" ? "Join Attack" : "Defend",
      }),
    );
    expect(join).toHaveBeenCalledWith({
      shrineBattleId: "party",
      side: side === "attacker" ? "ATTACKER" : "DEFENDER",
    });
    expect(
      Boolean(view.queryByRole("button", { name: "Create Shrine Attack Party" })),
    ).toBe(side === "attacker");
  });

  it.each(["neutral", VILLAGE_SYNDICATE_ID, null])(
    "keeps unhired %s players out of war parties",
    (affiliation) => {
      villageId = affiliation;
      sideVillageId = null;
      queuedBattle("ATTACKER");
      const view = mount();
      expect(Boolean(view.queryByRole("tab", { name: "Team Battle" }))).toBe(false);
      expect(Boolean(view.queryByRole("button", { name: "Join Attack" }))).toBe(false);
    },
  );

  it.each(["attacker", "defender"])(
    "uses the hired %s side in village home shrine controls",
    (side) => {
      sideVillageId = side;
      villageId = null;
      sectorNumber = side === "attacker" ? 200 : 100;
      sectorData.isHome = true;
      sectorData.sectorData!.villageId = side === "attacker" ? "defender" : "attacker";
      queuedBattle("ATTACKER");
      const view = mount();
      fireEvent.click(view.getByRole("button", { name: "Attack shrine" }));
      expect(attack).toHaveBeenCalledWith({ sector: sectorNumber });
      fireEvent.mouseDown(view.getByRole("tab", { name: "Team Battle" }), {
        button: 0,
        ctrlKey: false,
      });
      expect(view.queryByRole("button", { name: "Attack shrine" })).toBeNull();
      expect(
        view.queryAllByText(/Form a team to attack this shrine together!/),
      ).toHaveLength(side === "attacker" ? 1 : 0);
      fireEvent.click(view.getByRole("button", { name: "Create Shrine Attack Party" }));
      expect(challenge).toHaveBeenCalledWith({ sectorNumber });
    },
  );
  it.each(["attacker", "defender"])(
    "lets a hired %s defend their damaged home shrine",
    (side) => {
      sideVillageId = side;
      villageId = null;
      sectorNumber = side === "attacker" ? 100 : 200;
      sectorData.isHome = true;
      sectorData.sectorData!.villageId = side;
      queuedBattle("DEFENDER");
      const view = mount();
      fireEvent.click(view.getByRole("button", { name: "Defend shrine" }));
      expect(attack).toHaveBeenCalledWith({ sector: sectorNumber });
      fireEvent.mouseDown(view.getByRole("tab", { name: "Team Battle" }), {
        button: 0,
        ctrlKey: false,
      });
      fireEvent.click(view.getByRole("button", { name: "Defend" }));
      expect(join).toHaveBeenCalledWith({ shrineBattleId: "party", side: "DEFENDER" });
      expect(
        Boolean(view.queryByRole("button", { name: "Create Shrine Attack Party" })),
      ).toBe(false);
    },
  );
});

describe("War-Torn shrine resource silo", () => {
  it("shows the silo on the ordinary shrine path only in sector 335", () => {
    sectorNumber = 335;
    sectorData.warData = [];
    mockUserContextValue({
      data: { userId: "viewer", villageId, sector: sectorNumber, status: "AWAKE" },
    });
    const view = render(<Shrine />);
    expect(view.getByText("Resource Silo panel")).toBeDefined();
    sectorNumber = 334;
    mockUserContextValue({
      data: { userId: "viewer", villageId, sector: sectorNumber, status: "AWAKE" },
    });
    view.rerender(<Shrine />);
    expect(view.queryByText("Resource Silo panel")).toBeNull();
  });
});
