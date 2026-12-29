import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import type { ReactNode } from "react";
import * as client from "@/app/_trpc/client";
import { AI_PROFILE_MAX_RULES, NPC_AI_PROFILE_MAX_RULES } from "@/drizzle/constants";
import AiProfileEdit from "@/layout/AiProfileEdit";
import * as ContentBox from "@/layout/ContentBox";
import { effectLabel } from "@/libs/ai/ruleText";
import * as toast from "@/libs/toast";
import { capitalizeFirstLetter } from "@/utils/string";
import {
  ActionEndTurn,
  ActionMoveTowardsOpponent,
  ActionSpecificCombo,
  ActionUseBasicAction,
  ActionUseSpecificItem,
  ActionUseSpecificJutsu,
  ActionWithEffectHighestPower,
  ActionWithHighestPowerJutsuEffect,
  AiRule,
  type AiRuleType,
  ConditionDistanceHigherThan,
  ConditionHasEffect,
  ConditionHealthBelow,
  ConditionPlayerWithinRange,
  ConditionSpecificRound,
  ConditionTargetHasEffect,
  getBackupRules,
} from "@/validators/ai";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";
import { installLayoutObserver } from "../setup/layoutObserver";
import { spyOnToasts } from "../setup/toastMock";
import { testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

const mocks = {
  profile: { id: "custom", includeDefaultRules: true, rules: [] as AiRuleType[] },
  fetchProfile: vi.fn(),
  /** A profile id whose rules are still loading. */
  loadingId: "",
  toggle: vi.fn(),
  toggling: false,
  saving: false,
  save: vi.fn(),
  /** Deliver the server's answer to a save. */
  answerSave: async (_result: { success: boolean; message: string }) =>
    undefined as unknown,
  invalidate: vi.fn(async () => undefined),
  query: vi.fn(),
  role: "CONTENT-ADMIN",
};
const api = {
  useUtils: () => ({
    ai: { getAiProfile: { invalidate: mocks.invalidate, fetch: mocks.fetchProfile } },
    profile: {
      getAi: { invalidate: mocks.invalidate },
      getPublicUser: { invalidate: mocks.invalidate },
    },
  }),
  ai: {
    getAiProfile: {
      _def: () => ({ path: ["ai", "getAiProfile"] }),
      useQuery: (input: { id: string }, options: unknown) => {
        mocks.query(input, options);
        return input.id === mocks.loadingId
          ? { data: undefined, isPending: true }
          : { data: mocks.profile, isPending: false };
      },
    },
    toggleAiProfile: {
      useMutation: () => ({ mutate: mocks.toggle, isPending: mocks.toggling }),
    },
    updateAiProfile: {
      useMutation: (options: {
        onMutate: () => unknown;
        onSuccess: (result: object, input: unknown, snapshot: unknown) => Promise<void>;
      }) => ({
        mutate: (input: unknown) => {
          const snapshot = options.onMutate();
          mocks.save(input);
          mocks.answerSave = (result) => options.onSuccess(result, input, snapshot);
        },
        isPending: mocks.saving,
      }),
    },
  },
};

let layout: ReturnType<typeof installLayoutObserver>;
let queryClient: QueryClient;
const profileKey = (id: string) =>
  getQueryKey(testApi.ai.getAiProfile, { id }, "query");

beforeEach(() => {
  vi.clearAllMocks();
  queryClient = new QueryClient();
  layout = installLayoutObserver();
  installBrowserGlobals({ resizeObserver: true, scrollIntoView: true });
  Object.assign(vi.spyOn(client, "api" as never), api);
  mockUserContextValue(() => ({ data: { role: mocks.role } }) as never);
  spyOnToasts();
  vi.spyOn(ContentBox, "default").mockImplementation((({
    children,
  }: {
    children: ReactNode;
  }) => <div>{children}</div>) as never);
  mocks.profile = {
    id: "custom",
    includeDefaultRules: true,
    rules: [{ conditions: [], action: ActionEndTurn.parse({}) }, ...getBackupRules()],
  };
  mocks.role = "CONTENT-ADMIN";
  queryClient.setQueryData(profileKey("custom"), mocks.profile);
  mocks.loadingId = "";
  mocks.toggling = false;
  mocks.saving = false;
});

afterEach(async () => {
  await act(async () => {
    cleanup();
    await flushRadixFocus();
  });
  vi.restoreAllMocks();
  queryClient.clear();
  layout.restore();
  restoreBrowserGlobals();
});

/** The staff editor of a custom profile, unless told otherwise. */
const editor = (props: Partial<Props> = {}, user: Partial<Props["userData"]> = {}) => (
  <QueryClientProvider client={queryClient}>
    <AiProfileEdit
      {...props}
      userData={{
        aiProfileId: "custom",
        userId: "editor",
        jutsus: [],
        items: [],
        ...user,
      }}
    />
  </QueryClientProvider>
);
const mount = (...args: Parameters<typeof editor>) => render(editor(...args));
/** A companion's rules, which its owner loads and saves. */
const companion = (
  configuration: Partial<NonNullable<Props["configuration"]>> = {},
  props: Partial<Props> = {},
) =>
  editor(
    {
      ...props,
      configuration: {
        profile: mocks.profile,
        isSaving: false,
        onSave: vi.fn(),
        ...configuration,
      },
    },
    { aiProfileId: null, userId: "pet" },
  );
type Props = React.ComponentProps<typeof AiProfileEdit>;
type View = ReturnType<typeof mount>;
/** A jutsu or item as the editor receives it, used on an opponent in reach unless told otherwise. */
const usable = (name: string, target = "OPPONENT", range = 3, method = "SINGLE") => ({
  name,
  target,
  range,
  method,
});

/** The rule rows that open an editor, in list order. */
const rows = (view: View) => view.queryAllByRole("button", { name: /^Rule \d+:/ });
/** Choose an entry from a rule's menu. */
const ruleMenu = (view: View, number: number, entry: string) => {
  fireEvent.click(view.getByRole("button", { name: `Rule ${number} actions` }));
  fireEvent.click(view.getByRole("button", { name: entry }));
};
/** Choose an entry from the header's More menu. */
const more = (view: View, entry: string) => {
  fireEvent.click(view.getByRole("button", { name: "More" }));
  fireEvent.click(view.getByRole("button", { name: entry }));
};
/** Pick an option from a Select by opening it from the keyboard. */
const choose = (view: View, label: string, option: string) => {
  fireEvent.keyDown(view.getByRole("combobox", { name: label }), { key: "Enter" });
  fireEvent.keyDown(view.getByRole("option", { name: option }), { key: "Enter" });
};
/** The names a Select offers. */
const options = (view: View, label: string) => {
  fireEvent.keyDown(view.getByRole("combobox", { name: label }), { key: "Enter" });
  const names = view.getAllByRole("option").map((option) => option.textContent ?? "");
  fireEvent.keyDown(view.getAllByRole("option")[0]!, { key: "Escape" });
  return names;
};
const saveButton = (view: View) =>
  view.getByRole("button", { name: "Save rules" }) as HTMLButtonElement;
const save = (view: View) => {
  fireEvent.click(saveButton(view));
  return mocks.save.mock.calls.at(-1)?.[0] as { rules: AiRuleType[] };
};
const isDisabled = (element: HTMLElement) => (element as HTMLButtonElement).disabled;
/** Whether the save bar floats above the page as a pointer-only copy. */
const isFloating = () => !!document.querySelector("[data-floating-save-bar]");
const floatingSave = () =>
  within(document.querySelector<HTMLElement>("[data-floating-save-bar]")!).getByText(
    "Save rules",
    { selector: "button" },
  );

/** Messages confirming copied rules, shown where the copy was started. */
const copiedMessages = (view: View) => view.queryAllByText(/^Copied the rules of/);

const custom = (count: number): AiRuleType[] =>
  Array.from({ length: count }, () =>
    AiRule.parse({ conditions: [], action: ActionEndTurn.parse({}) }),
  );

describe("controlled companion AI configuration", () => {
  it("saves an intentionally empty controlled profile without restoring fallback instructions", () => {
    const onSave = vi.fn();
    const view = render(
      companion({
        profile: {
          rules: [{ conditions: [], action: ActionEndTurn.parse({}) }],
          includeDefaultRules: false,
        },
        onSave,
      }),
    );
    ruleMenu(view, 1, "Delete rule");
    expect(view.getByText("No rules yet.")).toBeTruthy();
    fireEvent.click(saveButton(view));
    expect(onSave).toHaveBeenCalledWith({ rules: [], includeDefaultRules: false });
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("saves embedded rules without loading or mutating a player AI profile", () => {
    mocks.role = "USER";
    const onSave = vi.fn();
    const profile = {
      includeDefaultRules: false,
      rules: [{ conditions: [], action: ActionEndTurn.parse({}) }],
    };
    const view = render(companion({ profile, onSave }));
    // A companion's rules have no Default or Custom choice and no loadout menu.
    expect(view.queryByRole("button", { name: "Default" })).toBeNull();
    expect(view.queryByRole("button", { name: "More" })).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Add rule" }));
    fireEvent.click(saveButton(view));
    expect(mocks.query).toHaveBeenCalledWith({ id: "Default" }, { enabled: false });
    expect(mocks.save).not.toHaveBeenCalled();
    expect(onSave.mock.lastCall?.[0]).toMatchObject({ includeDefaultRules: false });
    expect(onSave.mock.lastCall?.[0].rules).toHaveLength(2);
  });

  it("keeps an edited draft when controlled saving or eligibility changes", () => {
    const onSave = vi.fn();
    const profile = { includeDefaultRules: true, rules: mocks.profile.rules };
    const component = (isSaving: boolean, disabled = false) =>
      companion({ profile, isSaving, disabled, onSave });
    const view = render(component(false));
    fireEvent.click(view.getByRole("button", { name: "Add rule" }));
    view.rerender(component(true));
    // A running save keeps both its buttons and the rules out of reach.
    const bar = view.getByRole("region", { name: "Save rules" });
    expect(within(bar).getAllByRole("button").every(isDisabled)).toBe(true);
    expect(saveButton(view).getAttribute("aria-busy")).toBe("true");
    expect(view.queryByRole("button", { name: "Add rule" })).toBeNull();
    view.rerender(component(false, true));
    expect(isDisabled(saveButton(view))).toBe(true);
    expect(view.queryByRole("button", { name: "Add rule" })).toBeNull();
    view.rerender(component(false));
    fireEvent.click(saveButton(view));
    expect(onSave.mock.lastCall?.[0].rules).toHaveLength(7);
  });

  it("settles in place once the end of the rules is in view", () => {
    let isInView = false;
    layout.restore();
    layout = installLayoutObserver(() => isInView);
    const view = mount();
    fireEvent.click(view.getByRole("button", { name: "Add rule" }));
    expect(isFloating()).toBe(true);
    // The floating copy is for pointers; the keyboard and screen readers get one bar.
    const copy = document.querySelector("[data-floating-save-bar]")!;
    expect(copy.getAttribute("aria-hidden")).toBe("true");
    for (const button of copy.querySelectorAll("button")) {
      expect(button.tabIndex).toBe(-1);
    }
    expect(view.getAllByRole("button", { name: "Save rules" })).toHaveLength(1);
    isInView = true;
    layout.recheck();
    expect(isFloating()).toBe(false);
    expect(saveButton(view)).toBeTruthy();
  });

  it("offers Save on a controlled editor without edits, and again after a save", () => {
    const onSave = vi.fn();
    mocks.profile.rules[0]!.group = { id: "opening", name: "Opening", note: "" };
    const component = (profile: {
      rules: AiRuleType[];
      includeDefaultRules: boolean;
    }) => companion({ profile, onSave });
    const view = render(
      component({ rules: mocks.profile.rules, includeDefaultRules: true }),
    );
    expect(view.queryByText(/Unsaved changes/)).toBeNull();
    expect(view.queryByRole("button", { name: "Discard" })).toBeNull();
    fireEvent.click(saveButton(view));
    expect(onSave.mock.lastCall?.[0].rules).toEqual(mocks.profile.rules);
    fireEvent.click(view.getByRole("button", { name: "Add rule" }));
    fireEvent.click(saveButton(view));
    // The owner stores the saved rules, which come back as the profile.
    view.rerender(component(onSave.mock.lastCall?.[0]));
    expect(view.queryByText(/Unsaved changes/)).toBeNull();
    expect(isDisabled(saveButton(view))).toBe(false);
  });

  it("floats the save bar only while it holds edits and its tab is shown", () => {
    // The end of the editor, where the bar sits in place, is scrolled out of view.
    layout.restore();
    layout = installLayoutObserver(() => false);
    const view = render(<div>{companion()}</div>);
    expect(isFloating()).toBe(false);
    fireEvent.click(view.getByRole("button", { name: "Add rule" }));
    expect(isFloating()).toBe(true);
    // A tab hides its panel without rendering the editor again; the observer notices.
    const tab = view.container.firstElementChild as HTMLElement;
    tab.hidden = true;
    layout.recheck();
    expect(isFloating()).toBe(false);
    tab.hidden = false;
    layout.recheck();
    expect(isFloating()).toBe(true);
  });

  it("names the save after what the owner saves", () => {
    const onSave = vi.fn();
    const view = render(companion({ saveLabel: "Create species", onSave }));
    expect(view.queryByRole("button", { name: "Save rules" })).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Create species" }));
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("offers only the actions and effects the companion supports", () => {
    const profile = {
      includeDefaultRules: true,
      rules: [
        AiRule.parse({
          conditions: [],
          action: getBackupRules()[3]!.action,
        }),
        ...getBackupRules(),
      ],
    };
    const view = render(
      companion(
        { profile },
        {
          availableActionTypes: ["end_turn", "use_highest_power_action"],
          availableActionEffects: ["damage", "heal"],
        },
      ),
    );
    fireEvent.click(rows(view)[0]!);
    expect(options(view, "Action")).toEqual([
      "End my turn",
      "Use my strongest action with an effect",
    ]);
    expect(options(view, "Effect")).toEqual(["Damage", "Heal"]);
  });

  it("warns clearly while the fallback rules are left out", () => {
    // A companion's owner is an ordinary player.
    mocks.role = "USER";
    const view = render(companion());
    const catchAll = view.getByRole("switch", { name: "Include the fallback rules" });
    expect(view.queryByText(/Without the fallback rules/)).toBeNull();
    expect(view.getByText(/5 fixed fallback rules/)).toBeTruthy();
    fireEvent.click(catchAll);
    expect(
      view.getByText(
        /Without the fallback rules, an AI whose rules all fail usually just ends its turn/,
      ),
    ).toBeTruthy();
    // Left out, the fallback rules are ordinary rules that can be edited.
    expect(view.queryByText(/fixed fallback rules/)).toBeNull();
    expect(rows(view)).toHaveLength(6);
  });

  it("keeps one block of fallback rules after a rule added while they were left out", () => {
    const onSave = vi.fn();
    const view = render(companion({ onSave }));
    const catchAll = view.getByRole("switch", { name: "Include the fallback rules" });
    fireEvent.click(catchAll);
    fireEvent.click(view.getByRole("button", { name: "Add rule" }));
    fireEvent.click(catchAll);
    expect(rows(view)).toHaveLength(2);
    fireEvent.click(saveButton(view));
    const rules = onSave.mock.lastCall?.[0].rules as AiRuleType[];
    expect(rules.map((rule) => rule.action.type)).toEqual([
      "end_turn",
      "move_towards_opponent",
      ...getBackupRules().map((rule) => rule.action.type),
    ]);
    expect(
      rules.slice(-5).map(({ conditions, action }) => ({ conditions, action })),
    ).toEqual(getBackupRules());
  });
});

it("keeps the staff CatchAll switch off limits while the rules are locked", () => {
  const component = (locked: boolean) => editor({ locked }, { userId: "bot" });
  const view = render(component(false));
  expect(isDisabled(view.getByRole("switch"))).toBe(false);
  view.rerender(component(true));
  expect(isDisabled(view.getByRole("switch"))).toBe(true);
});

it("tags unequipped jutsu only on a player's own rules", () => {
  mocks.profile.rules[0]!.action = ActionUseSpecificJutsu.parse({ jutsuId: "gone" });
  const view = mount();
  expect(rows(view)[0]?.textContent).toContain("Use an unavailable jutsu");
  expect(view.queryByText("not equipped")).toBeNull();
  expect(view.queryByText(/don't have equipped/)).toBeNull();
});

it.each([
  ["custom", "Add a rule or include the fallback rules to save."],
  // The Default rules' fallback switch is locked, so it is not offered as a way out.
  ["Default", "Add a rule to save."],
])("keeps staff from saving %s rules left empty", (id, notice) => {
  mocks.profile = {
    id,
    includeDefaultRules: false,
    rules: [{ conditions: [], action: ActionEndTurn.parse({}) }],
  };
  const view = mount({}, { aiProfileId: id === "Default" ? null : id });
  ruleMenu(view, 1, "Delete rule");
  expect(isDisabled(saveButton(view))).toBe(true);
  const bar = view.getByRole("region", { name: "Save rules" });
  expect(within(bar).getByText(notice)).toBeTruthy();
});

it("lets staff edit the shared Default rules and says whom they affect", () => {
  const view = mount({}, { aiProfileId: null, userId: "bot" });
  expect(mocks.query).toHaveBeenCalledWith({ id: "Default" }, { enabled: true });
  expect(view.getByText(/These are the shared Default rules/)).toBeTruthy();
  expect(view.queryByText("This loadout fights with the Default rules.")).toBeNull();
  // The Default rules keep their fallback rules.
  expect(isDisabled(view.getByRole("switch"))).toBe(true);
  fireEvent.click(view.getByRole("button", { name: "Add rule" }));
  expect(save(view).rules).toHaveLength(7);
  expect(mocks.save.mock.lastCall?.[0]).toMatchObject({ id: "Default" });
});

it("keeps the shared Default rules read-only for staff who may not change them", () => {
  mocks.role = "CODER";
  const view = mount({}, { aiProfileId: null, userId: "bot" });
  expect(view.getByText(/Only senior admins can change them/)).toBeTruthy();
  expect(view.queryByText(/Saving changes them for everyone/)).toBeNull();
  expect(view.queryByRole("button", { name: "Add rule" })).toBeNull();
  // An AI's own rules stay theirs to edit.
  cleanup();
  expect(mount().getByRole("button", { name: "Add rule" })).toBeTruthy();
  // They can still give the AI its own rules.
  cleanup();
  mocks.role = "CODER";
  const onDefault = mount({}, { aiProfileId: null, userId: "bot" });
  const custom = onDefault.getByRole("button", { name: "Custom" });
  expect(isDisabled(custom)).toBe(false);
  fireEvent.click(custom);
  expect(mocks.toggle).toHaveBeenCalledWith({ aiId: "bot", custom: true });
});

describe("rules that cannot be saved yet", () => {
  /** What Save says beside its own button. */
  const errors = (view: View) =>
    within(view.getByRole("region", { name: "Save rules" }))
      .queryAllByRole("alert")
      .map((alert) => alert.textContent);

  it("opens the unfinished rule and names it instead of saving", () => {
    mocks.profile.rules.splice(1, 0, {
      conditions: [ConditionDistanceHigherThan.parse({ value: 3 })],
      action: ActionEndTurn.parse({}),
    });
    const view = mount();
    fireEvent.click(rows(view)[1]!);
    fireEvent.input(view.getByRole("spinbutton", { name: "Condition 1 steps" }), {
      target: { value: "" },
    });
    fireEvent.click(rows(view)[0]!);
    fireEvent.click(saveButton(view));
    expect(mocks.save).not.toHaveBeenCalled();
    expect(errors(view)).toEqual(["Rule 2: fill in every field."]);
    expect(rows(view)[1]?.getAttribute("aria-expanded")).toBe("true");
  });

  it("shows a refusal of the server beside Save and keeps the edits", async () => {
    const view = mount();
    fireEvent.click(view.getByRole("button", { name: "Add rule" }));
    save(view);
    await act(() => mocks.answerSave({ success: false, message: "Not allowed" }));
    expect(errors(view)).toEqual(["Not allowed"]);
    expect(rows(view)).toHaveLength(2);
    expect(mocks.invalidate).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(profileKey("custom"))).toEqual(mocks.profile);
    expect(isDisabled(saveButton(view))).toBe(false);
  });

  it.each([
    ["in place", true],
    ["from the floating bar", false],
  ])("confirms a save made %s where the player sees it", async (_where, isInView) => {
    layout.restore();
    layout = installLayoutObserver(() => isInView);
    const onDirtyChange = vi.fn();
    const view = mount({ onDirtyChange });
    fireEvent.click(view.getByRole("button", { name: "Add rule" }));
    if (isInView) save(view);
    else fireEvent.click(floatingSave());
    const saved = { success: true, message: "AI rules saved" };
    await act(() => mocks.answerSave(saved));
    expect(mocks.invalidate).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(profileKey("custom"))).toEqual(
      mocks.save.mock.lastCall?.[0],
    );
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(view.queryByRole("button", { name: "Discard" })).toBeNull();
    if (isInView) {
      expect(view.getByText(saved.message)).toBeTruthy();
      expect(toast.showMutationToast).not.toHaveBeenCalledWith(saved);
    } else expect(toast.showMutationToast).toHaveBeenCalledWith(saved);
  });

  it("recovers only the submitted profile when its cache changed during a save", async () => {
    const view = mount();
    fireEvent.click(view.getByRole("button", { name: "Add rule" }));
    save(view);
    const newer = { ...mocks.profile, rules: [] };
    queryClient.setQueryData(profileKey("custom"), newer);
    const other = { ...mocks.profile, id: "other" };
    queryClient.setQueryData(profileKey("other"), other);
    view.rerender(editor({}, { aiProfileId: "other" }));
    await act(() => mocks.answerSave({ success: true, message: "AI rules saved" }));
    expect(queryClient.getQueryData(profileKey("custom"))).toEqual(newer);
    expect(queryClient.getQueryState(profileKey("custom"))?.isInvalidated).toBe(true);
    expect(queryClient.getQueryData(profileKey("other"))).toBe(other);
    expect(queryClient.getQueryState(profileKey("other"))?.isInvalidated).toBe(false);
  });

  it("discards to confirmed rules while a stale read is awaiting recovery", async () => {
    const view = mount();
    await queryClient.invalidateQueries({ queryKey: profileKey("custom") });
    const addRule = () =>
      fireEvent.click(view.getByRole("button", { name: "Add rule" }));
    addRule();
    save(view);
    await act(() => mocks.answerSave({ success: true, message: "AI rules saved" }));
    expect(view.getByText("AI rules saved")).toBeTruthy();
    expect(queryClient.getQueryState(profileKey("custom"))?.isInvalidated).toBe(true);
    addRule();
    fireEvent.click(view.getByRole("button", { name: "Discard" }));
    expect(rows(view)).toHaveLength(2);
    mocks.profile = { ...mocks.profile, rules: [...custom(3), ...getBackupRules()] };
    view.rerender(editor());
    expect(rows(view)).toHaveLength(3);
  });

  it("unfolds a group that hides an invalid number", () => {
    mocks.profile.rules[0] = {
      conditions: [ConditionHealthBelow.parse({ value: 30 })],
      action: ActionEndTurn.parse({}),
      group: { id: "g", name: "Opening", note: "" },
    };
    const view = mount();
    fireEvent.click(rows(view)[0]!);
    fireEvent.input(
      view.getByRole("spinbutton", { name: "Condition 1 health percentage" }),
      { target: { value: "" } },
    );
    fireEvent.click(view.getByRole("button", { name: /^Opening/ }));
    fireEvent.click(saveButton(view));
    expect(errors(view)).toEqual(["Rule 1: fill in every field."]);
    expect(rows(view)[0]?.getAttribute("aria-expanded")).toBe("true");
  });

  it("lets a number in the open rule report itself", () => {
    mocks.profile.rules[0]!.conditions = [ConditionHealthBelow.parse({ value: 30 })];
    const view = mount();
    fireEvent.click(rows(view)[0]!);
    const health = view.getByRole("spinbutton", {
      name: "Condition 1 health percentage",
    });
    const invalid = vi.fn();
    health.addEventListener("invalid", invalid);
    fireEvent.input(health, { target: { value: "0" } });
    fireEvent.click(saveButton(view));
    expect(invalid).toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
    expect(errors(view)).toEqual([]);
  });

  it("asks for a group name and unfolds the group", () => {
    mocks.profile.rules[0]!.group = { id: "g", name: "Phase", note: "" };
    const view = mount();
    fireEvent.click(view.getByRole("button", { name: "Edit group Phase" }));
    fireEvent.change(view.getByRole("textbox", { name: "Group name" }), {
      target: { value: "" },
    });
    fireEvent.keyDown(view.getByRole("textbox", { name: "Group name" }), {
      key: "Escape",
    });
    expect(view.queryByRole("textbox", { name: "Group name" })).toBeNull();
    fireEvent.click(view.getByRole("button", { name: /^Unnamed group/ }));
    expect(rows(view)).toHaveLength(0);
    fireEvent.click(saveButton(view));
    expect(mocks.save).not.toHaveBeenCalled();
    expect(errors(view)).toEqual(["Give every group a name before saving."]);
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "Edit group Unnamed group",
    );
    expect(rows(view)).toHaveLength(1);
  });

  it.each([
    ["Use a jutsu", "a jutsu"],
    ["Use an item", "an item"],
    ["Use a combo", "the combo steps"],
  ])("opens a rule set to %s without a choice instead of saving it", (action, what) => {
    const view = mount(
      { maxCustomRules: AI_PROFILE_MAX_RULES },
      {
        items: [{ itemId: "pill", item: usable("Soldier Pill") }],
        jutsus: [{ jutsuId: "fire", jutsu: usable("Fire Ball") }],
      },
    );
    fireEvent.click(rows(view)[0]!);
    choose(view, "Action", action);
    fireEvent.click(rows(view)[0]!);
    fireEvent.click(saveButton(view));
    expect(mocks.save).not.toHaveBeenCalled();
    expect(errors(view)).toEqual([`Rule 1: choose ${what}.`]);
    expect(rows(view)[0]?.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(rows(view)[0]!);
    choose(view, "Action", "End my turn");
    expect(view.queryByText(`Rule 1: choose ${what}.`)).toBeNull();
    choose(view, "Add condition", "No summon out");
    save(view);
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(errors(view)).toEqual([]);
  });

  it.each([
    ["Use a jutsu", "a jutsu"],
    ["Use an item", "an item"],
    ["Use a combo", "a jutsu or item to build a combo,"],
  ])("explains how to equip a choice for %s on an empty loadout", (action, what) => {
    const view = mount({ maxCustomRules: AI_PROFILE_MAX_RULES });
    fireEvent.click(rows(view)[0]!);
    choose(view, "Action", action);
    fireEvent.click(saveButton(view));
    expect(mocks.save).not.toHaveBeenCalled();
    expect(errors(view)).toEqual([`Rule 1: equip ${what} or choose another action.`]);
  });

  it("clears the validation error when the unfinished rule is deleted", () => {
    const view = mount();
    fireEvent.click(view.getByRole("button", { name: "Add rule" }));
    choose(view, "Action", "Use a jutsu");
    fireEvent.click(saveButton(view));
    expect(errors(view)).toEqual(["Rule 2: choose a jutsu."]);
    ruleMenu(view, 2, "Delete rule");
    expect(view.queryByText("Rule 2: choose a jutsu.")).toBeNull();
    expect(view.queryByRole("button", { name: "Discard" })).toBeNull();
  });

  it("opens and names a later unfinished rule inside a folded group", () => {
    mocks.profile.rules.splice(1, 0, {
      conditions: [],
      action: ActionUseSpecificJutsu.parse({}),
      group: { id: "g", name: "Opening", note: "" },
    });
    const view = mount();
    // A finished edit to rule 1 brings up the save bar.
    fireEvent.click(rows(view)[0]!);
    choose(view, "Add condition", "Low health");
    fireEvent.click(rows(view)[0]!);
    fireEvent.click(view.getByRole("button", { name: /^Opening/ }));
    expect(rows(view)).toHaveLength(1);
    fireEvent.click(saveButton(view));
    expect(mocks.save).not.toHaveBeenCalled();
    expect(errors(view)).toEqual(["Rule 2: choose a jutsu."]);
    expect(rows(view)[0]?.getAttribute("aria-expanded")).toBe("false");
    expect(rows(view)[1]?.getAttribute("aria-expanded")).toBe("true");
  });

  it("gives the reason a filled-in rule cannot be saved", () => {
    mocks.profile.rules[0]!.conditions = [ConditionPlayerWithinRange.parse({})];
    const view = mount();
    fireEvent.click(rows(view)[0]!);
    const range = (end: string) =>
      view.getByRole("spinbutton", { name: `Condition 1 ${end}` });
    fireEvent.input(range("minimum range"), { target: { value: "4" } });
    fireEvent.input(range("maximum range"), { target: { value: "2" } });
    fireEvent.click(rows(view)[0]!);
    fireEvent.click(saveButton(view));
    expect(errors(view)).toEqual([
      "Rule 1: Minimum range must not exceed maximum range.",
    ]);
  });
});

describe("a player's rules for a jutsu loadout", () => {
  const ownLimit = { maxCustomRules: 2 };
  const player = (...[props, user]: Parameters<typeof editor>) => {
    mocks.role = "USER";
    return mount({ ...ownLimit, ...props }, user);
  };
  /** Hold the next copy back until its rules are handed over. */
  const holdCopy = () => {
    let resolve: (profile: unknown) => void = () => undefined;
    mocks.fetchProfile.mockReturnValue(new Promise((done) => (resolve = done)));
    return (profile: unknown) => resolve(profile);
  };
  const withCopy = { copySources: [{ id: "pvp", name: "PvP" }] };

  it("treats a staff member's own loadout rules like any player's", () => {
    // Battles always add the fallback rules to a player's own AI, staff included.
    mocks.role = "CONTENT-ADMIN";
    const view = mount(ownLimit);
    expect(
      view.queryByRole("switch", { name: "Include the fallback rules" }),
    ).toBeNull();
    expect(view.getByRole("button", { name: /5 fixed fallback rules/ })).toBeTruthy();
    expect(rows(view)).toHaveLength(1);
    cleanup();
    const onDefault = mount(ownLimit, { aiProfileId: null });
    expect(
      onDefault.getByText("This loadout fights with the Default rules."),
    ).toBeTruthy();
    expect(onDefault.queryByText(/These are the shared Default rules/)).toBeNull();
    expect(onDefault.queryByRole("button", { name: "Add rule" })).toBeNull();
  });

  it("explains how to name jumps and summons on a player loadout", () => {
    const view = player({ loadoutSlot: <span>Loadout</span> });
    expect(view.getByText(/name the jutsu or item in a rule or combo/)).toBeTruthy();
    expect(view.getByText(/Your AI skips summons in Kage title fights/)).toBeTruthy();
  });

  it("counts custom rules without the fallback rules and stops adding at the limit", () => {
    const view = player();
    expect(view.getByText("1 of 2 rules")).toBeDefined();
    fireEvent.click(view.getByRole("button", { name: "Add rule" }));
    expect(view.getByText("2 of 2 rules")).toBeDefined();
    expect(isDisabled(view.getByRole("button", { name: "Add rule" }))).toBe(true);
    expect(isDisabled(view.getByRole("button", { name: "Add group" }))).toBe(true);
    fireEvent.click(view.getByRole("button", { name: "Rule 1 actions" }));
    expect(isDisabled(view.getByRole("button", { name: "Insert above" }))).toBe(true);
    expect(
      view.getByText("Rule limit reached. Delete a rule to add another."),
    ).toBeDefined();
  });

  it("does not report a rule value typed back to its saved number as an unsaved edit", () => {
    mocks.profile = {
      id: "custom",
      includeDefaultRules: true,
      rules: [
        AiRule.parse({
          conditions: [ConditionDistanceHigherThan.parse({ value: 2 })],
          action: ActionEndTurn.parse({}),
        }),
        ...getBackupRules(),
      ],
    };
    const onDirtyChange = vi.fn();
    const view = player({ onDirtyChange });
    fireEvent.click(rows(view)[0]!);
    const value = view.getByRole("spinbutton", { name: "Condition 1 steps" });
    fireEvent.input(value, { target: { value: "25" } });
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    expect(
      within(view.getByRole("region", { name: "Save rules" })).getByText(
        "Unsaved changes.",
      ),
    ).toBeTruthy();
    fireEvent.input(value, { target: { value: "1" } });
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(view.queryByRole("button", { name: "Save rules" })).toBeNull();
  });

  it("folds the fallback rules into one line and keeps them out of reach", () => {
    const view = player();
    // Only the custom rule can be opened, moved or deleted.
    expect(rows(view)).toHaveLength(1);
    expect(view.queryByRole("button", { name: "Rule 2 actions" })).toBeNull();
    expect(view.queryByRole("switch")).toBeNull();
    const fallbacks = view.getByRole("button", {
      name: /^If no rule above can act, 5 fixed fallback rules/,
    });
    expect(view.queryAllByText(/^Fallback rule [1-5]:/)).toHaveLength(0);
    fireEvent.click(fallbacks);
    expect(fallbacks.getAttribute("aria-expanded")).toBe("true");
    expect(view.getAllByText(/^Fallback rule [1-5]:/)).toHaveLength(5);
    // Moving the last custom rule down would pass a fallback rule.
    fireEvent.click(view.getByRole("button", { name: "Rule 1 actions" }));
    expect(isDisabled(view.getByRole("button", { name: "Move down" }))).toBe(true);
    expect(isDisabled(view.getByRole("button", { name: "Move up" }))).toBe(true);
  });

  it("reports no unsaved edits while the rules first load", () => {
    mocks.loadingId = "custom";
    const onDirtyChange = vi.fn();
    const view = player({ onDirtyChange });
    expect(onDirtyChange).not.toHaveBeenCalledWith(true);
    expect(view.queryByRole("region", { name: "Save rules" })).toBeNull();
    mocks.loadingId = "";
    view.rerender(editor({ ...ownLimit, onDirtyChange }));
    expect(onDirtyChange).not.toHaveBeenCalledWith(true);
  });

  it("reports unsaved edits and discards them on request", () => {
    const onDirtyChange = vi.fn();
    const view = player({ onDirtyChange });
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    fireEvent.click(view.getByRole("button", { name: "Add rule" }));
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    fireEvent.click(view.getByRole("button", { name: "Discard" }));
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(view.getByText("1 of 2 rules")).toBeDefined();
    expect(view.queryByText(/Unsaved changes/)).toBeNull();
    expect(document.activeElement?.textContent).toContain("Add rule");
  });

  it("moves focus to the last rule after a discard at the rule limit", () => {
    mocks.profile.rules.unshift({ ...mocks.profile.rules[0]!, id: "first" });
    const view = player({ maxCustomRules: 2 });
    fireEvent.click(rows(view)[0]!);
    choose(view, "Action", "Use a jutsu");
    fireEvent.click(view.getByRole("button", { name: "Discard" }));
    expect(document.activeElement).toBe(rows(view)[1]!);
  });

  it("names the loadout lock in the unsaved-changes notice the caller points to", () => {
    const view = player({
      loadoutSlot: <span>Loadout</span>,
      unsavedNoticeId: "notice",
    });
    fireEvent.click(view.getByRole("button", { name: "Add rule" }));
    expect(document.querySelectorAll('[id="notice"]')).toHaveLength(1);
    expect(
      within(view.getByRole("region", { name: "Save rules" })).getByText(
        "Unsaved changes. Save or discard them to switch loadout.",
      ).id,
    ).toBe("notice");
    // The Default or Custom choice waits for the edits as well.
    const choice = view.getByRole("button", { name: "Default" });
    expect(isDisabled(choice)).toBe(true);
    expect(choice.getAttribute("aria-describedby")).toBe("notice");
  });

  it("keeps the loadout and the rules choice on screen while other rules load", () => {
    const slot = <button type="button">Loadout picker</button>;
    const view = player({ loadoutSlot: slot, ...withCopy });
    mocks.loadingId = "elsewhere";
    view.rerender(
      editor(
        { ...ownLimit, loadoutSlot: slot, ...withCopy },
        { aiProfileId: "elsewhere" },
      ),
    );
    expect(view.getByRole("button", { name: "Loadout picker" })).toBeTruthy();
    expect(view.getByText("Loading AI Profile")).toBeTruthy();
    // Nothing can switch, copy into or reset rules that are not shown yet.
    expect(isDisabled(view.getByRole("button", { name: "Default" }))).toBe(true);
    expect(isDisabled(view.getByRole("button", { name: "More" }))).toBe(true);
    expect(rows(view)).toHaveLength(0);
  });

  it("keeps the loadout on screen when the rules cannot be read", () => {
    const original = api.ai.getAiProfile.useQuery;
    api.ai.getAiProfile.useQuery = (() => ({
      data: undefined,
      isPending: false,
    })) as never;
    try {
      const view = player({
        loadoutSlot: <button type="button">Loadout picker</button>,
        ...withCopy,
      });
      expect(view.getByRole("button", { name: "Loadout picker" })).toBeTruthy();
      expect(view.getByText(/could not be loaded/)).toBeTruthy();
      // Copies and edits would land in rules nobody can see.
      expect(isDisabled(view.getByRole("button", { name: "More" }))).toBe(true);
      expect(view.queryByRole("button", { name: "Add rule" })).toBeNull();
    } finally {
      api.ai.getAiProfile.useQuery = original;
    }
  });

  it("does not switch rules when the choice already shown is chosen again", () => {
    const view = player();
    fireEvent.click(view.getByRole("button", { name: "Custom" }));
    expect(mocks.toggle).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("button", { name: "Default" }));
    expect(mocks.toggle).toHaveBeenCalledWith({ aiId: "editor", custom: false });
  });

  it("shows the Default rules read-only with a way to write custom ones", () => {
    const view = player(withCopy, { aiProfileId: null });
    expect(view.getByText("This loadout fights with the Default rules.")).toBeTruthy();
    // The Default rules' own rules are numbered; their fallback rules stay folded below.
    expect(view.getAllByText(/^Default rule \d+:/)).toHaveLength(1);
    expect(
      view
        .getByRole("button", {
          name: /^If no rule above can act, 5 fixed fallback rules/,
        })
        .getAttribute("aria-expanded"),
    ).toBe("false");
    expect(rows(view)).toHaveLength(0);
    expect(view.queryByText(/ of 2 rules/)).toBeNull();
    expect(view.queryByRole("button", { name: "More" })).toBeNull();
    expect(view.queryByRole("button", { name: "Add rule" })).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Write custom rules" }));
    expect(mocks.toggle).toHaveBeenCalledWith({ aiId: "editor", custom: true });
  });

  it("asks before copying over unsaved edits, and keeps the draft when copying fails", async () => {
    mocks.fetchProfile.mockRejectedValue(new Error("offline"));
    const view = player(withCopy);
    more(view, "Copy rules from PvP");
    await waitFor(() => expect(mocks.fetchProfile).toHaveBeenCalledTimes(1));
    expect(view.getByText("1 of 2 rules")).toBeDefined();
    fireEvent.click(view.getByRole("button", { name: "Add rule" }));
    more(view, "Copy rules from PvP");
    expect(mocks.fetchProfile).toHaveBeenCalledTimes(1);
    expect(
      view.getByText(/Replace your unsaved rules with the rules of PvP/),
    ).toBeDefined();
  });

  it.each<[string, (view: View) => void, string]>([
    [
      "the player edits the rules",
      (view) => fireEvent.click(view.getByRole("button", { name: "Add rule" })),
      "2 of 2 rules",
    ],
    [
      "the player switches to other rules",
      (view) => {
        mocks.profile = { ...mocks.profile, id: "elsewhere" };
        view.rerender(editor(ownLimit, { aiProfileId: "elsewhere" }));
      },
      "1 of 2 rules",
    ],
    [
      "the player switches to rules that are still loading",
      (view) => {
        mocks.loadingId = "elsewhere";
        view.rerender(editor(ownLimit, { aiProfileId: "elsewhere" }));
      },
      "1 of 2 rules",
    ],
    [
      "the rules are locked",
      (view) => view.rerender(editor({ ...ownLimit, locked: true })),
      "1 of 2 rules",
    ],
  ])("drops copied rules that arrive after %s", async (_when, change, count) => {
    const resolve = holdCopy();
    const view = player(withCopy);
    more(view, "Copy rules from PvP");
    change(view);
    await act(async () =>
      resolve({ ...mocks.profile, id: "pvp", rules: getBackupRules() }),
    );
    if (mocks.loadingId) {
      // The other loadout's own rules show once they load.
      mocks.loadingId = "";
      mocks.profile = { ...mocks.profile, id: "elsewhere" };
      view.rerender(editor(ownLimit, { aiProfileId: "elsewhere" }));
    }
    expect(view.getByText(count)).toBeDefined();
    expect(copiedMessages(view)).toHaveLength(0);
  });

  it("replaces unsaved edits with copied rules once the player confirms", async () => {
    mocks.fetchProfile.mockResolvedValue({
      id: "pvp",
      includeDefaultRules: true,
      rules: [...custom(2), ...getBackupRules()],
    });
    const view = player(withCopy, {
      jutsus: [{ jutsuId: "fire", jutsu: usable("Fire Ball") }],
    });
    fireEvent.click(view.getByRole("button", { name: "Add rule" }));
    ruleMenu(view, 1, "Delete rule");
    choose(view, "Action", "Use a jutsu");
    fireEvent.click(saveButton(view));
    expect(view.getByText("Rule 1: choose a jutsu.")).toBeTruthy();
    ruleMenu(view, 1, "Delete rule");
    expect(view.getByText("0 of 2 rules")).toBeDefined();
    more(view, "Copy rules from PvP");
    fireEvent.click(view.getByRole("button", { name: "Replace" }));
    await waitFor(() => expect(copiedMessages(view)).toHaveLength(1));
    expect(view.queryByText("Rule 1: choose a jutsu.")).toBeNull();
    expect(view.getByText("2 of 2 rules")).toBeDefined();
    // Replacing unsaved edits with a copy leaves the saved rules alone.
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it.each([
    ["the Default or Custom choice switches", "toggling"],
    ["the caller switches loadouts", "locked"],
    ["a save or reset is pending", "saving"],
  ])("keeps the rules read-only while %s", (_when, operation) => {
    mocks.toggling = operation === "toggling";
    mocks.saving = operation === "saving";
    const locked = operation === "locked";
    const onBusyChange = vi.fn();
    const view = player({ ...withCopy, locked, onBusyChange });
    expect(onBusyChange).toHaveBeenLastCalledWith(!locked);
    expect(view.queryByRole("button", { name: "Add rule" })).toBeNull();
    expect(view.queryByRole("button", { name: "Rule 1 actions" })).toBeNull();
    for (const name of ["More", "Default", "Custom"])
      expect(isDisabled(view.getByRole("button", { name }))).toBe(true);
    // Nor can the Default view start a second switch.
    view.rerender(editor({ ...ownLimit, locked }, { aiProfileId: null }));
    const write = view.getByRole("button", { name: "Write custom rules" });
    expect(isDisabled(write)).toBe(true);
  });

  it("locks a rule that is open, and its group, while the rules switch", () => {
    mocks.profile.rules[0] = AiRule.parse({
      conditions: [
        ConditionHealthBelow.parse({ value: 30 }),
        ConditionSpecificRound.parse({ value: [2] }),
      ],
      action: ActionMoveTowardsOpponent.parse({}),
      group: { id: "g", name: "Phase", note: "" },
    });
    const element = (locked: boolean) => editor({ ...ownLimit, locked });
    mocks.role = "USER";
    const view = render(element(false));
    fireEvent.click(rows(view)[0]!);
    expect(view.getByRole("button", { name: "Ungroup Phase" })).toBeTruthy();
    view.rerender(element(true));
    expect(isDisabled(view.getByRole("combobox", { name: "Action" }))).toBe(true);
    expect(isDisabled(view.getByRole("combobox", { name: "Target" }))).toBe(true);
    expect(
      (
        view.getByRole("spinbutton", {
          name: "Condition 1 health percentage",
        }) as HTMLInputElement
      ).disabled,
    ).toBe(true);
    const rounds = view.getByRole("textbox", { name: "Condition 2 rounds" });
    expect((rounds as HTMLInputElement).disabled).toBe(true);
    expect(view.queryByRole("combobox", { name: "Add condition" })).toBeNull();
    expect(view.queryByRole("button", { name: /^Remove condition 1/ })).toBeNull();
    expect(view.queryByRole("button", { name: "Edit group Phase" })).toBeNull();
    expect(view.queryByRole("button", { name: "Ungroup Phase" })).toBeNull();
  });

  it("says how many rules name jutsu or items that are not equipped, and tags them", () => {
    mocks.profile.rules = [
      AiRule.parse({
        conditions: [],
        action: ActionUseSpecificJutsu.parse({ jutsuId: "fire" }),
      }),
      AiRule.parse({ conditions: [], action: ActionEndTurn.parse({}) }),
      ...getBackupRules(),
    ];
    const view = player({
      comboActionNames: { fire: "Fire Ball" },
      maxCustomRules: 20,
    });
    expect(
      view.getByText(
        "1 rule names jutsu or items you don't have equipped. Battles skip that rule, and a combo never gets past a missing step, until they're equipped again.",
      ),
    ).toBeDefined();
    expect(
      view.getByRole("button", {
        name: /^Rule 1:\s*Always\s*Use Fire Ball on a random opponent not equipped$/,
      }),
    ).toBeTruthy();
    // Only that rule carries the tag.
    expect(
      view.getByRole("button", { name: /^Rule 2:\s*Always\s*End my turn$/ }),
    ).toBeTruthy();
  });

  it("says when the copied rules are the rules already saved", async () => {
    mocks.fetchProfile.mockResolvedValue({ ...mocks.profile, id: "pvp" });
    const view = player(withCopy);
    more(view, "Copy rules from PvP");
    await view.findByText("Your rules already match the rules of PvP.");
    fireEvent.click(view.getByRole("button", { name: "Add rule" }));
    expect(view.queryByText("Your rules already match the rules of PvP.")).toBeNull();
    more(view, "Copy rules from PvP");
    fireEvent.click(view.getByRole("button", { name: "Replace" }));
    await view.findByText("Copied the rules of PvP, which match your saved rules.");
    expect(view.getByText("1 of 2 rules")).toBeDefined();
  });

  it("drops the copy prompt when deleting the extra rule restores the saved draft", async () => {
    mocks.fetchProfile.mockResolvedValue({
      ...mocks.profile,
      id: "pvp",
      rules: [...custom(1), ...mocks.profile.rules],
    });
    const view = player(withCopy);
    more(view, "Copy rules from PvP");
    await view.findByText("Copied the rules of PvP. Save to keep them.");
    ruleMenu(view, 1, "Delete rule");
    expect(view.queryByRole("button", { name: "Save rules" })).toBeNull();
    expect(copiedMessages(view)).toHaveLength(0);
  });

  it("copies another loadout's rules into the draft for saving", async () => {
    const copied = AiRule.parse({
      conditions: [ConditionSpecificRound.parse({ value: [1, 3] })],
      action: ActionMoveTowardsOpponent.parse({
        target: "HIGHEST_ENMITY_OPPONENT",
        enmityRank: 2,
      }),
    });
    mocks.fetchProfile.mockResolvedValue({
      id: "pvp",
      includeDefaultRules: true,
      rules: [
        copied,
        AiRule.parse({ conditions: [], action: ActionEndTurn.parse({}) }),
        ...getBackupRules(),
      ],
    });
    const view = player(withCopy);
    more(view, "Copy rules from PvP");
    await waitFor(() => expect(view.getByText("2 of 2 rules")).toBeDefined());
    expect(mocks.fetchProfile).toHaveBeenCalledWith({ id: "pvp" });
    expect(copiedMessages(view)).toHaveLength(1);
    expect(view.getByText("Copied the rules of PvP. Save to keep them.")).toBeTruthy();
    const rules = save(view).rules;
    expect(rules[0]).toMatchObject({
      conditions: [{ type: "specific_round", value: [1, 3] }],
      action: copied.action,
    });
    expect(rules[1]?.action.type).toBe("end_turn");
    expect(rules).toHaveLength(2 + getBackupRules().length);
    // The message belongs to these rules, not to the next loadout's.
    view.rerender(editor({ ...ownLimit, ...withCopy }, { aiProfileId: "elsewhere" }));
    expect(copiedMessages(view)).toHaveLength(0);
  });

  it("adds the fallback rules to copied rules that lack them", async () => {
    // A loadout switched to custom rules but never saved stores no rules at all.
    mocks.fetchProfile.mockResolvedValue({
      id: "pvp",
      includeDefaultRules: true,
      rules: [],
    });
    const view = player(withCopy);
    more(view, "Copy rules from PvP");
    await waitFor(() => expect(view.getByText("0 of 2 rules")).toBeDefined());
    expect(view.getByRole("button", { name: /5 fixed fallback rules/ })).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Add rule" }));
    const rules = save(view).rules;
    expect(rules.slice(1)).toMatchObject(getBackupRules());
  });

  it("keeps the fallback rules locked on a loadout saved without them", () => {
    // Battles add them to a player's own rules whatever the stored setting says.
    mocks.profile = {
      id: "custom",
      includeDefaultRules: false,
      rules: [{ conditions: [], action: ActionEndTurn.parse({}) }],
    };
    const view = player();
    expect(rows(view)).toHaveLength(1);
    expect(view.getByText("1 of 2 rules")).toBeTruthy();
    expect(view.getByRole("button", { name: /5 fixed fallback rules/ })).toBeTruthy();
    expect(view.queryByText("Unsaved changes.")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Add rule" }));
    expect(save(view)).toMatchObject({ includeDefaultRules: true });
  });

  it("announces unsaved changes through a status that waited for them", () => {
    const view = player();
    const before = view.getAllByRole("status");
    fireEvent.click(view.getByRole("button", { name: "Add rule" }));
    const announced = view
      .getAllByRole("status")
      .find((status) => status.textContent?.startsWith("Unsaved changes."));
    expect(announced).toBeTruthy();
    expect(before).toContain(announced!);
    // The bar's own text is what locked controls point to, and is not announced twice.
    const notice = view.getByRole("region", { name: "Save rules" });
    expect(within(notice).queryAllByRole("status")).toHaveLength(0);
  });

  it("announces a running copy, which holds Save and other copies", async () => {
    const finish = holdCopy();
    const view = player({
      copySources: [...withCopy.copySources, { id: "pve", name: "PvE" }],
    });
    const before = view.getAllByRole("status");
    fireEvent.click(view.getByRole("button", { name: "Add rule" }));
    more(view, "Copy rules from PvP");
    fireEvent.click(view.getByRole("button", { name: "Replace" }));
    // An empty status waited for the copy, so its start is announced.
    const status = view.getByText("Copying the rules of PvP…");
    expect(before).toContain(status);
    expect(isDisabled(saveButton(view))).toBe(true);
    fireEvent.click(view.getByRole("button", { name: "More" }));
    for (const name of ["PvP", "PvE"])
      expect(
        isDisabled(view.getByRole("button", { name: `Copy rules from ${name}` })),
      ).toBe(true);
    await act(async () => finish({ ...mocks.profile, id: "pvp" }));
    expect(status.textContent).toBe("");
  });

  it("returns focus to More when the Reset confirmation is closed", async () => {
    const view = player();
    const moreButton = view.getByRole("button", { name: "More" });
    act(() => moreButton.focus());
    more(view, "Reset rules");
    fireEvent.click(view.getAllByRole("button", { name: "Close" }).at(-1)!);
    await act(() => flushRadixFocus());
    expect(document.activeElement === moreButton).toBe(true);
  });

  it("keeps the confirmed reset when the old profile stays in cache", async () => {
    const view = player();
    const key = profileKey("custom");
    await queryClient.invalidateQueries({ queryKey: key });
    more(view, "Reset rules");
    // The confirmation describes the starter rule the reset saves.
    expect(
      view.getByText(
        /one rule that moves towards an opponent, plus the fallback rules/,
      ),
    ).toBeTruthy();
    expect(mocks.save).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("button", { name: "Reset rules" }));
    expect(mocks.save).toHaveBeenCalledTimes(1);
    const starter = {
      conditions: [{ type: "distance_higher_than", value: 2 }],
      action: { type: "move_towards_opponent" },
    };
    expect(mocks.save.mock.lastCall?.[0]).toMatchObject({
      id: "custom",
      includeDefaultRules: true,
      rules: [starter],
    });
    await act(() => mocks.answerSave({ success: true, message: "AI rules saved" }));
    expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
    expect(view.getByText("AI rules reset")).toBeTruthy();
    expect(rows(view)[0]?.textContent).toContain("Move towards");
    fireEvent.click(view.getByRole("button", { name: "Add rule" }));
    fireEvent.click(view.getByRole("button", { name: "Discard" }));
    expect(rows(view)).toHaveLength(1);
    expect(rows(view)[0]?.textContent).toContain("Move towards");
    expect(view.queryByText("AI rules reset")).toBeNull();
  });

  it("clears the reset notice on a loadout switch", async () => {
    const view = player();
    more(view, "Reset rules");
    fireEvent.click(view.getByRole("button", { name: "Reset rules" }));
    await act(() => mocks.answerSave({ success: true, message: "AI rules saved" }));
    expect(view.getByText("AI rules reset")).toBeTruthy();
    view.rerender(editor(ownLimit, { aiProfileId: "other" }));
    expect(view.queryByText("AI rules reset")).toBeNull();
  });

  it("shows a reset refusal and prevents a reset over unsaved edits", async () => {
    const view = player();
    more(view, "Reset rules");
    fireEvent.click(view.getByRole("button", { name: "Reset rules" }));
    await act(() => mocks.answerSave({ success: false, message: "Not allowed" }));
    expect(view.getByText("Not allowed")).toBeTruthy();
    expect(rows(view)[0]?.textContent).toContain("End my turn");
    fireEvent.click(view.getByRole("button", { name: "Add rule" }));
    expect(view.queryByText("Not allowed")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "More" }));
    const reset = view.getByRole("button", { name: "Reset rules" });
    expect(isDisabled(reset)).toBe(true);
    // The reason shows beside Reset and describes it.
    const reason = view.getByText("Save or discard your changes to reset.");
    expect(reset.getAttribute("aria-describedby")).toBe(reason.id);
  });
});

describe("AI profile rule organization", () => {
  it("adds a rule after the custom rules, above the fallback rules, and opens it", () => {
    const view = mount();
    fireEvent.click(rows(view)[0]!);
    fireEvent.click(view.getByRole("button", { name: "Add rule" }));
    expect(rows(view).map((row) => row.getAttribute("aria-expanded"))).toEqual([
      "false",
      "true",
    ]);
    const rules = save(view).rules;
    expect(rules).toHaveLength(7);
    expect(rules[0]?.action.type).toBe("end_turn");
    expect(rules[1]?.action.type).toBe("move_towards_opponent");
    expect(
      rules.slice(-5).map(({ conditions, action }) => ({ conditions, action })),
    ).toEqual(getBackupRules());
  });

  it("inserts above the chosen rule in its group and focuses the new editor", async () => {
    const group = { id: "g", name: "Phase", note: "" };
    mocks.profile.rules[0]!.group = group;
    mocks.profile.rules.unshift(...custom(1));
    const view = mount();
    ruleMenu(view, 2, "Insert above");
    await act(() => flushRadixFocus());
    const inserted = rows(view)[1]!;
    expect(inserted.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(inserted);
    expect(save(view).rules.slice(1, 3)).toMatchObject([
      { group, action: { type: "move_towards_opponent" } },
      { group, action: { type: "end_turn" } },
    ]);
  });

  it("keeps the open rule open when it moves", () => {
    mocks.profile.rules.unshift(
      { conditions: [], action: ActionMoveTowardsOpponent.parse({}) },
      { conditions: [], action: ActionEndTurn.parse({}) },
    );
    const view = mount();
    fireEvent.click(rows(view)[1]!);
    ruleMenu(view, 2, "Move up");
    expect(rows(view)[0]?.getAttribute("aria-expanded")).toBe("true");
    expect(rows(view)[1]?.getAttribute("aria-expanded")).toBe("false");
    ruleMenu(view, 1, "Move down");
    expect(rows(view)[1]?.getAttribute("aria-expanded")).toBe("true");
  });

  it("folds named groups and saves them without changing rule priority", () => {
    mocks.profile.rules[0]!.group = {
      id: "g",
      name: "Boss phase",
      note: "Below half health",
    };
    const view = mount();
    expect(view.getByText("Below half health")).toBeTruthy();
    const heading = view.getByRole("button", { name: /^Boss phase/ });
    fireEvent.click(heading);
    expect(heading.getAttribute("aria-expanded")).toBe("false");
    expect(rows(view)).toHaveLength(0);
    fireEvent.click(heading);
    // A group's rules move to another group or none from their editor.
    fireEvent.click(rows(view)[0]!);
    choose(view, "Group", "No group");
    const rules = save(view).rules;
    expect(rules[0]?.group).toBeUndefined();
    expect(rules).toHaveLength(6);
  });

  it("says when a group's rules continue under a later heading", () => {
    mocks.profile.rules.unshift(
      AiRule.parse({
        conditions: [],
        action: ActionMoveTowardsOpponent.parse({}),
        group: { id: "g", name: "Phase", note: "" },
      }),
      AiRule.parse({ conditions: [], action: ActionMoveTowardsOpponent.parse({}) }),
    );
    mocks.profile.rules[2]!.group = { id: "g", name: "Phase", note: "" };
    const view = mount();
    expect(view.getByRole("button", { name: /^Phase$/ })).toBeTruthy();
    expect(view.getByRole("button", { name: /^Phase \(continued\)$/ })).toBeTruthy();
  });

  it("says which rules a folded group hides", () => {
    mocks.profile.rules.unshift({
      conditions: [],
      action: ActionMoveTowardsOpponent.parse({}),
    });
    mocks.profile.rules[0]!.group = { id: "g", name: "Phase", note: "" };
    mocks.profile.rules[1]!.group = { id: "g", name: "Phase", note: "" };
    const view = mount();
    const heading = view.getByRole("button", { name: /^Phase/ });
    expect(heading.textContent).not.toContain("rules 1–2");
    fireEvent.click(heading);
    expect(heading.textContent).toContain("rules 1–2");
  });

  it("keeps a group's heading in place while its rules change order", () => {
    mocks.profile.rules.unshift({
      conditions: [],
      action: ActionMoveTowardsOpponent.parse({}),
    });
    mocks.profile.rules[0]!.group = { id: "g", name: "Phase", note: "" };
    mocks.profile.rules[1]!.group = { id: "g", name: "Phase", note: "" };
    const view = mount();
    const heading = view.getByRole("button", { name: /^Phase/ });
    ruleMenu(view, 1, "Move down");
    expect(rows(view)[0]?.textContent).toContain("End my turn");
    expect(view.getByRole("button", { name: /^Phase/ })).toBe(heading);
  });

  it("marks a missing group name invalid and calls the group unnamed", () => {
    mocks.profile.rules[0]!.group = { id: "g", name: "Phase", note: "" };
    const view = mount();
    fireEvent.click(view.getByRole("button", { name: "Edit group Phase" }));
    const name = view.getByRole("textbox", { name: "Group name" });
    expect(name.getAttribute("aria-invalid")).toBeNull();
    // Spaces alone are no name either.
    for (const value of ["", "   "]) {
      fireEvent.change(name, { target: { value } });
      const alert = view.getByText("Give the group a name to save it.");
      expect(name.getAttribute("aria-invalid")).toBe("true");
      expect(name.getAttribute("aria-describedby")).toBe(alert.id);
    }
    fireEvent.click(view.getByRole("button", { name: "Done" }));
    expect(view.getByRole("button", { name: /^Unnamed group/ })).toBeTruthy();
    fireEvent.click(rows(view)[0]!);
    expect(view.getByRole("combobox", { name: "Group" }).textContent).toBe(
      "Unnamed group",
    );
  });

  it("renames a group and edits its note in place", () => {
    mocks.profile.rules[0]!.group = { id: "g", name: "Phase", note: "" };
    const view = mount();
    fireEvent.click(view.getByRole("button", { name: "Edit group Phase" }));
    const popover = view.getByRole("dialog", { name: "Edit group Phase" });
    fireEvent.change(within(popover).getByRole("textbox", { name: "Group note" }), {
      target: { value: "Below half health" },
    });
    const name = within(popover).getByRole("textbox", { name: "Group name" });
    fireEvent.change(name, { target: { value: "Boss phase" } });
    fireEvent.keyDown(name, { key: "Enter" });
    expect(view.queryByRole("textbox", { name: "Group name" })).toBeNull();
    expect(save(view).rules[0]?.group).toEqual({
      id: "g",
      name: "Boss phase",
      note: "Below half health",
    });
  });

  it("creates a new group with a rule after the custom rules", () => {
    const view = mount();
    fireEvent.click(view.getByRole("button", { name: "Add group" }));
    const rules = save(view).rules;
    expect(rules[0]?.action.type).toBe("end_turn");
    expect(rules[0]?.group).toBeUndefined();
    expect(rules[1]?.group?.name).toBe("New group");
  });

  it("keeps a rule open and focused when it moves into a folded group", () => {
    mocks.profile.rules.unshift({
      conditions: [],
      action: ActionMoveTowardsOpponent.parse({}),
    });
    mocks.profile.rules[1]!.group = { id: "g", name: "Phase", note: "" };
    const view = mount();
    fireEvent.click(view.getByRole("button", { name: /^Phase/ }));
    fireEvent.click(rows(view)[0]!);
    choose(view, "Group", "Phase");
    expect(rows(view)).toHaveLength(2);
    expect(rows(view)[0]?.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(rows(view)[0]!);
  });

  it("hands focus to Add rule when the next rule is folded away", () => {
    mocks.profile.rules.splice(1, 0, {
      conditions: [],
      action: ActionMoveTowardsOpponent.parse({}),
      group: { id: "g", name: "Phase", note: "" },
    });
    const view = mount();
    fireEvent.click(view.getByRole("button", { name: /^Phase/ }));
    ruleMenu(view, 1, "Delete rule");
    expect(document.activeElement).toBe(view.getByRole("button", { name: "Add rule" }));
  });

  it("moves focus to the group's first rule when it is ungrouped", () => {
    mocks.profile.rules[0]!.group = { id: "g", name: "Phase", note: "" };
    const view = mount();
    view.getByRole("button", { name: "Ungroup Phase" }).focus();
    fireEvent.click(view.getByRole("button", { name: "Ungroup Phase" }));
    expect(document.activeElement).toBe(rows(view)[0]!);
  });

  it("ungroups a group while retaining its rules", () => {
    mocks.profile.rules[0]!.group = { id: "g", name: "Phase", note: "Buff" };
    mocks.profile.rules.splice(1, 0, {
      conditions: [],
      action: ActionMoveTowardsOpponent.parse({}),
      // A second group of the same name is still another group.
      group: { id: "h", name: "Phase", note: "" },
    });
    const view = mount();
    fireEvent.click(view.getAllByRole("button", { name: /^Ungroup Phase/ })[0]!);
    // Other groups stay as they were.
    expect(view.getAllByRole("button", { name: /^Ungroup Phase/ })).toHaveLength(1);
    const rules = save(view).rules;
    expect(rules[0]?.group).toBeUndefined();
    expect(rules[0]?.action.type).toBe("end_turn");
    expect(rules[1]?.group).toEqual({ id: "h", name: "Phase", note: "" });
    expect(rules).toHaveLength(7);
  });
});

describe("AI coordinate editor", () => {
  beforeEach(() => {
    mocks.profile.rules[0]!.action = ActionMoveTowardsOpponent.parse({
      target: "COORDINATE",
      coordinates: { longitude: 0, latitude: 4 },
    });
  });
  const changeCoordinate = (view: View, name: string, value: string) =>
    fireEvent.input(view.getByRole("spinbutton", { name }), { target: { value } });

  it("loads and saves X/Y coordinates, including zero", () => {
    const view = mount();
    expect(rows(view)[0]?.textContent).toContain("Move towards tile (0, 4)");
    fireEvent.click(rows(view)[0]!);
    expect(
      (view.getByRole("spinbutton", { name: "X (column)" }) as HTMLInputElement).value,
    ).toBe("0");
    changeCoordinate(view, "Y (row)", "7");
    expect(save(view).rules[0]!.action).toMatchObject({
      target: "COORDINATE",
      coordinates: { longitude: 0, latitude: 7 },
    });
  });

  it.each(["", "-1", "1.5"])(
    "shows validation and prevents saving invalid X=%s",
    (value) => {
      const view = mount();
      fireEvent.click(rows(view)[0]!);
      changeCoordinate(view, "X (column)", value);
      expect(view.getByRole("alert").textContent).toContain(
        "non-negative whole number",
      );
      fireEvent.click(saveButton(view));
      expect(mocks.save).not.toHaveBeenCalled();
      changeCoordinate(view, "X (column)", "2");
      expect(save(view).rules[0]!.action).toMatchObject({
        coordinates: { longitude: 2, latitude: 4 },
      });
    },
  );

  it("asks for a tile when the target becomes a tile", () => {
    mocks.profile.rules[0]!.action = ActionMoveTowardsOpponent.parse({});
    const view = mount();
    fireEvent.click(rows(view)[0]!);
    choose(view, "Target", "A chosen tile");
    expect(view.getByRole("spinbutton", { name: "Y (row)" })).toBeTruthy();
    expect(save(view).rules[0]!.action).toMatchObject({
      target: "COORDINATE",
      coordinates: { longitude: 0, latitude: 0 },
    });
  });
});

describe("AI action pickers", () => {
  beforeEach(() => {
    mocks.profile.rules[0]!.action = ActionUseSpecificJutsu.parse({ jutsuId: "fire" });
  });
  const jutsus = [
    { jutsuId: "fire", jutsu: usable("Fire Ball") },
    { jutsuId: "water", jutsu: usable("Water Wall") },
  ];
  /** Open the first rule with the supplied selectable jutsu definitions. */
  const picker = (options = jutsus, comboActionNames?: Record<string, string>) => {
    const view = mount({ comboActionNames }, { jutsus: options });
    fireEvent.click(rows(view)[0]!);
    return view;
  };
  it("searches names case-insensitively, selects a result and saves its ID", async () => {
    const view = picker();
    fireEvent.click(view.getByRole("combobox", { name: "Jutsu" }));
    const search = view.getByRole("combobox", { name: "Search jutsu" });
    await waitFor(() => expect(document.activeElement).toBe(search));
    fireEvent.change(search, { target: { value: "WATER" } });
    await waitFor(() =>
      expect(view.queryByRole("option", { name: "Fire Ball" })).toBeNull(),
    );
    fireEvent.click(view.getByRole("option", { name: "Water Wall" }));
    expect(view.queryByPlaceholderText("Search jutsu...")).toBeNull();
    expect(view.getByRole("combobox", { name: "Jutsu" }).textContent).toContain(
      "Water Wall",
    );
    expect(rows(view)[0]?.textContent).toContain("Use Water Wall on a random opponent");
    expect(save(view).rules[0]?.action).toMatchObject({ jutsuId: "water" });
  });
  it("shows an empty search and recovers when the query is cleared", async () => {
    const view = picker();
    fireEvent.click(view.getByRole("combobox", { name: "Jutsu" }));
    fireEvent.change(view.getByPlaceholderText("Search jutsu..."), {
      target: { value: "missing" },
    });
    await waitFor(() => expect(view.getByText("No jutsu found.")).toBeTruthy());
    fireEvent.change(view.getByPlaceholderText("Search jutsu..."), {
      target: { value: "" },
    });
    await waitFor(() => expect(view.getAllByRole("option")).toHaveLength(2));
  });
  it("keeps unavailable saved IDs without adding them to the options", () => {
    const view = picker([jutsus[1]!]);
    expect(view.getByRole("combobox", { name: "Jutsu" }).textContent).toContain(
      "Selected jutsu unavailable",
    );
    fireEvent.click(view.getByRole("combobox", { name: "Jutsu" }));
    expect(view.getAllByRole("option")).toHaveLength(1);
    expect(view.queryByRole("option", { name: "Fire Ball" })).toBeNull();
    // Edit something else so the saved ID is saved again.
    fireEvent.keyDown(view.getByRole("combobox", { name: "Jutsu" }), {
      key: "Escape",
    });
    choose(view, "Target", "The closest opponent");
    expect(save(view).rules[0]?.action).toMatchObject({ jutsuId: "fire" });
  });
  it("names a saved jutsu the loadout does not equip", () => {
    const view = picker([jutsus[1]!], { fire: "Fire Ball" });
    expect(view.getByRole("combobox", { name: "Jutsu" }).textContent).toContain(
      "Not equipped: Fire Ball",
    );
  });
  it("explains why a new item action has no choices", () => {
    const view = mount();
    fireEvent.click(rows(view)[0]!);
    choose(view, "Action", "Use an item");
    const item = view.getByRole("combobox", { name: "Item" });
    expect(isDisabled(item)).toBe(true);
    expect(item.textContent).toBe("No equipped items");
  });

  it("names a saved item that is not equipped", () => {
    mocks.profile.rules[0]!.action = ActionUseSpecificItem.parse({ itemId: "pill" });
    const view = picker(jutsus, { pill: "Chakra Pill" });
    const item = view.getByRole("combobox", { name: "Item" });
    expect(item.textContent).toContain("Not equipped: Chakra Pill");
    // No item can replace it.
    expect(isDisabled(item)).toBe(true);
  });

  it("deduplicates owned copies and handles an empty loadout", async () => {
    const view = picker([jutsus[0]!, jutsus[0]!]);
    fireEvent.click(view.getByRole("combobox", { name: "Jutsu" }));
    expect(view.getAllByRole("option")).toHaveLength(1);
    await act(async () => {
      cleanup();
      await flushRadixFocus();
    });
    const empty = picker([]);
    fireEvent.click(empty.getByRole("combobox", { name: "Jutsu" }));
    expect(empty.getByText("No jutsu found.")).toBeTruthy();
  });
  it("starts a new action with its defaults when the action changes", () => {
    const view = picker();
    choose(view, "Action", "Use my strongest jutsu with an effect");
    choose(view, "Effect", "Heal");
    choose(view, "Target", "Myself");
    expect(rows(view)[0]?.textContent).toContain(
      "Use my strongest jutsu with heal on myself",
    );
    expect(save(view).rules[0]?.action).toMatchObject({
      type: "use_highest_power_jutsu",
      effect: "heal",
      target: "SELF",
    });
  });
  /** Exercise label fallbacks with available, untagged, and unknown saved references. */
  const comboPicker = () => {
    mocks.profile.rules[0]!.action = ActionSpecificCombo.parse({
      comboIds: ["fire", "pill", "missing", "water"],
    });
    const view = mount(
      {
        comboActionNames: {
          fire: "Fire Ball",
          pill: "Chakra Pill",
          water: "Water Wall",
        },
      },
      { jutsus: [jutsus[1]!] },
    );
    fireEvent.click(rows(view)[0]!);
    return view;
  };
  it("names unavailable combo selections without offering them or discarding saved IDs", () => {
    const view = comboPicker();
    expect(rows(view)[0]?.textContent).toContain(
      "Use the combo Fire Ball → Chakra Pill → an unavailable step → Water Wall",
    );
    expect(
      view.getByRole("button", { name: "Remove Not equipped: Fire Ball" }),
    ).toBeTruthy();
    expect(
      view.getByRole("button", { name: "Remove Not equipped: Chakra Pill" }),
    ).toBeTruthy();
    expect(
      view.getByRole("button", { name: "Remove Unavailable action" }),
    ).toBeTruthy();
    expect(view.queryByText("missing")).toBeNull();
    fireEvent.click(view.getByRole("combobox", { name: "Combo steps" }));
    expect(view.getAllByRole("option").map((option) => option.textContent)).toEqual([
      "Water Wall",
    ]);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    choose(view, "Target", "The closest opponent");
    expect(save(view).rules[0]?.action).toMatchObject({
      comboIds: ["fire", "pill", "missing", "water"],
    });
  });
  it("removes unavailable combo actions only when requested", () => {
    const view = comboPicker();
    fireEvent.click(
      view.getByRole("button", { name: "Remove Not equipped: Fire Ball" }),
    );
    expect(save(view).rules[0]?.action).toMatchObject({
      comboIds: ["pill", "missing", "water"],
    });
  });
  it.each([false, true])(
    "retains supplied combo choices for staff and companion editors (controlled=%s)",
    (controlled) => {
      mocks.role = controlled ? "USER" : "CONTENT-ADMIN";
      mocks.profile.rules[0]!.action = ActionSpecificCombo.parse({
        comboIds: ["fire"],
      });
      const onSave = vi.fn();
      const view = mount(
        {
          configuration: controlled
            ? { profile: mocks.profile, isSaving: false, onSave }
            : undefined,
        },
        { jutsus },
      );
      fireEvent.click(rows(view)[0]!);
      expect(view.getByRole("button", { name: "Remove Fire Ball" })).toBeTruthy();
      fireEvent.click(view.getByRole("combobox", { name: "Combo steps" }));
      expect(view.getAllByRole("option")).toHaveLength(2);
      fireEvent.click(view.getByRole("option", { name: "Water Wall" }));
      fireEvent.click(saveButton(view));
      expect(
        (controlled ? onSave : mocks.save).mock.lastCall?.[0].rules[0]?.action,
      ).toMatchObject({ comboIds: ["fire", "water"] });
    },
  );
});

describe("AI rule conditions and order", () => {
  it("edits, adds and removes a rule's conditions", () => {
    mocks.profile.rules[0]!.conditions = [
      ConditionDistanceHigherThan.parse({ value: 3 }),
      ConditionPlayerWithinRange.parse({ minRange: 0, maxRange: 3 }),
    ];
    const view = mount();
    expect(rows(view)[0]?.textContent).toContain(
      "When a random opponent is at least 2 steps away (3 tiles edge to edge if either fighter spans multiple tiles) and an enemy player is 0 to 3 tiles away",
    );
    fireEvent.click(rows(view)[0]!);
    // Steps leave out the fighter's own tile, which the stored distance counts.
    const steps = view.getByRole("spinbutton", { name: "Condition 1 steps" });
    expect((steps as HTMLInputElement).value).toBe("2");
    expect(steps.parentElement?.textContent).toContain("steps away");
    fireEvent.input(steps, { target: { value: "1" } });
    expect(steps.parentElement?.textContent).toContain("step away");
    expect(view.getByText(/at least 2 tiles edge to edge/)).toBeTruthy();
    expect(steps.parentElement?.textContent).not.toContain("steps away");
    fireEvent.input(steps, { target: { value: "4" } });
    fireEvent.input(
      view.getByRole("spinbutton", { name: "Condition 2 minimum range" }),
      {
        target: { value: "4" },
      },
    );
    expect(view.getByRole("alert").textContent).toContain(
      "Minimum range must not exceed maximum range",
    );
    fireEvent.input(
      view.getByRole("spinbutton", { name: "Condition 2 minimum range" }),
      {
        target: { value: "1" },
      },
    );
    expect(save(view).rules[0]?.conditions).toMatchObject([
      { type: "distance_higher_than", value: 5 },
      { type: "player_within_range", minRange: 1, maxRange: 3 },
    ]);
    fireEvent.click(
      view.getByRole("button", { name: "Remove condition 1: Far from a target" }),
    );
    choose(view, "Add condition", "Low health");
    expect(save(view).rules[0]?.conditions).toMatchObject([
      { type: "player_within_range", minRange: 1, maxRange: 3 },
      { type: "health_below", value: 10 },
    ]);
  });

  it("keeps a health threshold above full health valid while the rule is open", () => {
    mocks.profile.rules[0]!.conditions = [ConditionHealthBelow.parse({ value: 101 })];
    const view = mount();
    fireEvent.click(rows(view)[0]!);
    choose(view, "Add condition", "No summon out");
    expect(save(view).rules[0]?.conditions[0]).toMatchObject({
      type: "health_below",
      value: 101,
    });
  });

  it("keeps minimum power within 0 to 100", () => {
    mocks.profile.rules[0]!.conditions = [
      ConditionHasEffect.parse({ effectType: "stun" }),
    ];
    const view = mount();
    fireEvent.click(rows(view)[0]!);
    const input = view.getByRole("spinbutton", { name: "Condition 1 minimum power" });
    expect(input.getAttribute("min")).toBe("0");
    expect(input.getAttribute("max")).toBe("100");
  });

  it("offers only the targets a rule can reach", () => {
    mocks.profile.rules[0]!.conditions = [
      ConditionDistanceHigherThan.parse({ value: 3 }),
      ConditionTargetHasEffect.parse({}),
    ];
    mocks.profile.rules[0]!.action = ActionMoveTowardsOpponent.parse({});
    const view = mount();
    fireEvent.click(rows(view)[0]!);
    const moveTargets = options(view, "Target");
    expect(moveTargets).not.toContain("Myself");
    expect(moveTargets).not.toContain("The barrier between us");
    expect(moveTargets.some((name) => name?.includes("free tile"))).toBe(false);
    expect(moveTargets).toContain("A chosen tile");
    // A fighter is its own closest ally, so moving there goes nowhere.
    expect(moveTargets).not.toContain("The closest ally (myself)");
    const conditionTargets = options(view, "Condition 1 target");
    expect(conditionTargets).not.toContain("The barrier between us");
    expect(conditionTargets.some((name) => name?.includes("free tile"))).toBe(false);
    // A distance to yourself is always zero.
    expect(conditionTargets).not.toContain("Myself");
    expect(conditionTargets).not.toContain("The closest ally (myself)");
    expect(conditionTargets).toContain("The closest opponent");
    // An effect check can look at the fighter itself, never at a barrier.
    const effectTargets = options(view, "Condition 2 target");
    expect(effectTargets).toContain("I");
    expect(effectTargets).not.toContain("The barrier blocking the closest opponent");
  });

  it("lists targets myself, opponents, allies, then tiles, and effects alphabetically", () => {
    mocks.profile.rules[0]!.conditions = [
      ConditionTargetHasEffect.parse({ target: "SELF", effectType: "poison" }),
    ];
    mocks.profile.rules[0]!.action = ActionUseSpecificJutsu.parse({});
    const view = mount();
    fireEvent.click(rows(view)[0]!);
    // The fighter itself reads as the subject of its own effect check.
    expect(view.getByRole("combobox", { name: "Condition 1 target" }).textContent).toBe(
      "I",
    );
    expect(view.getByText("have")).toBeTruthy();
    const targets = options(view, "Target");
    expect(targets.slice(0, 7)).toEqual([
      "Myself",
      "The closest opponent",
      "A random opponent",
      "The opponent with the least health",
      "The opponent with the most max health",
      "The opponent with the most aggro",
      "The opponent with the least aggro",
    ]);
    expect(targets.at(-1)).toBe("A chosen tile");
    const effects = options(view, "Condition 1 effect");
    expect(effects).toEqual([...effects].sort((a, b) => a.localeCompare(b)));
  });

  it("keeps a saved target the pickers no longer offer", () => {
    mocks.profile.rules[0]!.action = ActionUseSpecificJutsu.parse({
      target: "BARRIER_BETWEEN",
    });
    const view = mount();
    fireEvent.click(rows(view)[0]!);
    expect(view.getByRole("combobox", { name: "Target" }).textContent).toBe(
      "The barrier between us",
    );
  });

  it("swaps neighbouring custom rules and keeps the fallback rules last", () => {
    mocks.profile.rules.splice(1, 0, {
      conditions: [],
      action: ActionMoveTowardsOpponent.parse({}),
    });
    const view = mount();
    ruleMenu(view, 2, "Move up");
    const rules = save(view).rules;
    expect(rules.slice(0, 2).map((rule) => rule.action.type)).toEqual([
      "move_towards_opponent",
      "end_turn",
    ]);
    expect(
      rules.slice(-5).map(({ conditions, action }) => ({ conditions, action })),
    ).toEqual(getBackupRules());
    // Moving it back restores the saved order, so nothing is left to save.
    ruleMenu(view, 1, "Move down");
    expect(view.queryByRole("button", { name: "Save rules" })).toBeNull();
  });

  it("deletes a rule and moves focus to a neighbouring one", () => {
    mocks.profile.rules.splice(1, 0, {
      conditions: [],
      action: ActionMoveTowardsOpponent.parse({}),
    });
    const view = mount();
    ruleMenu(view, 1, "Delete rule");
    expect(document.activeElement).toBe(rows(view)[0]!);
    const rules = save(view).rules;
    expect(rules).toHaveLength(6);
    expect(rules[0]?.action.type).toBe("move_towards_opponent");
    ruleMenu(view, 1, "Delete rule");
    expect(document.activeElement).toBe(view.getByRole("button", { name: "Add rule" }));
  });
});

it.each([
  ["custom", NPC_AI_PROFILE_MAX_RULES],
  ["Default", AI_PROFILE_MAX_RULES],
] as const)(
  "counts fallback rules toward the %s limit on the NPC page",
  (id, limit) => {
    mocks.profile.rules = [
      ...custom(limit - getBackupRules().length - 1),
      ...getBackupRules(),
    ];
    const view = mount(
      { maxTotalRules: NPC_AI_PROFILE_MAX_RULES },
      { userId: "bot", aiProfileId: id },
    );
    const count = (n: number) => `${n} of ${limit} rules, fallback rules included`;
    expect(view.getByText(count(limit - 1))).toBeDefined();
    fireEvent.click(view.getByRole("button", { name: "Add rule" }));
    expect(view.getByText(count(limit))).toBeDefined();
    expect(isDisabled(view.getByRole("button", { name: "Add rule" }))).toBe(true);
    expect(isDisabled(view.getByRole("button", { name: "Add group" }))).toBe(true);
    expect(save(view).rules).toHaveLength(limit);
  },
);

it("rejects an NPC draft exceeding the total limit beside Save", () => {
  mocks.profile.rules = [
    ...custom(NPC_AI_PROFILE_MAX_RULES - getBackupRules().length + 2),
    ...getBackupRules(),
  ];
  const view = mount({ maxTotalRules: NPC_AI_PROFILE_MAX_RULES }, { userId: "bot" });
  ruleMenu(view, 1, "Delete rule");
  fireEvent.click(saveButton(view));
  expect(mocks.save).not.toHaveBeenCalled();
  expect(view.getByRole("alert").textContent).toBe("Maximum of 50 rules allowed");
  // Discarding the draft discards its rejection.
  fireEvent.click(view.getByRole("button", { name: "Discard" }));
  expect(view.queryByRole("alert")).toBeNull();
});

it("shows a companion's saved receipt until it saves again or is edited", () => {
  const profile = { includeDefaultRules: true, rules: mocks.profile.rules };
  const component = (isSaving: boolean) =>
    companion({
      profile,
      isSaving,
      feedback: { success: true, message: "Saved" },
    });
  const view = render(component(false));
  const bar = view.getByRole("region", { name: "Save rules" });
  expect(within(bar).getByText("Saved")).toBeTruthy();
  view.rerender(component(true));
  expect(view.queryByText("Saved")).toBeNull();
  view.rerender(component(false));
  fireEvent.click(view.getByRole("button", { name: "Add rule" }));
  expect(view.queryByText("Saved")).toBeNull();
});

it("confirms a companion's save from the floating bar in a toast", () => {
  layout.restore();
  layout = installLayoutObserver(() => false);
  const profile = { includeDefaultRules: true, rules: mocks.profile.rules };
  const feedback = { success: true, message: "Saved" };
  const view = render(companion({ profile }));
  fireEvent.click(view.getByRole("button", { name: "Add rule" }));
  fireEvent.click(floatingSave());
  view.rerender(companion({ profile, feedback }));
  expect(toast.showMutationToast).toHaveBeenCalledTimes(1);
  expect(toast.showMutationToast).toHaveBeenCalledWith(feedback);
});

it.each([
  ["the editor", 1],
  ["the owner", 3],
])("shows no toast for another save after %s refused a floating one", (_, limit) => {
  layout.restore();
  layout = installLayoutObserver(() => false);
  const profile = { includeDefaultRules: false, rules: custom(3) };
  const onSave = vi.fn();
  const component = (feedback?: { success: boolean; message: string }) =>
    companion({ profile, onSave, feedback }, { maxTotalRules: limit });
  const view = render(component());
  ruleMenu(view, 1, "Delete rule");
  fireEvent.click(floatingSave());
  const isSent = limit === 3;
  expect(onSave).toHaveBeenCalledTimes(isSent ? 1 : 0);
  if (isSent) view.rerender(component({ success: false, message: "No" }));
  const receipt = { success: true, message: "Species updated" };
  view.rerender(component(receipt));
  expect(toast.showMutationToast).not.toHaveBeenCalledWith(receipt);
});

it("drops a companion's refusal with the draft, but shows the next one", () => {
  const profile = { includeDefaultRules: true, rules: mocks.profile.rules };
  const refuse = () =>
    companion({ profile, feedback: { success: false, message: "No" } });
  const view = render(companion({ profile }));
  fireEvent.click(view.getByRole("button", { name: "Add rule" }));
  view.rerender(refuse());
  expect(view.getAllByText("No").length).toBeGreaterThan(0);
  fireEvent.click(view.getByRole("button", { name: "Discard" }));
  expect(view.queryByText("No")).toBeNull();
  view.rerender(refuse());
  expect(view.getAllByText("No").length).toBeGreaterThan(0);
});

it("keeps the save bar in place inside a dialog, which would cover a floating copy", () => {
  layout.restore();
  layout = installLayoutObserver(() => false);
  const view = render(<div role="dialog">{companion()}</div>);
  fireEvent.click(view.getByRole("button", { name: "Add rule" }));
  expect(isFloating()).toBe(false);
});

it("treats a companion's confirmed draft as saved before its profile reloads", () => {
  const onSave = vi.fn();
  const profile = { includeDefaultRules: true, rules: mocks.profile.rules };
  const view = render(companion({ profile, onSave }));
  fireEvent.click(view.getByRole("button", { name: "Add rule" }));
  fireEvent.click(saveButton(view));
  view.rerender(companion({ profile: onSave.mock.lastCall?.[0], onSave }));
  expect(view.queryByRole("button", { name: "Discard" })).toBeNull();
  expect(rows(view)).toHaveLength(2);
  fireEvent.click(view.getByRole("button", { name: "Add rule" }));
  fireEvent.click(view.getByRole("button", { name: "Discard" }));
  expect(rows(view)).toHaveLength(2);
  expect(view.queryByRole("button", { name: "Discard" })).toBeNull();
});

describe("basic actions", () => {
  const withAction = (action: AiRuleType["action"]) => {
    mocks.profile.rules[0]!.action = action;
    const view = mount();
    fireEvent.click(rows(view)[0]!);
    return view;
  };

  it("names a basic action and asks for no target when it acts on the fighter", () => {
    const view = withAction(ActionEndTurn.parse({}));
    choose(view, "Action", "Use a basic action");
    expect(rows(view)[0]?.textContent).toContain("Use Offensive Stance");
    expect(view.queryByRole("combobox", { name: "Target" })).toBeNull();
    choose(view, "Basic action", "Clear");
    expect(rows(view)[0]?.textContent).toContain("Use Clear on the closest opponent");
    expect(view.getByRole("combobox", { name: "Target" })).toBeTruthy();
    expect(save(view).rules[0]?.action).toMatchObject({
      type: "use_basic_action",
      actionId: "clear",
      target: "CLOSEST_OPPONENT",
    });
  });

  it("aims Replacement Technique at tiles only", () => {
    const view = withAction(ActionUseBasicAction.parse({ actionId: "basicHeal" }));
    choose(view, "Basic action", "Replacement Technique");
    expect(options(view, "Target")).toEqual([
      "The free tile closest to an opponent",
      "The free tile closest to me",
      "A chosen tile",
    ]);
    expect(save(view).rules[0]?.action).toMatchObject({
      actionId: "replacementTechnique",
      target: "EMPTY_GROUND_CLOSEST_TO_OPPONENT",
    });
  });
});

describe("aiming a chosen jutsu", () => {
  const pick = (name: string) => {
    mocks.profile.rules[0]!.action = ActionUseSpecificJutsu.parse({});
    const view = mount(
      {},
      {
        jutsus: [
          {
            jutsuId: "jump",
            jutsu: usable("Jump", "EMPTY_GROUND", 5, "AOE_CIRCLE_SPAWN"),
          },
          { jutsuId: "guard", jutsu: usable("Guard", "SELF") },
          { jutsuId: "fire", jutsu: usable("Fire Ball") },
          { jutsuId: "mend", jutsu: usable("Mend", "ALLY") },
          { jutsuId: "slash", jutsu: usable("Slash", "OTHER_USER") },
          {
            jutsuId: "burst",
            jutsu: usable("Burst", "OTHER_USER", 3, "AOE_CIRCLE_SPAWN"),
          },
          { jutsuId: "potion", jutsu: usable("Potion", "CHARACTER", 0) },
          { jutsuId: "everyone", jutsu: usable("Everyone", "CHARACTER", 0, "ALL") },
          { jutsuId: "sweep", jutsu: usable("Sweep", "EMPTY_GROUND", 0, "ALL") },
        ],
      },
    );
    fireEvent.click(rows(view)[0]!);
    const choice = (next: string) => {
      fireEvent.click(view.getByRole("combobox", { name: "Jutsu" }));
      fireEvent.click(view.getByRole("option", { name: next }));
    };
    choice(name);
    return { view, choice };
  };

  it.each([
    ["Jump", "EMPTY_GROUND_CLOSEST_TO_OPPONENT"],
    ["Guard", "SELF"],
    ["Fire Ball", "RANDOM_OPPONENT"],
    ["Mend", "CLOSEST_ALLY"],
    ["Slash", "RANDOM_OPPONENT"],
    ["Potion", "SELF"],
    ["Everyone", "RANDOM_OPPONENT"],
  ])("aims %s at %s", (name, target) => {
    expect(save(pick(name).view).rules[0]?.action).toMatchObject({ target });
  });

  it("turns from the fighter itself to an opponent for a jutsu used on others", () => {
    const { view, choice } = pick("Guard");
    choice("Fire Ball");
    expect(save(view).rules[0]?.action).toMatchObject({ target: "CLOSEST_OPPONENT" });
  });

  it.each([
    ["Mend", "A random ally (can be me)", "Fire Ball", "CLOSEST_OPPONENT"],
    ["Fire Ball", "The closest opponent under protection", "Mend", "CLOSEST_ALLY"],
    ["Fire Ball", "A chosen tile", "Mend", "COORDINATE"],
    ["Mend", "A random ally (can be me)", "Slash", "CLOSEST_OPPONENT"],
    ["Jump", "The free tile closest to an opponent", "Burst", "CLOSEST_OPPONENT"],
    ["Jump", "The free tile closest to me", "Everyone", "CLOSEST_OPPONENT"],
    ["Jump", "The free tile closest to me", "Sweep", "EMPTY_GROUND_CLOSEST_TO_SELF"],
  ])("from %s at %s, aims %s at %s", (first, chosen, next, target) => {
    const { view, choice } = pick(first);
    choose(view, "Target", chosen);
    choice(next);
    expect(save(view).rules[0]?.action).toMatchObject({ target });
  });

  it("keeps a tile the player chose and turns back to a fighter for other jutsu", () => {
    const { view, choice } = pick("Jump");
    choose(view, "Target", "The free tile closest to me");
    choice("Jump");
    expect(save(view).rules[0]?.action).toMatchObject({
      target: "EMPTY_GROUND_CLOSEST_TO_SELF",
    });
    choice("Fire Ball");
    expect(save(view).rules[0]?.action).toMatchObject({ target: "CLOSEST_OPPONENT" });
  });
});

it("aims an item without reach at the fighter itself", () => {
  mocks.profile.rules[0]!.action = ActionUseSpecificItem.parse({});
  const view = mount(
    {},
    { items: [{ itemId: "pill", item: usable("Soldier Pill", "CHARACTER", 0) }] },
  );
  fireEvent.click(rows(view)[0]!);
  choose(view, "Item", "Soldier Pill");
  expect(save(view).rules[0]?.action).toMatchObject({ itemId: "pill", target: "SELF" });
});

it.each(["COORDINATES", "ALL"])(
  "starts a zero-range %s ground pattern on the caster and keeps a chosen aim",
  (method) => {
    mocks.profile.rules[0]!.action = ActionUseSpecificItem.parse({});
    const item = usable("Quake", "GROUND", 0, method);
    const view = mount({}, { items: [{ itemId: "quake", item }] });
    fireEvent.click(rows(view)[0]!);
    choose(view, "Item", "Quake");
    expect(save(view).rules[0]?.action).toMatchObject({ target: "SELF" });
    choose(view, "Target", "A random opponent");
    expect(view.getByText(/If a pattern starts at the target/)).toBeTruthy();
    expect(view.queryByText(/does not suit/)).toBeNull();
    expect(save(view).rules[0]?.action).toMatchObject({ target: "RANDOM_OPPONENT" });
  },
);

it("says when a chosen target does not suit the jutsu", () => {
  mocks.profile.rules[0]!.action = ActionUseSpecificJutsu.parse({
    jutsuId: "guard",
    target: "SELF",
  });
  const view = mount(
    {},
    { jutsus: [{ jutsuId: "guard", jutsu: usable("Guard ", "SELF") }] },
  );
  fireEvent.click(rows(view)[0]!);
  expect(view.queryByText(/does not suit/)).toBeNull();
  choose(view, "Target", "The closest opponent");
  const note = view.getByText(/This target does not suit Guard\./);
  expect(
    view.getByRole("combobox", { name: "Target" }).getAttribute("aria-describedby"),
  ).toBe(note.id);
  // Above the choice, where the save bar does not cover it.
  expect(
    note.compareDocumentPosition(view.getByRole("combobox", { name: "Target" })),
  ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
});

describe("aiming the strongest action with an effect", () => {
  it.each(["jutsu", "item", "action"])(
    "offers only effects a player's strongest %s can use",
    (kind) => {
      const view = mount({ maxCustomRules: AI_PROFILE_MAX_RULES });
      fireEvent.click(rows(view)[0]!);
      choose(view, "Action", `Use my strongest ${kind} with an effect`);
      const effects = options(view, "Effect");
      expect(effects).toContain("Damage");
      expect(effects).not.toContain("Summon");
      expect(effects.includes("Move")).toBe(kind === "action");
    },
  );

  it("keeps a blocked saved effect visible until replaced, without limiting conditions", () => {
    mocks.profile.rules[0]!.action = ActionWithHighestPowerJutsuEffect.parse({
      effect: "move",
    });
    mocks.profile.rules[0]!.conditions = [ConditionHasEffect.parse({})];
    const view = mount({ maxCustomRules: AI_PROFILE_MAX_RULES });
    fireEvent.click(rows(view)[0]!);
    const effect = view.getByRole("combobox", { name: "Effect" });
    expect(effect.textContent).toBe("Move");
    const warning = /Battles skip this rule. Choose another effect or action/;
    expect(effect.getAttribute("aria-describedby")).toBe(view.getByText(warning).id);
    expect(options(view, "Effect")).not.toContain("Move");
    expect(options(view, "Condition 1 effect")).toContain("Summon");
    choose(view, "Effect", "Heal");
    expect(view.queryByText(warning)).toBeNull();
    expect(save(view).rules[0]?.action).toMatchObject({ effect: "heal" });
  });

  it("lets staff search for a summoning or movement jutsu on an NPC", () => {
    mocks.profile.rules[0]!.action = ActionWithHighestPowerJutsuEffect.parse({});
    const view = mount({ maxTotalRules: NPC_AI_PROFILE_MAX_RULES });
    fireEvent.click(rows(view)[0]!);
    const effects = options(view, "Effect");
    expect(effects).toContain("Move");
    expect(effects).toContain("Summon");
  });

  const pick = (effects: string[], isCompanion = false) => {
    mocks.profile.rules[0]!.action = ActionWithEffectHighestPower.parse({});
    const view = mount(isCompanion ? { availableActionEffects: effects } : {});
    fireEvent.click(rows(view)[0]!);
    for (const effect of effects)
      choose(view, "Effect", capitalizeFirstLetter(effectLabel(effect)));
    return view;
  };

  it.each([
    [["heal"], false, "SELF"],
    [["move"], false, "EMPTY_GROUND_CLOSEST_TO_OPPONENT"],
    [["heal", "damage"], false, "CLOSEST_OPPONENT"],
    [["heal", "stun"], false, "CLOSEST_OPPONENT"],
    [["heal", "lifesteal"], false, "CLOSEST_OPPONENT"],
    [["heal", "drain"], false, "CLOSEST_OPPONENT"],
    [["heal", "copy"], false, "CLOSEST_OPPONENT"],
    // Its only jutsu is added when a battle starts, so no jutsu record shows this.
    [["activatesagemode"], false, "SELF"],
    [["diffuse"], false, "SELF"],
    [["injectjutsus"], false, "SELF"],
    [["debuffprevent"], false, "RANDOM_OPPONENT"],
    [["heal", "debuffprevent"], false, "SELF"],
    // Actions with these are for either side, but not for a free tile.
    [["increasedamagegiven"], false, "RANDOM_OPPONENT"],
    [["heal", "increasedamagegiven"], false, "SELF"],
    [["move", "increasedamagegiven"], false, "CLOSEST_OPPONENT"],
    // So is any effect the table does not name.
    [["move", "stealth"], false, "CLOSEST_OPPONENT"],
    // A companion's stances are for itself.
    [["increasedamagegiven"], true, "SELF"],
    [["decreasedamagetaken"], true, "SELF"],
  ])("after choosing %j (companion: %j) is %s", (effects, isCompanion, target) => {
    const view = pick(effects, isCompanion);
    expect(view.queryByText(/does not suit/)).toBeNull();
    expect(save(view).rules[0]?.action).toMatchObject({ target });
  });

  it.each([
    ["heal", "Most actions with Heal are for the fighter using them."],
    ["damage", "Most actions with Damage are for another fighter."],
    ["move", "Most actions with Move are for a free tile."],
    // The strongest one can be for either side, so the editor must not pick one.
    [
      "debuffprevent",
      "Actions with Debuff prevent can be for the fighter using them or",
    ],
    ["stealth", "Actions with Stealth can be for the fighter using them or"],
  ])("says who actions with %s are for, whatever the target", (effect, text) => {
    const view = pick([effect]);
    for (const target of ["Myself", "The closest opponent"]) {
      choose(view, "Target", target);
      const note = view.getByText(new RegExp(text));
      expect(note.textContent).toContain("Battles may skip this rule");
      expect(
        view.getByRole("combobox", { name: "Target" }).getAttribute("aria-describedby"),
      ).toBe(note.id);
      expect(view.queryByText(/does not suit/)).toBeNull();
    }
  });
});

it.each([
  ["Basic Attack", { actionId: "basicAttack", target: "SELF" }],
  ["Clear", { actionId: "clear", target: "CLOSEST_ALLY" }],
  [
    "Replacement Technique",
    { actionId: "replacementTechnique", target: "RANDOM_OPPONENT" },
  ],
])("says when a saved target does not suit %s", (name, action) => {
  mocks.profile.rules[0]!.action = ActionUseBasicAction.parse(action);
  const view = mount();
  fireEvent.click(rows(view)[0]!);
  expect(view.getByText(/does not suit/).textContent).toContain(name);
});

it("says when a saved target is no longer offered for the action", () => {
  mocks.profile.rules[0]!.action = ActionMoveTowardsOpponent.parse({ target: "SELF" });
  const view = mount();
  fireEvent.click(rows(view)[0]!);
  expect(view.getByText(/This target does not suit this action\./)).toBeTruthy();
  choose(view, "Target", "The closest opponent");
  expect(view.queryByText(/does not suit/)).toBeNull();
});

it("says so beside the note on who actions with an effect are for", () => {
  mocks.profile.rules[0]!.action = ActionWithEffectHighestPower.parse({
    effect: "damage",
    target: "BARRIER_BETWEEN",
  });
  const view = mount();
  fireEvent.click(rows(view)[0]!);
  const notes = [/does not suit this action/, /Most actions with Damage/];
  expect(
    view.getByRole("combobox", { name: "Target" }).getAttribute("aria-describedby"),
  ).toBe(notes.map((note) => view.getByText(note).id).join(" "));
});

it("scrolls to the target that comes with another action, clear of the save bar", () => {
  const view = mount();
  fireEvent.click(rows(view)[0]!);
  const scrolled: unknown[] = [];
  const scroll = vi
    .spyOn(HTMLElement.prototype, "scrollIntoView")
    .mockImplementation(function (this: HTMLElement) {
      scrolled.push(this);
    });
  choose(view, "Action", "Use my strongest action with an effect");
  expect(scrolled).toContain(view.getByRole("combobox", { name: "Target" }));
  scroll.mockRestore();
});

describe("a combo's one target", () => {
  const mountSteps = (comboIds: string[], target = "RANDOM_OPPONENT") => {
    mocks.profile.rules[0]!.action = ActionSpecificCombo.parse({ comboIds, target });
    const jutsu = (id: string, target: string) => ({
      jutsuId: id,
      jutsu: usable(id, target),
    });
    const view = mount(
      {},
      {
        jutsus: [
          jutsu("jump", "EMPTY_GROUND"),
          { jutsuId: "sweep", jutsu: usable("sweep", "EMPTY_GROUND", 0, "ALL") },
          jutsu("fire", "OTHER_USER"),
          jutsu("water", "OPPONENT"),
          jutsu("guard", "SELF"),
          jutsu("focus", "SELF"),
          jutsu("mend", "ALLY"),
          jutsu("quake", "GROUND"),
        ],
      },
    );
    fireEvent.click(rows(view)[0]!);
    return view;
  };
  const note = (comboIds: string[], target?: string) =>
    mountSteps(comboIds, target).queryByText(/does not suit/)?.textContent;

  it.each([
    [["guard"], "RANDOM_OPPONENT", "focus", "SELF"],
    [["jump"], "EMPTY_GROUND_CLOSEST_TO_SELF", "quake", "EMPTY_GROUND_CLOSEST_TO_SELF"],
    [["fire"], "SELF", "water", "CLOSEST_OPPONENT"],
    [["fire"], "BARRIER_BETWEEN", "water", "CLOSEST_OPPONENT"],
    // Both steps suggest a free tile, but a zero-range pattern cannot reach one.
    [["sweep"], "RANDOM_OPPONENT", "jump", "RANDOM_OPPONENT"],
    // Steps for different targets leave the one the player has.
    [["fire"], "CLOSEST_OPPONENT", "mend", "CLOSEST_OPPONENT"],
    [["quake"], "CLOSEST_OPPONENT", "guard", "CLOSEST_OPPONENT"],
    [["guard"], "SELF", "fire", "SELF"],
    // So does a step that is not equipped, as nothing is known about it.
    [["gone", "guard"], "CLOSEST_OPPONENT", "focus", "CLOSEST_OPPONENT"],
  ])("from %j at %s, adding %s aims at %s", (ids, chosen, added, target) => {
    const view = mountSteps(ids, chosen);
    fireEvent.click(view.getByRole("combobox", { name: "Combo steps" }));
    fireEvent.click(view.getByRole("option", { name: added }));
    expect(save(view).rules[0]?.action).toMatchObject({
      comboIds: [...ids, added],
      target,
    });
  });

  it.each([
    [["jump", "fire"], "CLOSEST_OPPONENT", "jump"],
    [["guard", "fire", "jump"], "CLOSEST_OPPONENT", "guard and jump"],
    [["mend", "water"], "CLOSEST_ALLY", "water"],
  ])("names the steps of %j that %s does not suit", (ids, target, names) => {
    expect(note(ids, target)).toContain(`This target does not suit ${names}.`);
  });

  it("shows the chosen steps in the order the combo runs them", () => {
    mountSteps(["water", "fire", "jump"]);
    expect(
      screen
        .getAllByRole("button", { name: /^Remove / })
        .map((button) => button.getAttribute("aria-label")),
    ).toEqual(["Remove water", "Remove fire", "Remove jump"]);
  });

  it.each([
    [["fire", "water"], "RANDOM_OPPONENT"],
    [["jump", "quake"], "EMPTY_GROUND_CLOSEST_TO_OPPONENT"],
    [["fire", "gone"], "CLOSEST_OPPONENT"],
  ])("says nothing about steps %j at %s", (ids, target) => {
    expect(note(ids, target)).toBeUndefined();
  });
});

describe("rounds", () => {
  const rounds = (view: View) =>
    view.getByRole("textbox", { name: "Condition 1 rounds" }) as HTMLInputElement;
  const type = (view: View, value: string) =>
    fireEvent.change(rounds(view), { target: { value } });
  beforeEach(() => {
    mocks.profile.rules[0]!.conditions = [ConditionSpecificRound.parse({ value: [3] })];
  });

  it("keeps unfinished text and saves sorted unique rounds", () => {
    const view = mount();
    fireEvent.click(rows(view)[0]!);
    type(view, "5, ");
    expect(rounds(view).value).toBe("5, ");
    expect(view.getByRole("alert")).toBeDefined();
    type(view, "5, 1, 3, 1");
    expect(save(view).rules[0]!.conditions[0]).toMatchObject({ value: [1, 3, 5] });
  });

  it.each(["", "5, "])(
    "keeps incomplete rounds %s readable after reopening",
    (value) => {
      const view = mount();
      fireEvent.click(rows(view)[0]!);
      type(view, value);
      fireEvent.click(rows(view)[0]!);
      fireEvent.click(rows(view)[0]!);
      expect(rounds(view).value).toBe(value);
    },
  );

  it.each(["", "0", "-1, 3", "1.5", "1,", "1,,3", "1, abc"])(
    "blocks saving invalid rounds %s and permits correction",
    (value) => {
      const view = mount();
      fireEvent.click(rows(view)[0]!);
      type(view, value);
      expect(view.getByText(/positive whole round number/)).toBeTruthy();
      fireEvent.click(saveButton(view));
      expect(mocks.save).not.toHaveBeenCalled();
      type(view, "2, 4");
      expect(save(view).rules[0]!.conditions[0]).toMatchObject({ value: [2, 4] });
    },
  );

  it("reads a single saved round without counting it as an edit", () => {
    Object.assign(mocks.profile.rules[0]!.conditions[0]!, { value: 3 });
    const view = mount();
    expect(rows(view)[0]?.textContent).toContain("When it is round 3");
    expect(view.queryByRole("button", { name: "Save rules" })).toBeNull();
  });
});

describe("aggro rank", () => {
  it("loads an omitted rank as 1 and saves an edited one", () => {
    mocks.profile.rules[0]!.action = ActionMoveTowardsOpponent.parse({
      target: "HIGHEST_ENMITY_OPPONENT",
    });
    const view = mount();
    fireEvent.click(rows(view)[0]!);
    const rank = view.getByRole("spinbutton", { name: "Aggro rank" });
    expect((rank as HTMLInputElement).value).toBe("1");
    fireEvent.input(rank, { target: { value: "0" } });
    expect(view.getByText("Aggro rank must be a positive whole number.")).toBeTruthy();
    fireEvent.click(saveButton(view));
    expect(mocks.save).not.toHaveBeenCalled();
    fireEvent.input(rank, { target: { value: "3" } });
    expect(rows(view)[0]?.textContent).toContain("with the 3rd most aggro");
    expect(save(view).rules[0]!.action).toMatchObject({ enmityRank: 3 });
    // Another target has no rank.
    choose(view, "Target", "The closest opponent");
    expect(save(view).rules[0]!.action).not.toHaveProperty("enmityRank");
  });

  it("edits a condition's rank apart from the action", () => {
    mocks.profile.rules[0]!.conditions = [
      ConditionDistanceHigherThan.parse({
        target: "LOWEST_ENMITY_OPPONENT",
        enmityRank: 2,
      }),
    ];
    const view = mount();
    fireEvent.click(rows(view)[0]!);
    fireEvent.input(view.getByRole("spinbutton", { name: "Condition 1 aggro rank" }), {
      target: { value: "3" },
    });
    expect(save(view).rules[0]!.conditions[0]).toMatchObject({ enmityRank: 3 });
    expect(save(view).rules[0]!.action).not.toHaveProperty("enmityRank");
  });
});
