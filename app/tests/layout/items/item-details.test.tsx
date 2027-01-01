import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import * as client from "@/app/_trpc/client";
import * as contentImage from "@/layout/ContentImage";
import { ItemDetails, ItemHeading } from "@/layout/items/ItemDetails";
import * as UserContext from "@/utils/UserContext";

type DetailsItem = ComponentProps<typeof ItemDetails>["item"];

let carried: unknown[];
let inventoryQuery: ReturnType<typeof vi.fn>;

const damage = (power: number) => ({ type: "damage", power, calculation: "formula" });

const sword = (fields: Record<string, unknown> = {}) =>
  ({
    id: "sword",
    name: "Moon Sword",
    image: null,
    description: "Forged at night.",
    rarity: "EPIC",
    itemType: "WEAPON",
    weaponType: "SWORD",
    slot: "HAND",
    target: "OPPONENT",
    method: "SINGLE",
    battleUsageType: "BOTH",
    range: 2,
    cooldown: 1,
    chakraCost: 0,
    staminaCost: 0,
    healthCost: 0,
    actionCostPerc: 40,
    chakraCostReducePerLvl: 0,
    staminaCostReducePerLvl: 0,
    healthCostReducePerLvl: 0,
    xpToLevel: 0,
    requiredLevel: 1,
    canBeImbued: true,
    maxImbueNumber: 0,
    maxDurability: 80,
    maxEquips: 1,
    stackSize: 1,
    effects: [{ ...damage(20), powerPerLevel: 0.5 }],
    ...fields,
  }) as unknown as DetailsItem;

const worn = (name: string, slot: string, power: number) => ({
  id: name,
  equipped: slot,
  level: 1,
  experience: 0,
  durability: 80,
  imbuements: [],
  item: { ...sword({ effects: [damage(power)] }), name },
});

