import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { Provider } from "jotai";
import { BLACKSTEEL_CHAPTERS } from "@/drizzle/constants";
import { REVEAL_CONTENT_BOX_CONTROLS } from "@/layout/ContentBoxHeaderActions";
import type * as StoryDock from "@/layout/StoryDock";
import type { StoryDockItem } from "@/libs/storyGuidance";
import { getStoryGuides } from "@/libs/storyObjectiveGuide";
import {
  TUTORIAL_LAYOUT_EVENT,
  TUTORIAL_MAP_POINTER_CLEARANCE_PX,
} from "@/libs/tutorial";
import { getScrollBehavior } from "@/utils/dom";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
  swapProperty,
} from "../setup/browserGlobals";

// Another suite replaces the story dock with a stub, and Bun keeps module mocks across
// files; the query-suffixed import loads the real spotlight.
const realStoryDockPath = "../../src/layout/StoryDock.tsx?real";
const { getStoryInstructionHandler, StorySpotlight } = (await import(
  realStoryDockPath
)) as typeof StoryDock;

beforeEach(() => {
  installBrowserGlobals({ resizeObserver: true, animationFrame: true });
});

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

/** Render the story ring over one target that marks its outline as `shape`. */
const ringTarget = ({
  shape,
  pin,
  id = "story-target",
  isHidden = false,
  box = new DOMRect(100, 100, 80, 40),
  parent = document.body,
  target = document.createElement("div"),
  pathname = "/travel",
  item = null,
  user,
  targets = ["story-target"],
  points = "full",
  isInGameMenu = false,
}: {
  shape?: "hex";
  pin?: string;
  id?: string;
  isHidden?: boolean;
  box?: DOMRect;
  parent?: HTMLElement;
  target?: HTMLElement;
  pathname?: string;
  item?: StoryDockItem | null;
  user?: Parameters<typeof getStoryGuides>[0];
  targets?: string[];
  points?: "full" | "light";
  isInGameMenu?: boolean;
} = {}) => {
  target.id = id;
  if (shape) target.setAttribute("data-spotlight-shape", shape);
  if (pin) target.setAttribute("data-spotlight-pin", pin);
  if (!target.isConnected) {
    target.getBoundingClientRect = () => box;
    parent.append(target);
  }
  const guides = getStoryGuides(user, item, pathname);
  if (!item)
    guides.guidance = {
      depth: { points },
      targets,
      way: { isInGameMenu },
    } as NonNullable<typeof guides.guidance>;
  const spotlight = (nudge?: number) => (
    <Provider>
      <StorySpotlight {...guides} isHidden={isHidden} nudge={nudge} />
    </Provider>
  );
  const view = render(spotlight());
  return {
    ...view,
    guides,
    target,
    nudge: (count: number) => view.rerender(spotlight(count)),
  };
};

/** Village is a page in a non-modal frame, with Activity over its lower rows. */
const hostedTarget = (inDialog = false) => {
  const view = render(
    <>
      <div role="dialog" className="sector-screen-frame">
        <div className="sector-screen-dialog">
          <div role={inDialog ? "dialog" : undefined}>
            <div id="story-target" />
          </div>
        </div>
      </div>
      <aside data-activity-dock />
    </>,
  );
  const page = view.container.querySelector<HTMLElement>(".sector-screen-dialog")!;
  const dock = view.container.querySelector("aside")!;
  const target = document.getElementById("story-target")!;
  page.getBoundingClientRect = () => new DOMRect(6, 89, 378, 676);
  dock.getBoundingClientRect = () => new DOMRect(12, 518, 366, 242);
  target.getBoundingClientRect = () => new DOMRect(22, 464 - page.scrollTop, 114, 157);
  const scroll = vi.fn((options?: ScrollToOptions | number) => {
    if (typeof options === "object") page.scrollTop += options.top ?? 0;
  });
  page.scrollBy = scroll;
  return { page, dock, target, scroll, showSpotlight: () => ringTarget({ target }) };
};

/** Let the spotlight follow one frame of the hosted page's layout. */
const measure = () =>
  act(async () => {
    window.dispatchEvent(new Event(TUTORIAL_LAYOUT_EVENT));
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  });

