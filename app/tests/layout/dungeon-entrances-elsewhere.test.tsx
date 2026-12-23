import { afterEach, expect, it, vi } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import { DungeonEntrancesElsewhere } from "@/screens/dungeon/DungeonScreen";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const entry = (
  name: string,
  sector: number,
  requiredLevel: number,
  expiresAt: string | null = null,
) => ({
  id: name,
  name,
  sector,
  longitude: 13,
  latitude: 10,
  expiresAt,
  maxPlayers: 3,
  description: "",
  requiredLevel,
  rewards: { money: 0, experience: 0, tokens: 0, prestige: 0, drops: [] },
});

const mockCatalogue = (data: ReturnType<typeof entry>[], dataUpdatedAt = 0) =>
  Object.assign(vi.spyOn(client, "api" as never), {
    coop: {
      dungeon: {
        getCatalogue: {
          useQuery: () => ({ data, dataUpdatedAt, isPending: false, isError: false }),
        },
      },
    },
  });

it("lists open entrances elsewhere by level with a travel link to each", () => {
  const past = new Date(Date.now() - 60_000).toISOString();
  mockCatalogue([
    entry("Skyglass Wreck", 210, 81),
    entry("Bear Cave", 1460, 10),
    entry("Expired Vault", 5, 1, past),
    entry("Local Cave", 42, 1),
  ]);
  const view = render(
    <DungeonEntrancesElsewhere sector={42} level={20} timeDiff={0} />,
  );
  const names = view.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
  expect(names).toEqual(["Bear Cave", "Skyglass Wreck"]);
  expect(view.getByText("Level 10+")).toBeTruthy();
  expect(view.getByText("Requires level 81")).toBeTruthy();
  const link = view.getByRole("link", { name: /Travel to Bear Cave/ });
  expect(link.getAttribute("href")).toBe(
    "/travel?sector=1460&longitude=13&latitude=10",
  );
  expect(
    view.getByRole("link", { name: "Game Manual: Dungeons" }).getAttribute("href"),
  ).toBe("/manual/dungeon");
});

it("points to the manual when no other dungeon is open", () => {
  mockCatalogue([entry("Local Cave", 42, 1)]);
  const view = render(
    <DungeonEntrancesElsewhere sector={42} level={20} timeDiff={0} />,
  );
  expect(view.getByText(/no other dungeons are open right now/)).toBeTruthy();
  expect(view.queryByRole("heading", { level: 3 })).toBeNull();
});

it("drops an entrance that closed before the catalogue response arrived", () => {
  const closesAt = Date.now() + 60_000;
  mockCatalogue(
    [entry("Bear Cave", 1460, 10, new Date(closesAt).toISOString())],
    closesAt + 1_000,
  );
  const view = render(
    <DungeonEntrancesElsewhere sector={42} level={20} timeDiff={0} />,
  );
  expect(view.queryByText("Bear Cave")).toBeNull();
  expect(view.getByText(/no other dungeons are open right now/)).toBeTruthy();
});
