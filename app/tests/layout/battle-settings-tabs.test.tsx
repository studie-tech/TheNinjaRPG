import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import * as client from "@/app/_trpc/client";
import { AI_PROFILE_MAX_RULES } from "@/drizzle/constants";
import * as combat from "@/hooks/combat";
import * as loadoutCache from "@/hooks/useJutsuLoadoutCacheUpdate";
import * as AiProfileEdit from "@/layout/AiProfileEdit";
import * as JutsuLoadoutSelector from "@/layout/JutsuLoadoutSelector";
import { BattleSettingsEdit } from "@/layout/profileEdit/BattleSettingsEdit";
import * as toast from "@/libs/toast";
import { mockUserContextValue } from "../setup/userContext";

/** Whether a "Reset rules" request is running. */
let resetting = false;
/** What the editor does with the answer to a reset. */
let resetOptions: {
  onSuccess?: (data: { success: boolean; message: string }, input: object) => unknown;
};
const savePreferences = vi.fn();
const saveRules = vi.fn();
const refetchProfile = vi.fn();
let profileAvailable = true;
/** Setters returned for each stored auto-combat default. */
let setAutoCombat = vi.fn();
let setPvpAutoCombat = vi.fn();

beforeEach(() => {
  resetting = false;
  savePreferences.mockReset();
  saveRules.mockReset();
  refetchProfile.mockReset();
  profileAvailable = true;
  const mutation = {
    useMutation: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
  };
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({
      ai: { getAiProfile: { invalidate: vi.fn() } },
      profile: { getAi: { invalidate: vi.fn() } },
    }),
    profile: {
      getPublicUser: {
        useQuery: () => ({
          data: profileAvailable ? { aiProfileId: "ai", jutsus: [], items: [] } : null,
          refetch: refetchProfile,
          isPending: false,
        }),
      },
      updateBattleDescription: mutation,
      updatePreferences: {
        useMutation: () => ({ mutateAsync: savePreferences, isPending: false }),
      },
    },
    ai: {
      updateAiProfile: {
        useMutation: (options: typeof resetOptions) => {
          resetOptions = options;
          return { mutate: saveRules, isPending: resetting };
        },
      },
    },
    train: { selectTrainedElement: mutation },
    jutsu: { getLoadouts: { useQuery: () => ({ data: [] }) } },
  });
  playerWithRules(null);
  setAutoCombat = vi.fn();
  setPvpAutoCombat = vi.fn();
  // The non-PvP default is off and the PvP opt-in on, so each switch shows its own value.
  vi.spyOn(combat, "useAutoCombatSetting").mockImplementation((preference) =>
    preference === "defaultPvpAutoCombat"
      ? [true, setPvpAutoCombat]
      : [false, setAutoCombat],
  );
  vi.spyOn(AiProfileEdit, "default").mockImplementation((({
    onDirtyChange,
    onTogglingChange,
    locked,
    loadoutSlot,
    unsavedNoticeId,
    onReset,
    maxCustomRules,
  }: {
    onDirtyChange?: (isDirty: boolean) => void;
    onTogglingChange?: (isToggling: boolean) => void;
    locked?: boolean;
    loadoutSlot?: ReactNode;
    unsavedNoticeId?: string;
    onReset?: () => void;
    maxCustomRules?: number;
  }) => (
    <>
      {loadoutSlot}
      <span data-testid="rule-limit">{maxCustomRules}</span>
      <button type="button" onClick={() => onDirtyChange?.(true)}>
        {locked ? "AI profile editor (locked)" : "AI profile editor"}
      </button>
      <button type="button" onClick={() => onTogglingChange?.(true)}>
        Switch to Default
      </button>
      <button type="button" onClick={() => onDirtyChange?.(false)}>
        Discard changes
      </button>
      <span id={unsavedNoticeId}>Unsaved notice</span>
      {onReset && (
        <button type="button" onClick={onReset}>
          Reset rules
        </button>
      )}
    </>
  )) as never);
  vi.spyOn(loadoutCache, "useJutsuLoadoutCacheUpdate").mockReturnValue({
    prepareLoadoutUpdate: vi.fn(),
    updateEquippedLoadout: vi.fn(),
    updateLoadoutOrder: vi.fn(),
    updateToggledAiLoadout: vi.fn(),
  } as never);
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => undefined);
  vi.spyOn(JutsuLoadoutSelector, "default").mockImplementation((({
    onSelecting,
    disabled,
    describedBy,
    size,
  }: {
    onSelecting?: (isSelecting: boolean) => void;
    disabled?: boolean;
    describedBy?: string;
    size?: string;
  }) => (
    <button
      type="button"
      data-size={size}
      disabled={disabled}
      aria-describedby={describedBy}
      onClick={() => onSelecting?.(true)}
    >
      Jutsu loadout selector
    </button>
  )) as never);
});

