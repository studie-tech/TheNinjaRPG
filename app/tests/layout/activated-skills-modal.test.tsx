import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import { SkillsTab } from "@/layout/StrengthWeaknesses";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

let queryClient: QueryClient;

beforeEach(() => {
  installBrowserGlobals({ resizeObserver: true });
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  Object.assign(vi.spyOn(client, "api" as never), {
    skillTree: testApi.skillTree,
    useUtils: testApi.useUtils,
  });
  mockUserContextValue(() => ({ data: { userId: "me", role: "USER" } }) as never);
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

const offense = { id: "offense", name: "Path Of Offense", order: 1 };
const utility = { id: "utility", name: "Combat Utility", order: 9 };

const owned = (
  name: string,
  tier: number,
  costSkillPoints: number,
  folder: typeof offense | null,
  activated = true,
) => ({
  id: `owned-${name}`,
  skillId: name,
  activated,
  skill: {
    id: name,
    name,
    tier,
    costSkillPoints,
    image: "https://example.com/skill.png",
    description: `<p>About ${name}</p>`,
    folderId: folder?.id ?? null,
    folder,
    requiredSkillIds: [],
    restrictedSkillIds: [],
    effects: [],
  },
});

const mount = (
  skills: ReturnType<typeof owned>[],
  { hiddenCount = 0, hiddenPoints = 0 } = {},
) => {
  const active = skills.filter((entry) => entry.activated);
  const trpcClient = fakeTrpcClient(async (path) => {
    if (path === "skillTree.getAll") return { data: [], nextCursor: null };
    if (path === "skillTree.getUserSkills")
      return {
        skills,
        activatedSkillIds: active.map((entry) => entry.skillId),
        blockedSkillIds: [],
        activatedSkillCount: active.length + hiddenCount,
        usedSkillPoints: active.reduce(
          (total, entry) => total + entry.skill.costSkillPoints,
          hiddenPoints,
        ),
      };
    if (path === "skillTree.getAllFolders") return [];
    if (path === "skillTree.getFolderStats") return [];
    throw new Error(`Unexpected procedure ${path}`);
  });
  return render(
    <TrpcTestProviders client={trpcClient} queryClient={queryClient}>
      <SkillsTab
        userData={{ rank: "CHUNIN", role: "USER", skillPoints: 30 } as never}
      />
    </TrpcTestProviders>,
  );
};

const openOverview = async (view: ReturnType<typeof mount>, count: number) => {
  const tile = await view.findByRole("button", { name: `${count} Skills Activated` });
  tile.focus();
  fireEvent.click(tile);
  return { tile, dialog: await view.findByRole("dialog") };
};

it("lists only activated skills by path and tier with what they do", async () => {
  const { dialog } = await openOverview(
    mount([
      owned("Vampire II", 3, 4, utility),
      owned("Loose Skill", 1, 1, null),
      owned("Vampire", 1, 1, utility),
      owned("Sleeping Skill", 1, 2, utility, false),
      owned("Basic Offense", 1, 1, offense),
    ]),
    4,
  );
  const overview = within(dialog);
  expect(overview.getByText("4 skills activated · 7 of 30 SP used")).toBeTruthy();
  expect(
    overview.getAllByRole("region").map((group) => ({
      path: within(group).getByRole("heading").textContent,
      skills: within(group)
        .getAllByRole("listitem")
        .map((row) => row.querySelector("[data-skill-name]")?.textContent),
    })),
  ).toEqual([
    { path: "Path Of Offense", skills: ["Basic Offense"] },
    { path: "Combat Utility", skills: ["Vampire", "Vampire II"] },
    { path: "Other skills", skills: ["Loose Skill"] },
  ]);
  expect(overview.getByText("About Vampire II")).toBeTruthy();
  expect(overview.queryByText("Sleeping Skill")).toBeNull();
  expect(overview.queryByText(/details are not shown/)).toBeNull();
});

it("accounts for activated skills whose details are hidden", async () => {
  const { dialog } = await openOverview(
    mount([owned("Vampire", 1, 1, utility)], { hiddenCount: 2, hiddenPoints: 5 }),
    3,
  );
  const overview = within(dialog);
  expect(overview.getByText("3 skills activated · 6 of 30 SP used")).toBeTruthy();
  expect(
    overview.getByText(
      "2 activated skills are hidden, so their details are not shown.",
    ),
  ).toBeTruthy();
});

it("explains an empty overview", async () => {
  const { dialog } = await openOverview(mount([]), 0);
  expect(
    within(dialog).getByText(/You have not activated any skills yet/),
  ).toBeTruthy();
});

it("returns focus to the counter after closing", async () => {
  const view = mount([owned("Vampire", 1, 1, utility)]);
  const { tile, dialog } = await openOverview(view, 1);
  fireEvent.click(within(dialog).getAllByRole("button", { name: "Close" })[0]!);
  await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(tile));
});
