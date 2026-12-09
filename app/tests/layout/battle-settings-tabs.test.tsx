import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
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
/** Setters returned for each stored auto-combat default. */
let setAutoCombat = vi.fn();
let setPvpAutoCombat = vi.fn();

beforeEach(() => {
  resetting = false;
  const mutation = {
    useMutation: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
  };
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({}),
    profile: {
      getPublicUser: {
        useQuery: () => ({
          data: { aiProfileId: "ai", jutsus: [], items: [] },
          isPending: false,
        }),
      },
      updateBattleDescription: mutation,
      updatePreferences: mutation,
    },
    ai: {
      updateAiProfile: {
        useMutation: () => ({ mutate: vi.fn(), isPending: resetting }),
      },
    },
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
        },
        updateUser: vi.fn(),
      }) as never,
  );

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("opens on preferences and switches between the battle settings tabs", () => {
  playerWithRules("ai");
  const view = render(<BattleSettingsEdit userId="actor" />);
  expect(view.getByRole("tab", { name: "Preferences", selected: true })).toBeTruthy();
  expect(view.getByText("Primary damage element")).toBeTruthy();
  fireEvent.mouseDown(view.getByRole("tab", { name: "Settings" }));
  expect(view.getByText("Show battle descriptions")).toBeTruthy();
  expect(view.queryByText("Primary damage element")).toBeNull();
  fireEvent.mouseDown(view.getByRole("tab", { name: "AI Profile" }));
  expect(view.getByText("AI profile editor")).toBeTruthy();
  // The rules belong to the active jutsu loadout, chosen right above them.
  expect(view.getByText("Jutsu loadout selector")).toBeTruthy();
  expect(
    view.getByText(/These rules belong to your active jutsu loadout/),
  ).toBeTruthy();
  fireEvent.mouseDown(view.getByRole("tab", { name: "Preferences" }));
  expect(view.getByText("Primary damage element")).toBeTruthy();
});

it("keeps the AI Profile tab open while its rules have unsaved edits", () => {
  const view = render(<BattleSettingsEdit userId="actor" />);
  fireEvent.mouseDown(view.getByRole("tab", { name: "AI Profile" }));
  // The editor reports an unsaved edit.
  fireEvent.click(view.getByText("AI profile editor"));
  fireEvent.mouseDown(view.getByRole("tab", { name: "Preferences" }));
  expect(view.getByRole("tab", { name: "AI Profile", selected: true })).toBeTruthy();
  expect(view.getByRole("alert").textContent).toContain(
    "Save or discard your rule changes first",
  );
  fireEvent.click(view.getByRole("button", { name: "Discard changes" }));
  fireEvent.mouseDown(view.getByRole("tab", { name: "Preferences" }));
  expect(view.getByRole("tab", { name: "Preferences", selected: true })).toBeTruthy();
  expect(view.queryByRole("alert")).toBeNull();
});

it("tells a player on the Default rules how to give the loadout its own", () => {
  const view = render(<BattleSettingsEdit userId="actor" />);
  fireEvent.mouseDown(view.getByRole("tab", { name: "AI Profile" }));
  expect(
    view.getByText(/Your active jutsu loadout fights with the Default rules/),
  ).toBeTruthy();
  expect(
    view.queryByText(/These rules belong to your active jutsu loadout/),
  ).toBeNull();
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
  const pve = view.getByRole("switch", { name: /Start non-PvP battles/ });
  const pvp = view.getByRole("switch", { name: /Start PvP battles and shrine wars/ });
  expect(pve.getAttribute("aria-checked")).toBe("false");
  expect(pvp.getAttribute("aria-checked")).toBe("true");
  fireEvent.click(pvp);
  expect(setPvpAutoCombat).toHaveBeenCalledWith(false);
  expect(setAutoCombat).not.toHaveBeenCalled();
  fireEvent.click(pve);
  expect(setAutoCombat).toHaveBeenCalledWith(true);
});
