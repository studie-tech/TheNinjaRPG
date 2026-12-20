import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import * as combat from "@/hooks/combat";
import * as loadoutCache from "@/hooks/useJutsuLoadoutCacheUpdate";
import * as AiProfileEdit from "@/layout/AiProfileEdit";
import * as JutsuLoadoutSelector from "@/layout/JutsuLoadoutSelector";
import { BattleSettingsEdit } from "@/layout/profileEdit/BattleSettingsEdit";
import * as toast from "@/libs/toast";
import { mockUserContextValue } from "../setup/userContext";

/** Whether a "Reset rules" request is running. */
let resetting = false;
const savePreferences = vi.fn();
const refetchProfile = vi.fn();
let profileAvailable = true;
/** Setters returned for each stored auto-combat default. */
let setAutoCombat = vi.fn();
let setPvpAutoCombat = vi.fn();

beforeEach(() => {
  resetting = false;
  savePreferences.mockReset();
  refetchProfile.mockReset();
  profileAvailable = true;
  const mutation = {
    useMutation: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
  };
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({}),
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
        useMutation: () => ({ mutate: vi.fn(), isPending: resetting }),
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
  }: {
    onDirtyChange?: (isDirty: boolean) => void;
    onTogglingChange?: (isToggling: boolean) => void;
    locked?: boolean;
  }) => (
    <>
      <button type="button" onClick={() => onDirtyChange?.(true)}>
        {locked ? "AI profile editor (locked)" : "AI profile editor"}
      </button>
      <button type="button" onClick={() => onTogglingChange?.(true)}>
        Switch to Default
      </button>
      <button type="button" onClick={() => onDirtyChange?.(false)}>
        Discard changes
      </button>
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
  }: {
    onSelecting?: (isSelecting: boolean) => void;
    disabled?: boolean;
  }) => (
    <button type="button" disabled={disabled} onClick={() => onSelecting?.(true)}>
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
  // The rules belong to the active jutsu loadout, chosen right above them.
  expect(view.getByText("Jutsu loadout selector")).toBeTruthy();
  expect(view.getByText(/Rules for your active loadout/)).toBeTruthy();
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

it("tells a player on the Default rules how to give the loadout its own", () => {
  const view = render(<BattleSettingsEdit userId="actor" />);
  fireEvent.mouseDown(view.getByRole("tab", { name: "AI Profile" }));
  expect(view.getByText(/Default rules are active/)).toBeTruthy();
  expect(view.queryByText(/Rules for your active loadout/)).toBeNull();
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

it("keeps Reset rules out of reach while the loadout switches", () => {
  playerWithRules("ai");
  const view = render(<BattleSettingsEdit userId="actor" />);
  fireEvent.mouseDown(view.getByRole("tab", { name: "AI Profile" }));
  const reset = () =>
    view.getByRole("button", { name: "Reset rules" }) as HTMLButtonElement;
  expect(reset().disabled).toBe(false);
  fireEvent.click(view.getByText("Jutsu loadout selector"));
  expect(reset().disabled).toBe(true);
});

it("keeps the loadout and Reset rules out of reach while the Default or Custom choice switches", () => {
  playerWithRules("ai");
  const view = render(<BattleSettingsEdit userId="actor" />);
  fireEvent.mouseDown(view.getByRole("tab", { name: "AI Profile" }));
  const selector = () =>
    view.getByRole("button", { name: "Jutsu loadout selector" }) as HTMLButtonElement;
  const reset = () =>
    view.getByRole("button", { name: "Reset rules" }) as HTMLButtonElement;
  expect(selector().disabled).toBe(false);
  fireEvent.click(view.getByRole("button", { name: "Switch to Default" }));
  expect(selector().disabled).toBe(true);
  expect(reset().disabled).toBe(true);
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