const playerWithRules = (aiProfileId: string | null) =>
  mockUserContextValue(
    () =>
      ({
        data: {
          userId: "actor",
          aiProfileId,
          showBattleDescription: false,
          showPvpRecord: false,
          primaryElement: "Fire",
          elementalMastery: {},
          autoWakeUp: true,
          hideWarCommanderBattles: false,
        },
        updateUser: vi.fn(),
      }) as never,
  );

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("groups the switches separately from attack stats, mastery and AI rules", () => {
  playerWithRules("ai");
  const view = render(<BattleSettingsEdit userId="actor" />);
  expect(view.getByRole("tab", { name: "Settings", selected: true })).toBeTruthy();
  expect(view.getByRole("region", { name: "Display and privacy" })).toBeTruthy();
  expect(view.getByRole("region", { name: "Auto combat" })).toBeTruthy();
  expect(view.getByRole("region", { name: "Waking up" })).toBeTruthy();
  const switches = view.getAllByRole("switch");
  expect(switches).toHaveLength(7);
  for (const control of switches) {
    const hint = control.getAttribute("aria-describedby");
    expect(hint && document.getElementById(hint)?.textContent).toBeTruthy();
  }
  expect(
    view
      .getByRole("switch", { name: "Keep War Commander fights private" })
      .getAttribute("aria-checked"),
  ).toBe("false");
  expect(view.queryByRole("heading", { name: "Elemental Mastery" })).toBeNull();
  fireEvent.mouseDown(view.getByRole("tab", { name: "AI Profile" }));
  expect(view.getByText("AI profile editor")).toBeTruthy();
  // A rule limit marks the player's own loadout rules, for staff too.
  expect(view.getByTestId("rule-limit").textContent).toBe(String(AI_PROFILE_MAX_RULES));
  // The rules belong to the active jutsu loadout, chosen in the editor's header beside
  // touch-sized controls.
  expect(view.getByText("Jutsu loadout selector").getAttribute("data-size")).toBe(
    "large",
  );
  fireEvent.mouseDown(view.getByRole("tab", { name: "Stats & elements" }));
  expect(view.getByText("Primary damage element")).toBeTruthy();
  expect(view.getByText("Elemental Mastery")).toBeTruthy();
  expect(view.queryByRole("switch")).toBeNull();
});

it("keeps settings and mastery available when the AI profile needs a retry", () => {
  profileAvailable = false;
  const view = render(<BattleSettingsEdit userId="actor" />);
  const wake = view.getByRole("switch", { name: "Wake automatically" });
  fireEvent.mouseDown(view.getByRole("tab", { name: "AI Profile" }));
  expect(view.getByRole("alert").textContent).toContain(
    "Could not load your AI profile",
  );
  fireEvent.click(view.getByRole("button", { name: "Try again" }));
  expect(refetchProfile).toHaveBeenCalledTimes(1);
  fireEvent.mouseDown(view.getByRole("tab", { name: "Stats & elements" }));
  expect(view.getByRole("heading", { name: "Elemental Mastery" })).toBeTruthy();
  fireEvent.mouseDown(view.getByRole("tab", { name: "Settings" }));
  expect(view.getByRole("switch", { name: "Wake automatically" })).toBe(wake);
});

it("shows a failed privacy save and clears it on a successful retry without a banner", async () => {
  savePreferences
    .mockResolvedValueOnce({ success: false, message: "Could not save this setting" })
    .mockResolvedValueOnce({ success: true, message: "Updated preferences" });
  const view = render(<BattleSettingsEdit userId="actor" />);
  const privacy = view.getByRole("switch", {
    name: "Keep War Commander fights private",
  });
  fireEvent.click(privacy);
  expect((await view.findByRole("alert")).textContent).toContain(
    "Could not save this setting",
  );
  expect(privacy.getAttribute("aria-checked")).toBe("false");
  fireEvent.click(privacy);
  await waitFor(() => expect(view.queryByRole("alert")).toBeNull());
  expect(savePreferences).toHaveBeenCalledTimes(2);
  expect(savePreferences).toHaveBeenLastCalledWith({ hideWarCommanderBattles: true });
  expect(view.queryByText("Updated preferences")).toBeNull();
});

