import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import * as notices from "@/hooks/useEventTournamentNotices";
import * as pageActive from "@/hooks/usePageActive";
import { EventTournamentNotice } from "@/layout/EventTournamentNotice";
import { mockUserContextValue } from "../setup/userContext";

let read: ReturnType<typeof vi.fn>;

beforeEach(() => {
  read = vi.fn(() => []);
  vi.spyOn(notices, "useEventTournamentNotices").mockImplementation(read as never);
  vi.spyOn(pageActive, "usePageActive").mockReturnValue(true);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it.each([
  { isEventParticipant: false, enabled: false },
  { isEventParticipant: true, enabled: true },
])(
  "reads notices only for event participants: participant=$isEventParticipant",
  ({ isEventParticipant, enabled }) => {
    mockUserContextValue({ data: { userId: "me" } as never, isEventParticipant });
    render(<EventTournamentNotice />);
    expect(read).toHaveBeenCalledWith(expect.objectContaining({ enabled }));
  },
);
