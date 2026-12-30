import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  waitFor,
  within,
} from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import type { SkillTree } from "@/drizzle/schema";
import { useSkillTreeEditForm } from "@/hooks/skillTree";
import * as requireRole from "@/hooks/useRequireRole";
import * as ContentBox from "@/layout/ContentBox";
import * as ContentImageSelector from "@/layout/ContentImageSelector";
import * as effectEditor from "@/layout/EffectTagListEditor";
import * as richInput from "@/layout/RichInput";
import { SkillTreeEditScreen } from "@/screens/manual/skillTree/edit/SkillTreeEditScreen";
import { DamageTag } from "@/validators/combat";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";
import { mockUserContextValue } from "../../setup/userContext";

const skill: SkillTree = {
  id: "passive",
  name: "Friendly passive",
  image: "",
  description: "A passive skill.",
  target: "SELF",
  tier: 1,
  costSkillPoints: 1,
  hidden: false,
  skillType: "DEFAULT",
  folderId: null,
  requiredSkillIds: [],
  restrictedSkillIds: [],
  effects: [DamageTag.parse({ friendlyFire: "FRIENDLY", rounds: 0 })],
  createdAt: new Date(),
  updatedAt: new Date(),
};
const refetch = vi.fn();
const update = vi.fn();
const catalog = Array.from({ length: 501 }, (_, index) => ({
  id: String(index),
  name: `Skill ${index}`,
  tier: index === 0 ? 2 : 1,
}));

beforeEach(() => {
  installBrowserGlobals({
    scrollIntoView: true,
    resizeObserver: true,
    animationFrame: true,
  });
  refetch.mockClear();
  update.mockClear();
  mockUserContextValue({ data: { role: "CONTENT-ADMIN" } } as never);
  vi.spyOn(requireRole, "useRequireRole").mockReturnValue({
    userData: { role: "CONTENT-ADMIN" },
    hasAccess: true,
  } as never);
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({}),
    gameAsset: {
      getAllFolders: { useQuery: () => ({ data: [], isPending: false }) },
      getNameTags: { useQuery: () => ({ data: undefined }) },
      getAll: { useQuery: () => ({ data: { data: [] } }) },
      getSceneAssets: { useQuery: () => ({ data: [] }) },
    },
    skillTree: {
      get: { useQuery: () => ({ data: skill, isPending: false, refetch }) },
      getAllNames: { useQuery: () => ({ data: catalog, isPending: false }) },
      getAllFolders: { useQuery: () => ({ data: [], isPending: false }) },
      update: { useMutation: () => ({ mutateAsync: update, isPending: false }) },
    },
  });
  vi.spyOn(ContentBox, "default").mockImplementation(
    ({ children, topRightContent }) => (
      <div>
        {topRightContent}
        {children}
      </div>
    ),
  );
  vi.spyOn(ContentImageSelector, "default").mockReturnValue(null);
  vi.spyOn(effectEditor, "EffectTagListEditor").mockReturnValue(null);
  vi.spyOn(richInput, "RichInput").mockReturnValue(<></>);
});

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  restoreBrowserGlobals();
  vi.restoreAllMocks();
});

it("offers skills beyond the first 500 in both selectors and respects tier", () => {
  const { result } = renderHook(() =>
    useSkillTreeEditForm({ ...skill, tier: 2 }, refetch),
  );
  for (const id of ["requiredSkillIds", "restrictedSkillIds"]) {
    const field = result.current.formData.find((entry) => entry.id === id);
    if (field?.type !== "db_values") throw new Error("Missing skill selector");
    expect(field.values).toHaveLength(id === "requiredSkillIds" ? 500 : 501);
    expect(field.values?.some((option) => option.id === "500")).toBe(true);
  }
});

it("updates passive advice and friendly-only warnings immediately when the draft target changes", async () => {
  const view = render(<SkillTreeEditScreen params={{ skillid: skill.id }} />);
  const target = view.getByRole("combobox", { name: "Target" });
  const openHelper = async () => {
    fireEvent.click(view.getByRole("button", { name: "SkillTree Helper" }));
    return within(await view.findByRole("dialog", { name: "SkillTree Helper" }));
  };
  const closeHelper = async () => {
    fireEvent.click(view.getByRole("button", { name: "Close" }));
    await waitFor(() =>
      expect(view.queryByRole("dialog", { name: "SkillTree Helper" })).toBeNull(),
    );
    await act(flushRadixFocus);
  };
  let helper = await openHelper();
  expect(helper.queryByText("Enemy-Targeted Passive")).toBeNull();
  expect(helper.queryByText("Friendly-Only Effect on Enemy Skill")).toBeNull();
  await closeHelper();

  fireEvent.click(target);
  fireEvent.click(await view.findByRole("option", { name: "ENEMIES" }));
  fireEvent.click(target);
  await act(flushRadixFocus);
  helper = await openHelper();
  expect(helper.getByText("Enemy-Targeted Passive")).toBeTruthy();
  expect(helper.getByText("Friendly-Only Effect on Enemy Skill")).toBeTruthy();
  await closeHelper();

  fireEvent.click(target);
  fireEvent.click(await view.findByRole("option", { name: "SELF" }));
  fireEvent.click(target);
  await act(flushRadixFocus);
  helper = await openHelper();
  expect(helper.queryByText("Enemy-Targeted Passive")).toBeNull();
  expect(helper.queryByText("Friendly-Only Effect on Enemy Skill")).toBeNull();
  expect(update).not.toHaveBeenCalled();
  expect(refetch).not.toHaveBeenCalled();
});
