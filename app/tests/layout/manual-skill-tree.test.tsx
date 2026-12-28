import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as navigation from "next/navigation";
import * as client from "@/app/_trpc/client";
import { useSkillTreeCatalogInvalidation } from "@/hooks/skillTree";
import * as itemWithEffects from "@/layout/ItemWithEffects";
import ManualSkillTree from "@/layout/ManualSkillTree";
import * as Modal from "@/layout/Modal";
import * as skillTreeFiltering from "@/layout/SkillTreeFiltering";
import { SkillsTab } from "@/layout/StrengthWeaknesses";
import * as pagination from "@/libs/pagination";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

let queryClient: QueryClient;
let skills: { id: string; name: string; folder: { name: string } | null }[];
let role: string;

beforeEach(() => {
  installBrowserGlobals({ resizeObserver: true });
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  skills = [];
  role = "USER";
  Object.assign(vi.spyOn(client, "api" as never), {
    skillTree: testApi.skillTree,
    bloodline: testApi.bloodline,
    useUtils: testApi.useUtils,
  });
  mockUserContextValue(() => ({ data: { userId: "me", role } }) as never);
  vi.spyOn(navigation, "useRouter").mockReturnValue({
    push: vi.fn(),
    back: vi.fn(),
  } as never);
  vi.spyOn(pagination, "useInfinitePagination").mockImplementation(() => undefined);
  vi.spyOn(skillTreeFiltering, "default").mockImplementation(() => null);
  vi.spyOn(itemWithEffects, "default").mockImplementation((({
    item,
    folderName,
    showEdit,
  }: {
    item: { name: string };
    folderName?: string;
    showEdit?: string;
  }) => (
    <div data-testid="skill">
      {item.name}
      {folderName ? ` (${folderName})` : ""}
      {showEdit ? " editable" : ""}
    </div>
  )) as never);
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

const mount = () => {
  const trpcClient = fakeTrpcClient(async (path) => {
    if (path === "skillTree.getAll") return { data: skills, nextCursor: null };
    throw new Error(`Unexpected procedure ${path}`);
  });
  return render(
    <TrpcTestProviders client={trpcClient} queryClient={queryClient}>
      <ManualSkillTree />
    </TrpcTestProviders>,
  );
};

it("tells players when no skills match the filters", async () => {
  const view = mount();
  expect(
    await view.findByText("No skills found given the search criteria."),
  ).toBeTruthy();
});

it("reconciles restrictions on either skill after a staff edit or rejected purchase", async () => {
  vi.spyOn(Modal, "default").mockImplementation(
    ({ children, onAccept, proceed_label }) => (
      <>
        {children}
        {onAccept && (
          <button type="button" onClick={onAccept}>
            {proceed_label}
          </button>
        )}
      </>
    ),
  );
  const choice = {
    id: "dash",
    name: "Dash",
    tier: 1,
    costSkillPoints: 1,
    image: "https://example.com/dash.png",
    description: "Move quickly",
    folderId: "body",
    requiredSkillIds: [],
    restrictedSkillIds: [],
    effects: [],
  };
  let blocked = true;
  let choiceRestrictions: string[] = [];
  const trpcClient = fakeTrpcClient((path, input) => {
    const active = {
      ...choice,
      id: "guard",
      name: "Guard",
      folderId: "mind",
      restrictedSkillIds: blocked ? ["dash"] : [],
    };
    if (path === "skillTree.getAll")
      return (input as { cursor?: number }).cursor === 1
        ? { data: [active], nextCursor: null }
        : {
            data: [{ ...choice, restrictedSkillIds: choiceRestrictions }],
            nextCursor: 1,
          };
    if (path === "skillTree.purchaseSkill")
      return { success: false, message: "An active skill conflicts with this choice." };
    if (path === "skillTree.getUserSkills")
      return {
        skills: [{ skill: active, skillId: active.id, activated: true }],
        activatedSkillIds: [active.id],
        activatedSkillCount: 1,
        usedSkillPoints: active.costSkillPoints,
        blockedSkillIds: blocked ? ["dash"] : [],
      };
    if (path === "skillTree.getAllFolders") return [{ id: "body", name: "Body" }];
    if (path === "skillTree.getFolderStats") return [];
    throw new Error(`Unexpected procedure ${path}`);
  });
  const Editor = () => {
    const invalidate = useSkillTreeCatalogInvalidation();
    return (
      <button type="button" onClick={() => void invalidate()}>
        Refresh skills
      </button>
    );
  };
  const view = render(
    <TrpcTestProviders client={trpcClient} queryClient={queryClient}>
      <Editor />
      <SkillsTab userData={{ rank: "CHUNIN", role: "USER", skillPoints: 5 } as never} />
    </TrpcTestProviders>,
  );
  fireEvent.click(await view.findByText("Body"));
  fireEvent.click(
    await view.findByRole("button", { name: "Dash, Tier 1, Restricted" }),
  );
  expect(view.getByText(/Guard \(active\)/)).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Back to folder" }));
  blocked = false;
  fireEvent.click(view.getByText("Refresh skills"));
  fireEvent.click(await view.findByRole("button", { name: "Dash, Tier 1, Available" }));

  // Another editor changes only the unowned choice, leaving the player's skills unchanged.
  choiceRestrictions = ["guard"];
  fireEvent.click(view.getByRole("button", { name: "Purchase for 1 SP" }));
  expect(
    await view.findByRole("button", { name: "Dash, Tier 1, Restricted" }),
  ).toBeTruthy();
});

it("lists skills and shows folder and edit details only to content staff", async () => {
  skills = [{ id: "dash", name: "Dash", folder: { name: "Movement" } }];
  const player = mount();
  expect((await player.findByTestId("skill")).textContent).toBe("Dash");
  expect(player.queryByText("No skills found given the search criteria.")).toBeNull();
  cleanup();
  queryClient.clear();

  role = "CONTENT-ADMIN";
  const staff = mount();
  await waitFor(() =>
    expect(staff.getByTestId("skill").textContent).toBe("Dash (Movement) editable"),
  );
});