it("keeps the AI Profile tab open while its rules have unsaved edits", () => {
  const view = render(<BattleSettingsEdit userId="actor" />);
  fireEvent.mouseDown(view.getByRole("tab", { name: "AI Profile" }));
  // The editor reports an unsaved edit.
  fireEvent.click(view.getByText("AI profile editor"));
  fireEvent.mouseDown(view.getByRole("tab", { name: "Stats & elements" }));
  expect(view.getByRole("tab", { name: "AI Profile", selected: true })).toBeTruthy();
  expect(view.getByRole("alert").textContent).toContain(
    "Save or discard your rule changes first",
  );
  fireEvent.click(view.getByRole("button", { name: "Discard changes" }));
  fireEvent.mouseDown(view.getByRole("tab", { name: "Stats & elements" }));
  expect(
    view.getByRole("tab", { name: "Stats & elements", selected: true }),
  ).toBeTruthy();
  expect(view.queryByRole("alert")).toBeNull();
});

it("holds the loadout while the rules have unsaved edits and points to the notice", () => {
  const view = render(<BattleSettingsEdit userId="actor" />);
  fireEvent.mouseDown(view.getByRole("tab", { name: "AI Profile" }));
  const selector = () =>
    view.getByRole("button", { name: "Jutsu loadout selector" }) as HTMLButtonElement;
  expect(selector().disabled).toBe(false);
  expect(selector().getAttribute("aria-describedby")).toBeNull();
  fireEvent.click(view.getByText("AI profile editor"));
  expect(selector().disabled).toBe(true);
  const notice = selector().getAttribute("aria-describedby");
  expect(notice).toBeTruthy();
  expect(view.container.querySelector(`[id="${notice}"]`)?.textContent).toBe(
    "Unsaved notice",
  );
});

it("resets the active loadout's rules to a single starter rule", async () => {
  playerWithRules("ai");
  const view = render(<BattleSettingsEdit userId="actor" />);
  fireEvent.mouseDown(view.getByRole("tab", { name: "AI Profile" }));
  fireEvent.click(view.getByRole("button", { name: "Reset rules" }));
  expect(saveRules).toHaveBeenCalledTimes(1);
  expect(saveRules.mock.lastCall?.[0]).toMatchObject({
    id: "ai",
    includeDefaultRules: true,
    rules: [
      {
        conditions: [{ type: "distance_higher_than", value: 2 }],
        action: { type: "move_towards_opponent" },
      },
    ],
  });
  const answer = (data: { success: boolean; message: string }) =>
    act(async () => void (await resetOptions.onSuccess?.(data, { id: "ai" })));
  await answer({ success: true, message: "AI rules saved" });
  expect(view.getByText("AI rules reset")).toBeTruthy();
  await answer({ success: false, message: "Not allowed" });
  expect(view.getByText("Not allowed")).toBeTruthy();
});

it("keeps the rules read-only while the loadout switches", () => {
  playerWithRules("ai");
  const view = render(<BattleSettingsEdit userId="actor" />);
  fireEvent.mouseDown(view.getByRole("tab", { name: "AI Profile" }));
  expect(view.getByText("AI profile editor")).toBeTruthy();
  fireEvent.click(view.getByText("Jutsu loadout selector"));
  expect(view.getByText("AI profile editor (locked)")).toBeTruthy();
});

it("keeps the rules and the loadout read-only while they reset", () => {
  playerWithRules("ai");
  resetting = true;
  const view = render(<BattleSettingsEdit userId="actor" />);
  fireEvent.mouseDown(view.getByRole("tab", { name: "AI Profile" }));
  expect(view.getByText("AI profile editor (locked)")).toBeTruthy();
  expect(
    (view.getByRole("button", { name: "Jutsu loadout selector" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
});

it("keeps the loadout out of reach while the Default or Custom choice switches", () => {
  playerWithRules("ai");
  const view = render(<BattleSettingsEdit userId="actor" />);
  fireEvent.mouseDown(view.getByRole("tab", { name: "AI Profile" }));
  const selector = () =>
    view.getByRole("button", { name: "Jutsu loadout selector" }) as HTMLButtonElement;
  expect(selector().disabled).toBe(false);
  fireEvent.click(view.getByRole("button", { name: "Switch to Default" }));
  expect(selector().disabled).toBe(true);
});

it("shows and saves the non-PvP and PvP auto combat defaults separately", () => {
  const view = render(<BattleSettingsEdit userId="actor" />);
  fireEvent.mouseDown(view.getByRole("tab", { name: "Settings" }));
  const pve = view.getByRole("switch", { name: "Non-PvP battles" });
  const pvp = view.getByRole("switch", { name: "PvP and shrine wars" });
  expect(pve.getAttribute("aria-checked")).toBe("false");
  expect(pvp.getAttribute("aria-checked")).toBe("true");
  fireEvent.click(pvp);
  expect(setPvpAutoCombat).toHaveBeenCalledWith(false);
  expect(setAutoCombat).not.toHaveBeenCalled();
  fireEvent.click(pve);
  expect(setAutoCombat).toHaveBeenCalledWith(true);
});
