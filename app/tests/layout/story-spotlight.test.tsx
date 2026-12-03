import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { cleanup, render, waitFor } from "@testing-library/react";
import { Provider } from "jotai";
import * as guidance from "@/hooks/useStoryGuidance";
import { StorySpotlight } from "@/layout/StoryDock";
import * as routing from "@/utils/routing";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";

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
  cleanup();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

/** Render the story ring over one target that marks its outline as `shape`. */
const ringTarget = (shape?: "hex") => {
  const target = document.createElement("div");
  target.id = "story-target";
  if (shape) target.setAttribute("data-spotlight-shape", shape);
  target.getBoundingClientRect = () => new DOMRect(100, 100, 80, 40);
  document.body.append(target);
  render(
    <Provider>
      <StorySpotlight isHidden={false} />
    </Provider>,
  );
  return target;
};

describe("story spotlight", () => {
  it("rings a map tile as its hex", async () => {
    const target = ringTarget("hex");
    try {
      await waitFor(() =>
        expect(document.querySelector("[data-spotlight-keep] polygon")).not.toBeNull(),
      );
    } finally {
      target.remove();
    }
  });

  it("rings a control as a box", async () => {
    const target = ringTarget();
    try {
      await waitFor(() =>
        expect(document.querySelector("[data-spotlight-keep]")).not.toBeNull(),
      );
      expect(document.querySelector("[data-spotlight-keep] polygon")).toBeNull();
    } finally {
      target.remove();
    }
  });
});
