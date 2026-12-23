import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import * as sleep from "@/hooks/sleep";
import * as SectorVillage from "@/hooks/useSectorVillage";
import { StatusLink } from "@/layout/MenuBoxProfile";
import * as userContext from "@/utils/UserContext";

const HOME = { route: "/home", allyAccess: 1 };
const OWN = {
  id: "own",
  sector: 10,
  type: "VILLAGE",
  structures: [HOME],
  relationshipA: [],
  relationshipB: [],
};
const FOREIGN = { ...OWN, id: "foreign", sector: 20 };
const ALLIANCE = { villageIdA: "foreign", villageIdB: "own", status: "ALLY" };

let user: Record<string, unknown>;
let sectorVillage: unknown;

beforeEach(() => {
  user = { sector: 10, isOutlaw: false, villageId: "own", village: OWN };
  sectorVillage = OWN;
  vi.spyOn(sleep, "useSleepToggle").mockReturnValue({
    toggleSleep: vi.fn(),
    isTogglingSleep: false,
  });
  vi.spyOn(userContext, "useUserDataSelector").mockImplementation(
    (select) => ({ data: select(user as never), timeDiff: 0 }) as never,
  );
  vi.spyOn(SectorVillage, "useSectorVillage").mockImplementation(
    () => ({ sectorVillage, isLoading: false }) as never,
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it.each(["AWAKE", "ASLEEP"] as const)(
  "links home beside the sleep toggle while %s in the own village",
  (status) => {
    const view = render(<StatusLink status={status} />);
    const link = view.getByRole("link", { name: "Home" });
    expect(link.getAttribute("href")).toBe("/home");
    expect(view.getByRole("button").nextElementSibling).toBe(link);
  },
);

it.each([
  ["outside every village", undefined],
  ["in a village without a residence", { ...OWN, structures: [] }],
  ["in a neutral village", FOREIGN],
  [
    "in an allied village closed to allies",
    {
      ...FOREIGN,
      structures: [{ ...HOME, allyAccess: 0 }],
      relationshipA: [ALLIANCE],
    },
  ],
])("omits the link %s and keeps the sleep toggle", (_place, village) => {
  sectorVillage = village;
  const view = render(<StatusLink status="AWAKE" />);
  expect(view.queryByRole("link")).toBeNull();
  expect(view.getByRole("button", { name: /Go to sleep/ })).toBeDefined();
});

it.each([
  ["an allied village", { ...FOREIGN, relationshipA: [ALLIANCE] }],
  ["a safe zone", { ...FOREIGN, type: "SAFEZONE" }],
])("links to the residence of %s", (_place, village) => {
  sectorVillage = village;
  const view = render(<StatusLink status="AWAKE" />);
  expect(view.getByRole("link", { name: "Home" })).toBeDefined();
});

it("links outlaws home from any sector, as the residence admits them", () => {
  user = { ...user, isOutlaw: true };
  sectorVillage = undefined;
  const view = render(<StatusLink status="AWAKE" />);
  expect(view.getByRole("link", { name: "Home" })).toBeDefined();
});

it.each(["BATTLE", "HOSPITALIZED", "TRAVEL", "QUEUED"] as const)(
  "omits the link while %s",
  (status) => {
    const view = render(<StatusLink status={status} />);
    expect(view.queryByRole("link", { name: "Home" })).toBeNull();
  },
);
