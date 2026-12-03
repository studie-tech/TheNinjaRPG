import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { cleanup, render, waitFor } from "@testing-library/react";
import { Provider } from "jotai";
import * as guidance from "@/hooks/useStoryGuidance";
import type * as StoryDock from "@/layout/StoryDock";
import * as routing from "@/utils/routing";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";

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
  cleanup();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

/** Render the story ring over one target that marks its outline as `shape`. */
const ringTarget = (shape?: "hex", pin?: string) => {
  const target = document.createElement("div");
  target.id = "story-target";
  if (shape) target.setAttribute("data-spotlight-shape", shape);
  if (pin) target.setAttribute("data-spotlight-pin", pin);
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

  it("keeps a pin standing on the tile in front of its ring", async () => {
    const target = ringTarget("hex", "0.25,-0.5,0.5,1");
    try {
      await waitFor(() =>
        expect(
          document.querySelector("[data-spotlight-keep] mask ellipse[fill='black']"),
        ).not.toBeNull(),
      );
      const maskId = document
        .querySelector("[data-spotlight-keep] mask ellipse")
        ?.closest("mask")?.id;
      for (const ring of document.querySelectorAll(
        "[data-spotlight-keep] svg > polygon",
      ))
        expect(ring.getAttribute("mask")).toBe(`url(#${maskId})`);
    } finally {
      target.remove();
    }
  });

  it("keeps a figure standing on the tile in front of its ring", async () => {
    const target = ringTarget("hex", "0.35,-0.45,0.3,1.45,figure");
    try {
      await waitFor(() =>
        expect(
          document.querySelector("[data-spotlight-keep] mask polygon[fill='black']"),
        ).not.toBeNull(),
      );
      const body = document.querySelector(
        "[data-spotlight-keep] mask polygon[fill='black']",
      );
      expect(body?.getAttribute("points")?.split(" ")).toHaveLength(4);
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
