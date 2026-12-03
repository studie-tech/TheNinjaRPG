import { afterEach, expect, it, vi } from "bun:test";
import * as navigation from "next/navigation";
import { renderToString } from "react-dom/server";
import * as routing from "@/hooks/navigation";
import { SilentBladeLeaderboardScreen } from "@/screens/silentBlade/leaderboard/SilentBladeLeaderboardScreen";

afterEach(() => vi.restoreAllMocks());

it("keeps one page heading and its back control in the prerendered standings", () => {
  vi.spyOn(navigation, "useSearchParams").mockImplementation(() => {
    throw new Promise(() => {});
  });
  vi.spyOn(routing, "useNavigationRouter").mockReturnValue({
    push: vi.fn(),
    back: vi.fn(),
  } as never);

  const document = new DOMParser().parseFromString(
    renderToString(<SilentBladeLeaderboardScreen />),
    "text/html",
  );
  expect(Array.from(document.querySelectorAll("h1"), (h) => h.textContent)).toEqual([
    "Village Standings",
  ]);
  expect(Array.from(document.querySelectorAll("h2"), (h) => h.textContent)).toEqual([
    "Daily Contract",
    "Elusive Contract",
  ]);
  const back = document.querySelectorAll("[data-content-box-back]");
  expect(back).toHaveLength(1);
  expect(back[0]?.closest("h1")?.textContent).toBe("Village Standings");
  expect(document.querySelector("#sb-daily-board")?.textContent).toContain(
    "Everyone plays the same camp each day.",
  );
  expect(document.querySelector("#sb-elusive-board")?.textContent).toContain(
    "One attempt each, all week, at the same captain.",
  );
});
