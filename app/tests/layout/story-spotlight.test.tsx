import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { cleanup, render, waitFor } from "@testing-library/react";
import { Provider } from "jotai";
import { BLACKSTEEL_CHAPTERS } from "@/drizzle/constants";
import * as guidance from "@/hooks/useStoryGuidance";
import { REVEAL_CONTENT_BOX_CONTROLS } from "@/layout/ContentBoxHeaderActions";
import type * as StoryDock from "@/layout/StoryDock";
import { getScrollBehavior } from "@/utils/dom";
import * as routing from "@/utils/routing";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
  swapProperty,
} from "../setup/browserGlobals";

// Another suite replaces the story dock with a stub, and Bun keeps module mocks across
// files; the query-suffixed import loads the real spotlight.
const realStoryDockPath = "../../src/layout/StoryDock.tsx?real";
const { StorySpotlight } = (await import(realStoryDockPath)) as typeof StoryDock;

beforeEach(() => {
  installBrowserGlobals({ resizeObserver: true, animationFrame: true });
  vi.spyOn(routing, "usePublicPathname").mockReturnValue("/travel");
  vi.spyOn(guidance, "useStoryGuidance").mockReturnValue({ item: null } as never);
  vi.spyOn(guidance, "useStoryObjectiveGuidance").mockReturnValue({
    depth: { points: "full" },
    targets: ["story-target"],
  } as never);
});