beforeEach(() => {
  carried = [];
  inventoryQuery = vi.fn((_input: unknown, options: { enabled: boolean }) => ({
    data: options.enabled ? carried : undefined,
  }));
  Object.assign(vi.spyOn(client, "api" as never), {
    bloodline: {
      getAllNames: {
        useQuery: () => ({ data: [{ id: "lava", name: "Lava Release" }] }),
      },
    },
    skillTree: { getAllNames: { useQuery: () => ({ data: [] }) } },
    item: { getUserItemsWithVariants: { useQuery: inventoryQuery } },
  });
  vi.spyOn(UserContext, "useUserDataSelector").mockImplementation(
    (select) =>
      ({ data: select({ preferredDamageElement: "Wind" } as never) }) as never,
  );
  vi.spyOn(contentImage, "default").mockImplementation(({ alt }) => <span>{alt}</span>);
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

const effects = () => screen.getByRole("list", { name: "Effects" }).textContent;

it("tells a shop item's effects, needs and story as new, without reading the inventory", () => {
  render(<ItemDetails item={sword({ bloodlineId: "lava" })} />);
  expect(effects()).toContain("Damage 20.5: Deals damage to target");
  expect(effects()).toContain("+0.5 per level");
  expect(screen.getByText("Lava Release")).toBeTruthy();
  expect(screen.getByText("80 / 80")).toBeTruthy();
  expect(screen.getByText("Forged at night.")).toBeTruthy();
  expect(inventoryQuery.mock.calls.every(([, options]) => !options.enabled)).toBe(true);
});

it("shows a lot at its own level, with its wear, upgrades and imbuements", () => {
  render(
    <ItemDetails
      item={sword({ effects: [{ ...damage(20), powerPerLevel: 0.5, fortifyId: "a" }] })}
      owned={{
        level: 10,
        durability: 15,
        fortification: { a: { type: "damage", level: 2, failures: 0 } },
        imbuements: [
          {
            craftingFinishedAt: null,
            item: {
              name: "Wind Crystal",
              effects: [{ type: "elementaldamage", power: 5 }] as never,
            },
          },
        ],
      }}
    />,
  );
  expect(effects()).toContain("Damage 27:");
  expect(screen.getByText("15 / 80")).toBeTruthy();
  expect(screen.getByText("Fortified damage").nextSibling?.textContent).toBe("+2");
  expect(
    screen.getByRole("list", { name: "Effects of Wind Crystal" }).textContent,
  ).toContain("Yours is Wind");
});

it("lists every upgrade, equal ones that are not in use included", () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const unused = { type: "damage", level: 1, failures: 0 } as const;
  render(
    <ItemDetails item={sword()} owned={{ fortification: { a: unused, b: unused } }} />,
  );
  expect(
    screen.getAllByText("Fortified damage").map((row) => row.nextSibling?.textContent),
  ).toEqual(["+1, not in use", "+1, not in use"]);
  // React reports rows that share a key.
  expect(logged).not.toHaveBeenCalled();
});

it("counts costs at the copy's level, in the details and beside the worn item", () => {
  const costly = { chakraCost: 50, staminaCost: 50, chakraCostReducePerLvl: 10 };
  const reduced = sword({ ...costly, staminaCostReducePerLvl: 10 });
  carried = [worn("Kunai", "HAND_2", 10)];
  render(<ItemDetails item={reduced} owned={{ level: 3 }} isCompared />);
  expect(screen.getByText("Chakra cost").nextSibling?.textContent).toBe("20");
  expect(screen.getByRole("row", { name: /Chakra and stamina/ }).textContent).toContain(
    "20 each",
  );
});

it("marks imbuements that battles skip, without promising their effects", () => {
  const imbuements = [
    {
      craftingFinishedAt: null,
      item: { name: "Wind Crystal", effects: [damage(5)] as never },
    },
  ];
  render(<ItemDetails item={sword({ canBeImbued: false })} owned={{ imbuements }} />);
  expect(screen.getByRole("heading").textContent).toBe(
    "Imbued with Wind Crystal, not in use",
  );
  expect(screen.queryByRole("list", { name: "Effects of Wind Crystal" })).toBeNull();
});

it("names the worn item by the look the player gave it", () => {
  const kunai = worn("Kunai", "HAND_1", 10);
  const variants = [{ id: "gold", name: "Golden Kunai", image: "gold.png" }];
  carried = [{ ...kunai, activeVariantId: "gold", item: { ...kunai.item, variants } }];
  render(<ItemDetails item={sword()} isCompared />);
  expect(
    screen.getByRole("region", { name: "Compared with Golden Kunai" }),
  ).toBeTruthy();
  expect(screen.getByRole("columnheader", { name: "Golden Kunai" })).toBeTruthy();
});

it("compares with one worn hand at a time", () => {
  carried = [worn("Oak Staff", "HAND_1", 30), worn("Kunai", "HAND_2", 10)];
  render(<ItemDetails item={sword()} isCompared />);
  const first = screen.getByRole("region", { name: "Compared with Oak Staff" });
  const cells = within(first)
    .getAllByRole("cell")
    .map((cell) => cell.textContent);
  expect(cells).toContain("▼worse: 20.5");
  expect(cells).toContain("30");
  fireEvent.click(screen.getByRole("button", { name: "Hand 2" }));
  const second = screen.getByRole("region", { name: "Compared with Kunai" });
  expect(second.textContent).toContain("better: 20.5");
});

it("starts with the hand that holds something", () => {
  carried = [worn("Kunai", "HAND_2", 10)];
  render(<ItemDetails item={sword()} isCompared />);
  expect(screen.getByRole("region", { name: "Compared with Kunai" })).toBeTruthy();
});

it("keeps to its own stats while nothing is worn in its place", () => {
  render(<ItemDetails item={sword()} isCompared />);
  expect(screen.queryByRole("table")).toBeNull();
  expect(effects()).toContain("Damage 20.5");
});

it("reads the worn gear afresh each time a comparison opens", async () => {
  // As in the app, where cached data never goes stale by itself.
  const queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  queryClient.setQueryData(["carried"], [worn("Kunai", "HAND_1", 10)]);
  inventoryQuery.mockImplementation((_input: unknown, options: object) =>
    useQuery({ queryKey: ["carried"], queryFn: () => carried, ...options }),
  );
  const details = (isCompared: boolean) => (
    <QueryClientProvider client={queryClient}>
      <ItemDetails item={sword()} isCompared={isCompared} />
    </QueryClientProvider>
  );
  carried = [worn("Evolved Kunai", "HAND_1", 30)];
  const { rerender, unmount } = render(details(true));
  expect(
    await screen.findByRole("region", { name: "Compared with Evolved Kunai" }),
  ).toBeTruthy();
  rerender(details(false));
  carried = [worn("Oak Staff", "HAND_1", 30)];
  rerender(details(true));
  expect(
    await screen.findByRole("region", { name: "Compared with Oak Staff" }),
  ).toBeTruthy();
  unmount();
  queryClient.clear();
});

it("heads a window with name, rarity, kind and level, and no level for consumables", () => {
  const { rerender } = render(<ItemHeading item={sword() as never} level={3} />);
  expect(screen.getByRole("heading", { name: "Moon Sword" })).toBeTruthy();
  expect(screen.getByText("Epic sword")).toBeTruthy();
  expect(screen.getByText("Lv 3")).toBeTruthy();
  rerender(
    <ItemHeading
      item={
        sword({ itemType: "CONSUMABLE", weaponType: "NONE", slot: "ITEM" }) as never
      }
      level={3}
    />,
  );
  expect(screen.getByText("Epic consumable")).toBeTruthy();
  expect(screen.queryByText("Lv 3")).toBeNull();
});

it("tells what a meal does while it lasts, without battle rounds", () => {
  render(
    <ItemDetails
      item={sword({
        itemType: "MEAL",
        mealDurationSeconds: 5400,
        slot: "ITEM",
        maxEquips: 0,
        requiredLevel: 5,
        canBeCrafted: true,
        effects: [
          {
            type: "increasedamagegiven",
            power: 5,
            calculation: "percentage",
            rounds: 3,
          },
        ],
      })}
    />,
  );
  expect(effects()).toBe("Damage given +5%: In battle");
  expect(screen.getByText("Lasts").nextSibling?.textContent).toBe("1h 30m");
  expect(screen.getByText("Comes from").nextSibling?.textContent).toBe("Cooking");
  // A meal is never equipped, so it asks for no level; goods do not wear in use.
  expect(screen.queryByText("Req. level")).toBeNull();
  expect(screen.queryByText("Durability")).toBeNull();
});

it("shows no battle effects or full durability for a material", () => {
  render(<ItemDetails item={sword({ itemType: "MATERIAL", slot: "NONE" })} />);
  expect(screen.queryByRole("list", { name: "Effects" })).toBeNull();
  expect(screen.queryByText("Durability")).toBeNull();
});

it("draws the heading's art larger where a window asks for it", () => {
  let width: number | undefined;
  let alt: string | undefined;
  vi.spyOn(contentImage, "default").mockImplementation((props) => {
    width = props.renditionWidth;
    alt = props.alt;
    return null;
  });
  const { container } = render(
    <ItemHeading
      item={sword({ image: "/sword.webp" }) as never}
      artClassName="h-[120px] w-[120px]"
      artRenditionWidth={400}
    />,
  );
  const art = container.querySelector("header > span");
  expect(art?.className).toContain("h-[120px]");
  expect(art?.className).not.toContain("h-[84px]");
  expect(width).toBe(400);
  // The title beside the picture names the item already.
  expect(alt).toBe("");
});
