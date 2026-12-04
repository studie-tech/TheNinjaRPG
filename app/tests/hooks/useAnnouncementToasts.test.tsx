import { afterEach, expect, it, vi } from "bun:test";
import { cleanup, renderHook } from "@testing-library/react";
import { useAnnouncementToasts } from "@/hooks/useAnnouncementToasts";
import type { NavBarDropdownLink } from "@/libs/menus";
import * as toast from "@/libs/toast";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("does not replay a consumed summary when cache updates recreate notification entries", () => {
  const show = vi.spyOn(toast, "showMutationToast").mockImplementation(() => undefined);
  const notice: NavBarDropdownLink = {
    href: "/news",
    name: "5 new announcements",
    color: "toast",
    toastId: "receipt-1",
  };
  const { rerender } = renderHook(({ notices }) => useAnnouncementToasts(notices), {
    initialProps: { notices: [notice] },
  });
  expect(show).toHaveBeenCalledTimes(1);
  rerender({ notices: [{ ...notice }] });
  rerender({ notices: [] });
  rerender({ notices: [{ ...notice }] });
  expect(show).toHaveBeenCalledTimes(1);
  rerender({ notices: [{ ...notice, toastId: "receipt-2" }] });
  expect(show).toHaveBeenCalledTimes(2);
  expect(show.mock.calls[1]?.[0].id).toBe("receipt-2");
});

it("leaves navigation notices in the sidebar and preserves other profile feedback", () => {
  const show = vi.spyOn(toast, "showMutationToast").mockImplementation(() => undefined);
  renderHook(() =>
    useAnnouncementToasts([
      { href: "/travel", name: "Sector under attack", color: "red" },
      { href: "/profile", name: "Quest completed", color: "toast" },
    ]),
  );
  expect(show).toHaveBeenCalledTimes(1);
});