describe("story spotlight", () => {
  const layer = () => document.querySelector("[data-spotlight-keep]")?.parentElement;

  it("only asks to reveal collapsed controls ahead of the first usable target", () => {
    const actions = document.createElement("div");
    actions.setAttribute("data-content-box-actions", "");
    const collapsed = actions.appendChild(document.createElement("div"));
    collapsed.setAttribute("inert", "");
    const revealed: string[] = [];
    for (const id of ["tutorial-first", "tutorial-last"]) {
      const button = collapsed.appendChild(document.createElement("button"));
      button.id = id;
      button.addEventListener(REVEAL_CONTENT_BOX_CONTROLS, () => revealed.push(id));
    }
    document.body.append(actions);
    ringTarget({ targets: ["tutorial-first", "story-target", "tutorial-last"] });
    expect(revealed).toEqual(["tutorial-first"]);
  });

  it("brings a covered target above Activity once, then follows manual scrolling", async () => {
    const { page, dock, target, scroll, showSpotlight } = hostedTarget();
    const scrollWindow = vi.spyOn(window, "scrollBy");
    // The opening frame scales in and lazy building rows grow above the target.
    const settled = target.getBoundingClientRect;
    target.getBoundingClientRect = () => new DOMRect(30, 382, 108, 149);
    showSpotlight();
    target.getBoundingClientRect = settled;
    await measure();
    await measure();
    expect(scroll).toHaveBeenCalledTimes(1);
    const { top, bottom } = target.getBoundingClientRect();
    expect(bottom + TUTORIAL_MAP_POINTER_CLEARANCE_PX).toBeLessThanOrEqual(
      dock.getBoundingClientRect().top,
    );
    expect(top).toBeGreaterThanOrEqual(page.getBoundingClientRect().top);
    const ring = document.querySelector<HTMLElement>("[data-spotlight-keep]")!;
    const original = ring.style.transform;
    page.scrollTop = 10;
    page.dispatchEvent(new Event("scroll"));
    await waitFor(() => expect(ring.style.transform).not.toBe(original));
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scrollWindow).not.toHaveBeenCalled();
  });

  it("respects a player who scrolls while the page is settling", async () => {
    const { page, scroll, showSpotlight } = hostedTarget();
    showSpotlight();
    page.scrollTop = 10;
    await measure();
    await measure();
    expect(scroll).not.toHaveBeenCalled();
  });

  it("leaves a visible target beside Activity in place", async () => {
    const { dock, scroll, showSpotlight } = hostedTarget();
    dock.getBoundingClientRect = () => new DOMRect(480, 518, 420, 242);
    showSpotlight();
    await measure();
    expect(scroll).not.toHaveBeenCalled();
  });

  it("does not scroll the page behind a dialog's target", async () => {
    const { scroll, showSpotlight } = hostedTarget(true);
    showSpotlight();
    await measure();
    expect(scroll).not.toHaveBeenCalled();
  });

  it("rings a map tile as its hex", async () => {
    ringTarget({ shape: "hex" });
    await waitFor(() =>
      expect(document.querySelector("[data-spotlight-keep] polygon")).not.toBeNull(),
    );
  });

  it("keeps a pin standing on the tile in front of its ring", async () => {
    ringTarget({ shape: "hex", pin: "0.25,-0.5,0.5,1" });
    await waitFor(() =>
      expect(
        document.querySelector("[data-spotlight-keep] mask ellipse[fill='black']"),
      ).not.toBeNull(),
    );
    const maskId = document
      .querySelector("[data-spotlight-keep] mask ellipse")
      ?.closest("mask")?.id;
    for (const ring of document.querySelectorAll("[data-spotlight-keep] svg > polygon"))
      expect(ring.getAttribute("mask")).toBe(`url(#${maskId})`);
  });

  it("keeps a figure standing on the tile in front of its ring", async () => {
    ringTarget({ shape: "hex", pin: "0.35,-0.45,0.3,1.45,figure" });
    await waitFor(() =>
      expect(
        document.querySelector("[data-spotlight-keep] mask polygon[fill='black']"),
      ).not.toBeNull(),
    );
    const body = document.querySelector(
      "[data-spotlight-keep] mask polygon[fill='black']",
    );
    expect(body?.getAttribute("points")?.split(" ")).toHaveLength(4);
  });

  it("waits for the dialog to close before ringing the Academy", async () => {
    const chapter = BLACKSTEEL_CHAPTERS[0];
    const item = {
      kind: "chapterReady",
      chapter,
      questId: chapter.questId,
      navigation: "G3",
    } as const;
    const { rerender } = ringTarget({
      item,
      id: "tutorial-academy",
      isHidden: true,
    });
    expect(document.querySelector("[data-spotlight-keep]")).toBeNull();
    rerender(
      <Provider>
        <StorySpotlight
          {...getStoryGuides(undefined, item, "/travel")}
          isHidden={false}
        />
      </Provider>,
    );
    await waitFor(() =>
      expect(document.querySelector("[data-spotlight-keep]")).not.toBeNull(),
    );
  });

  it("rings Assign XP, then Level up's confirmation, for a level before the chapter", async () => {
    const chapter = BLACKSTEEL_CHAPTERS[0];
    ringTarget({
      item: { kind: "assignXp", chapter, experience: 17_500 },
      id: "tutorial-unassigned-stats",
    });
    await waitFor(() =>
      expect(document.querySelector("[data-spotlight-keep]")).not.toBeNull(),
    );
    cleanup();
    document.getElementById("tutorial-unassigned-stats")?.remove();
    expect(document.querySelector("[data-spotlight-keep]")).toBeNull();
    // The confirmation stands in a dialog over the page.
    ringTarget({
      item: { kind: "levelUp", chapter, level: 6 },
      id: "tutorial-level-up-modal-proceed",
      isHidden: true,
    });
    await waitFor(() =>
      expect(document.querySelector("[data-spotlight-keep]")).not.toBeNull(),
    );
  });

  it("leaves room above the dock for both rows of combat choices on a phone", () => {
    const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    ringTarget({
      pathname: "/profile/experience",
      item: { kind: "assignXp", chapter: BLACKSTEEL_CHAPTERS[0], experience: 17_500 },
      id: "tutorial-specialization-options",
      box: new DOMRect(20, 350, 350, 1500),
    });
    expect(scrollBy).toHaveBeenCalledWith({
      top: 350 - 64,
      behavior: getScrollBehavior(),
    });
  });

  it("scrolls the sector page under the dock but leaves nested dialogs alone", async () => {
    const page = document.createElement("div");
    page.className = "sector-screen-dialog";
    page.setAttribute("role", "dialog");
    page.scrollBy = vi.fn();
    page.getBoundingClientRect = () => new DOMRect(0, 0, 390, 720);
    const dock = document.createElement("aside");
    dock.setAttribute("data-activity-dock", "");
    dock.getBoundingClientRect = () => new DOMRect(0, 500, 390, 220);
    document.body.append(page, dock);
    const box = new DOMRect(100, 480, 120, 40);
    const restoreMedia = swapProperty(window, "matchMedia", () => ({ matches: true }));
    try {
      ringTarget({ parent: page, box });
      await measure();
      expect(page.scrollBy).toHaveBeenCalledWith({
        top:
          box.bottom +
          TUTORIAL_MAP_POINTER_CLEARANCE_PX -
          dock.getBoundingClientRect().top,
        behavior: "auto",
      });
      await waitFor(() => expect(layer()?.className).toContain("z-[39]"));
      cleanup();
      const confirmation = document.createElement("div");
      confirmation.setAttribute("role", "alertdialog");
      page.replaceChildren(confirmation);
      ringTarget({ parent: confirmation, box, isHidden: true });
      await waitFor(() => expect(layer()?.className).toContain("z-[60]"));
      expect(page.scrollBy).toHaveBeenCalledTimes(1);
    } finally {
      restoreMedia();
    }
  });

  it.each([
    [
      "behind the dock for a partially covered target",
      new DOMRect(90, 120, 40, 100),
      "z-[39]",
    ],
    [
      "above the dock for a fully covered target",
      new DOMRect(50, 50, 300, 300),
      "z-[60]",
    ],
  ])("draws the ring %s", async (_, box, expectedClass) => {
    const dock = document.createElement("aside");
    dock.setAttribute("data-activity-dock", "");
    dock.getBoundingClientRect = () => box;
    document.body.append(dock);
    ringTarget();
    await waitFor(() => expect(layer()?.className).toContain(expectedClass));
  });

  it("rings a control as a box", async () => {
    ringTarget();
    await waitFor(() =>
      expect(document.querySelector("[data-spotlight-keep]")).not.toBeNull(),
    );
    expect(document.querySelector("[data-spotlight-keep] polygon")).toBeNull();
  });

  it("swells the ring for every tap on the instruction", async () => {
    const swell = () =>
      document.querySelector(String.raw`.motion-safe\:animate-spotlight-nudge`);
    const view = ringTarget();
    await waitFor(() =>
      expect(document.querySelector("[data-spotlight-keep]")).not.toBeNull(),
    );
    expect(swell()).toBeNull();
    view.nudge(1);
    const first = swell();
    expect(first).not.toBeNull();
    view.nudge(2);
    expect(swell()).not.toBeNull();
    expect(swell()).not.toBe(first);
  });

  it("replays the light ring on the Global map once its tab is open", () => {
    vi.useFakeTimers();
    const chapter = BLACKSTEEL_CHAPTERS[1];
    const { questId } = chapter;
    const item = {
      kind: "chapterActive",
      chapter,
      questId,
      navigation: chapter.navigation,
    } as const;
    const user = {
      sector: 42,
      village: { name: "Horizon", sector: 177 },
      userQuests: [
        {
          questId,
          quest: { content: { objectives: [{ id: "c1", task: "minutes_training" }] } },
        },
      ],
      questData: [{ id: questId, goals: [] }],
    } as unknown as Parameters<typeof getStoryGuides>[0];
    const view = ringTarget({ item, user, id: "tutorial-Global" });
    act(() => vi.advanceTimersByTime(4_000));
    expect(layer()).toBeFalsy();
    const show = vi.fn();
    const tap = getStoryInstructionHandler(view.guides, view.target.id, show);
    tap?.();
    expect(show).toHaveBeenLastCalledWith(view.target);
    view.target.removeAttribute("id");
    const map = document.body.appendChild(document.createElement("div"));
    map.id = "tutorial-global-map";
    map.getBoundingClientRect = () => new DOMRect(10, 100, 360, 360);
    tap?.();
    expect(show).toHaveBeenLastCalledWith(map);
    view.nudge(1);
    act(() => vi.advanceTimersByTime(100));
    expect(layer()).toBeTruthy();
    act(() => vi.advanceTimersByTime(4_000));
    expect(layer()).toBeFalsy();
    expect(
      getStoryGuides(user, { ...item, navigation: "G3" }, "/travel").guidance?.targets,
    ).toEqual(["tutorial-Global"]);
  });

  it("finds a light pointer's target that loaded after tracking stopped", () => {
    vi.useFakeTimers();
    const view = ringTarget({ points: "light", id: "loading" });
    act(() => vi.advanceTimersByTime(4_000));
    const show = vi.fn();
    const tap = getStoryInstructionHandler(view.guides, undefined, show);
    view.target.id = "story-target";
    tap?.();
    expect(show).toHaveBeenCalledWith(view.target);
  });

  it("rings a light pointer's control again for a tap on the instruction", () => {
    vi.useFakeTimers();
    const ring = () => document.querySelector("[data-spotlight-keep]");
    const menu = document.body.appendChild(document.createElement("button"));
    menu.id = "tutorial-gameBtn";
    menu.getBoundingClientRect = () => new DOMRect(300, -500, 48, 48);
    const view = ringTarget({ points: "light", isInGameMenu: true });
    act(() => vi.advanceTimersByTime(100));
    expect(ring()).not.toBeNull();
    act(() => vi.advanceTimersByTime(4_000));
    expect(ring()).toBeNull();
    // Closing or opening the menu after tracking stops changes what a tap should reveal.
    view.target.hidden = true;
    const show = vi.fn();
    getStoryInstructionHandler(view.guides, view.target.id, show)?.();
    expect(show).toHaveBeenLastCalledWith(menu);
    view.nudge(1);
    act(() => vi.advanceTimersByTime(100));
    expect(ring()).not.toBeNull();
    act(() => vi.advanceTimersByTime(4_000));
    expect(ring()).toBeNull();
    view.target.hidden = false;
    getStoryInstructionHandler(view.guides, menu.id, show)?.();
    expect(show).toHaveBeenLastCalledWith(view.target);
  });
});