afterEach(() => {
  document
    .querySelectorAll("#story-target,[id^='tutorial-']")
    .forEach((target) => target.remove());
  cleanup();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

/** Render the story ring over one target that marks its outline as `shape`. */
const ringTarget = (
  shape?: "hex",
  pin?: string,
  {
    id = "story-target",
    isHidden = false,
    box = new DOMRect(100, 100, 80, 40),
    parent = document.body,
  } = {},
) => {
  const target = document.createElement("div");
  target.id = id;
  if (shape) target.setAttribute("data-spotlight-shape", shape);
  if (pin) target.setAttribute("data-spotlight-pin", pin);
  target.getBoundingClientRect = () => box;
  parent.append(target);
  return render(
    <Provider>
      <StorySpotlight isHidden={isHidden} />
    </Provider>,
  );
};

describe("story spotlight", () => {
  it("only asks to reveal collapsed controls ahead of the first usable target", () => {
    vi.spyOn(guidance, "useStoryObjectiveGuidance").mockReturnValue({
      depth: { points: "full" },
      targets: ["tutorial-first", "story-target", "tutorial-last"],
    } as never);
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
    try {
      ringTarget();
      expect(revealed).toEqual(["tutorial-first"]);
    } finally {
      actions.remove();
    }
  });

  it("rings a map tile as its hex", async () => {
    ringTarget("hex");
    await waitFor(() =>
      expect(document.querySelector("[data-spotlight-keep] polygon")).not.toBeNull(),
    );
  });

  it("keeps a pin standing on the tile in front of its ring", async () => {
    ringTarget("hex", "0.25,-0.5,0.5,1");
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
    ringTarget("hex", "0.35,-0.45,0.3,1.45,figure");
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
    vi.spyOn(guidance, "useStoryGuidance").mockReturnValue({
      item: { kind: "chapterReady", navigation: "G3" },
    } as never);
    vi.spyOn(guidance, "useStoryObjectiveGuidance").mockReturnValue(undefined);
    const { rerender } = ringTarget(undefined, undefined, {
      id: "tutorial-academy",
      isHidden: true,
    });
    expect(document.querySelector("[data-spotlight-keep]")).toBeNull();
    rerender(
      <Provider>
        <StorySpotlight isHidden={false} />
      </Provider>,
    );
    await waitFor(() =>
      expect(document.querySelector("[data-spotlight-keep]")).not.toBeNull(),
    );
  });

  it("rings Assign XP, then Level up's confirmation, for a level before the chapter", async () => {
    const mockItem = (item: object) =>
      vi.spyOn(guidance, "useStoryGuidance").mockReturnValue({
        item: { ...item, chapter: BLACKSTEEL_CHAPTERS[0] },
      } as never);
    vi.spyOn(guidance, "useStoryObjectiveGuidance").mockReturnValue(undefined);
    mockItem({ kind: "assignXp", experience: 17_500 });
    ringTarget(undefined, undefined, { id: "tutorial-unassigned-stats" });
    await waitFor(() =>
      expect(document.querySelector("[data-spotlight-keep]")).not.toBeNull(),
    );
    cleanup();
    document.getElementById("tutorial-unassigned-stats")?.remove();
    expect(document.querySelector("[data-spotlight-keep]")).toBeNull();
    // The confirmation stands in a dialog over the page.
    mockItem({ kind: "levelUp", level: 6 });
    ringTarget(undefined, undefined, {
      id: "tutorial-level-up-modal-proceed",
      isHidden: true,
    });
    await waitFor(() =>
      expect(document.querySelector("[data-spotlight-keep]")).not.toBeNull(),
    );
  });

  it("leaves room above the dock for both rows of combat choices on a phone", () => {
    vi.spyOn(routing, "usePublicPathname").mockReturnValue("/profile/experience");
    vi.spyOn(guidance, "useStoryGuidance").mockReturnValue({
      item: { kind: "assignXp", chapter: BLACKSTEEL_CHAPTERS[0], experience: 17_500 },
    } as never);
    const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    ringTarget(undefined, undefined, {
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
    const dock = document.createElement("aside");
    dock.setAttribute("data-activity-dock", "");
    dock.getBoundingClientRect = () => new DOMRect(0, 500, 390, 220);
    document.body.append(page, dock);
    const layer = () => document.querySelector("[data-spotlight-keep]")?.parentElement;
    const box = new DOMRect(100, 480, 120, 40);
    const restoreMedia = swapProperty(window, "matchMedia", () => ({ matches: true }));
    try {
      ringTarget(undefined, undefined, { parent: page, box });
      expect(page.scrollBy).toHaveBeenCalledWith({
        top: box.top - window.innerHeight * 0.2,
        behavior: "auto",
      });
      await waitFor(() => expect(layer()?.className).toContain("z-[39]"));
      cleanup();
      const confirmation = document.createElement("div");
      confirmation.setAttribute("role", "alertdialog");
      page.replaceChildren(confirmation);
      vi.spyOn(guidance, "useStoryGuidance").mockReturnValue({
        item: { kind: "chapterActive" },
      } as never);
      ringTarget(undefined, undefined, { parent: confirmation, box, isHidden: true });
      await waitFor(() => expect(layer()?.className).toContain("z-[60]"));
      expect(page.scrollBy).toHaveBeenCalledTimes(1);
    } finally {
      restoreMedia();
      page.remove();
      dock.remove();
    }
  });

  it("keeps the dock readable over a tall target that runs under it", async () => {
    const dock = document.createElement("aside");
    dock.setAttribute("data-activity-dock", "");
    document.body.append(dock);
    const layer = () => document.querySelector("[data-spotlight-keep]")?.parentElement;
    const placeDock = async (box: DOMRect) => {
      dock.getBoundingClientRect = () => box;
      ringTarget();
      await waitFor(() => expect(layer()).toBeTruthy());
    };
    try {
      await placeDock(new DOMRect(90, 120, 40, 100));
      expect(layer()?.className).toContain("z-[39]");
      cleanup();
      document.querySelector("#story-target")?.remove();
      // Hidden whole, the control has nothing but its ring to show where it is.
      await placeDock(new DOMRect(50, 50, 300, 300));
      expect(layer()?.className).toContain("z-[60]");
    } finally {
      dock.remove();
    }
  });

  it("rings a control as a box", async () => {
    ringTarget();
    await waitFor(() =>
      expect(document.querySelector("[data-spotlight-keep]")).not.toBeNull(),
    );
    expect(document.querySelector("[data-spotlight-keep] polygon")).toBeNull();
  });
});
