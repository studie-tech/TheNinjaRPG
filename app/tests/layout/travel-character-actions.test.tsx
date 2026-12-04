import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { TravelCharacterActions } from "@/layout/TravelCharacterActions";
import type { TravelActorsSnapshot } from "@/libs/rendering/travelPlacements";
import type { SectorUser } from "@/libs/sector-map/world-types";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";

beforeEach(() => installBrowserGlobals({ resizeObserver: true }));
afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  restoreBrowserGlobals();
});

const target = {
  userId: "other",
  username: "Ninja",
  longitude: 5,
  latitude: 5,
  rank: "JONIN",
  status: "AWAKE",
  villageId: "village",
  allianceStatus: "ALLY",
  curHealth: 80,
  maxHealth: 100,
} as SectorUser;
const props = () => ({
  user: target,
  snapshot: {
    viewer: { userId: "self", rank: "JONIN", villageId: "village" } as NonNullable<
      TravelActorsSnapshot["viewer"]
    >,
    users: [target],
    friendlyAttack: true,
  },
  getBounds: () => new DOMRect(100, 100, 64, 96),
  boundary: document.body,
  onAction: vi.fn(),
  onClose: vi.fn(),
});

it("dispatches explicit profile, healing and attack actions without selecting the tile behind the figure", () => {
  const input = props();
  const view = render(<TravelCharacterActions {...input} />);
  for (const [label, kind] of [
    ["Profile Ninja", "info"],
    ["Heal Ninja", "heal"],
    ["Attack Ninja", "attack"],
  ]) {
    fireEvent.click(view.getByRole("button", { name: label }));
    expect(input.onAction).toHaveBeenLastCalledWith(kind);
  }
  expect(view.getByRole("group", { name: "Ninja actions" })).toBeTruthy();
});

it("keeps masked names and profile links out of the action controls", () => {
  const view = render(
    <TravelCharacterActions
      {...props()}
      user={{ ...target, username: "HiddenAccountName", isMasked: true }}
    />,
  );
  expect(view.queryByRole("button", { name: /Profile/ })).toBeNull();
  expect(view.getByRole("button", { name: "Attack Ninja" })).toBeTruthy();
  expect(view.queryByText("HiddenAccountName")).toBeNull();
});

it("keeps village protectors informational even when other players share their tile", () => {
  const input = props();
  const protector = {
    ...target,
    userId: "duty:owner",
    username: "Patrol",
    isVillageDuty: true,
  };
  const view = render(
    <TravelCharacterActions
      {...input}
      user={protector}
      snapshot={{ ...input.snapshot, users: [target, protector] }}
    />,
  );
  expect(view.getByRole("button", { name: "Profile Patrol" })).toBeTruthy();
  expect(view.queryByRole("button", { name: /Attack|Heal/ })).toBeNull();
});
