import { afterEach, expect, it, vi } from "bun:test";
import { cleanup, renderHook } from "@testing-library/react";
import { useStaffRole } from "@/hooks/useStaffRole";
import * as routing from "@/utils/routing";
import { mockUserContextValue } from "../setup/userContext";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const roleOn = (
  path: string | null,
  user?: { role: string; playsAsPlayer: boolean },
) => {
  vi.spyOn(routing, "usePublicPathname").mockReturnValue(path as never);
  mockUserContextValue({ data: user } as never);
  return renderHook(() => useStaffRole()).result.current;
};

it.each(["/manual", "/manual/item/edit/1", "/reports/2", "/support/tickets/3"])(
  "keeps the staff role on %s while playing as a regular player",
  (path) => {
    expect(roleOn(path, { role: "CONTENT", playsAsPlayer: true })).toBe("CONTENT");
  },
);

it.each(["/shop", "/tavern", "/", "/manuals", "/username/reports", null])(
  "counts staff who play as a regular player as players on %s",
  (path) => {
    expect(roleOn(path, { role: "CONTENT", playsAsPlayer: true })).toBe("USER");
  },
);

it("changes nothing for staff using their role, players and signed-out visitors", () => {
  for (const path of ["/manual/item", "/shop"]) {
    expect(roleOn(path, { role: "CONTENT", playsAsPlayer: false })).toBe("CONTENT");
    expect(roleOn(path, { role: "USER", playsAsPlayer: false })).toBe("USER");
    expect(roleOn(path)).toBeUndefined();
  }
});
