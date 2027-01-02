import { afterEach, expect, it } from "bun:test";
import { act, cleanup, render } from "@testing-library/react";
import { MapAnchored } from "@/layout/map/MapAnchored";
import { ConversationPanel, MapSpeech } from "@/layout/map/MapSpeech";
import { SpeechBubble } from "@/layout/map/SpeechBubble";
import { TravelSurfaceContext } from "@/layout/VillageMeeting";
import {
  createMapAnchors,
  type MapAnchorPoint,
  type MapAnchors,
  TILE_HEX_BOX,
} from "@/libs/mapAnchors";
import type { MapSpeechLine } from "@/libs/mapSpeech";
import { LayoutContextProvider } from "@/utils/LayoutContext";

import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";

afterEach(async () => {
  cleanup();
  await act(flushRadixFocus);
  restoreBrowserGlobals();
});

const point = (patch: Partial<MapAnchorPoint> = {}): MapAnchorPoint => ({
  x: 350,
  foot: 320,
  top: 280,
  tile: 40,
  width: 700,
  height: 600,
  ...patch,
});
/** What a scene does each frame: report every wanted anchor, by its actor key or kind. */
const frame = (anchors: MapAnchors, points: Record<string, MapAnchorPoint>) =>
  act(() => {
    for (const [id, { anchor }] of anchors.wanted())
      anchors.report(
        id,
        points[anchor.kind === "actor" ? anchor.key : anchor.kind] ?? null,
      );
  });
const line = (id: string, key: string, patch: Partial<MapSpeechLine> = {}) =>
  ({ id, anchor: { kind: "actor", key }, text: `${key} speaks`, ...patch }) as const;

it("shows a line once its speaker is on the map and follows them as they walk", () => {
  const anchors = createMapAnchors();
  const view = render(
    <MapSpeech anchors={anchors} lines={[line("a", "lemu", { speaker: "Lemu" })]} />,
  );
  const bubble = view.container.querySelector<HTMLElement>("[data-map-speech-line=a]")!;
  expect(bubble.style.visibility).toBe("hidden");
  frame(anchors, { lemu: point() });
  expect(bubble.style.visibility).toBe("");
  expect(bubble.dataset.speechSide).toBe("above");
  expect(view.getByText("Lemu")).toBeTruthy();
  const before = bubble.style.transform;
  frame(anchors, { lemu: point({ x: 420 }) });
  expect(bubble.style.transform).not.toBe(before);
  frame(anchors, {});
  expect(bubble.style.visibility).toBe("hidden");
});

it("moves a bubble at rest out of the way of what comes to stand under it", () => {
  const anchors = createMapAnchors();
  const avoid = [
    {
      anchor: { kind: "actor" as const, key: "double" },
      box: { width: 4, height: 8 },
    },
  ];
  const view = render(
    <MapSpeech anchors={anchors} lines={[line("a", "lemu")]} avoid={avoid} />,
  );
  const bubble = view.container.querySelector<HTMLElement>("[data-map-speech-line=a]")!;
  Object.defineProperty(bubble, "offsetWidth", { value: 160 });
  Object.defineProperty(bubble, "offsetHeight", { value: 60 });
  frame(anchors, { lemu: point() });
  expect(bubble.dataset.speechSide).toBe("above");
  frame(anchors, { lemu: point(), double: point({ foot: 260, top: 220 }) });
  expect(bubble.dataset.speechSide).not.toBe("above");
});

it("only tracks speakers and obstacles while placing bubbles", () => {
  const anchors = createMapAnchors();
  const lines = [line("a", "lemu")];
  const avoid = [{ anchor: { kind: "objective" } }] as const;
  const bubbles = <MapSpeech anchors={anchors} lines={lines} avoid={avoid} />;
  const view = render(bubbles);
  expect(anchors.wanted().size).toBe(2);
  view.rerender(<MapSpeech anchors={anchors} lines={lines} avoid={avoid} subtitles />);
  expect(view.getByText("lemu speaks")).toBeTruthy();
  expect(anchors.wanted().size).toBe(0);
  view.rerender(bubbles);
  expect(anchors.wanted().size).toBe(2);
  view.rerender(<MapSpeech anchors={anchors} lines={[]} avoid={avoid} />);
  expect(anchors.wanted().size).toBe(0);
});

it("announces each character's line and drops the ones that end", () => {
  const anchors = createMapAnchors();
  const lines = [line("a", "lemu"), line("b", "pup", { tone: "shout" })];
  const view = render(<MapSpeech anchors={anchors} lines={lines} />);
  frame(anchors, { lemu: point(), pup: point({ x: 600 }) });
  expect(view.getAllByRole("status").map((status) => status.textContent)).toEqual([
    "lemu speaks",
    "pup speaks",
  ]);
  view.rerender(<MapSpeech anchors={anchors} lines={lines.slice(1)} />);
  expect(view.getAllByRole("status")).toHaveLength(1);
  expect([...anchors.wanted().values()]).toHaveLength(1);
  view.unmount();
  expect(anchors.wanted().size).toBe(0);
});

it("borrows one Travel canvas across turns and returns it when the dialog closes", () => {
  const dock = document.createElement("div");
  const surface = document.createElement("div");
  const canvas = document.createElement("canvas");
  surface.append(canvas);
  dock.append(surface);
  const exchange = (line: string) => (
    <TravelSurfaceContext value={surface}>
      <ConversationPanel
        label="Lesson"
        title="Village gate"
        name="Lemu"
        line={line}
        replies={<button type="button">Continue</button>}
        onClose={() => {}}
      />
    </TravelSurfaceContext>
  );
  installBrowserGlobals({ events: ["Event", "CustomEvent"] });
  const view = render(exchange("Ready?"));
  const dialog = view.getByRole("dialog");
  expect(dialog.querySelector("canvas")).toBe(canvas);
  view.rerender(exchange("Follow me."));
  expect(dialog.querySelector("canvas")).toBe(canvas);
  view.unmount();
  expect(dock.querySelector("canvas")).toBe(canvas);
});

it("reveals a new lesson line while keeping the scroll position during reply updates", () => {
  const exchange = (line: string, reply: string) => (
    <LayoutContextProvider value="sector" isPixelLanding={false}>
      <ConversationPanel
        label="Lesson"
        title="Village gate"
        name="Lemu"
        line={line}
        replies={<button type="button">{reply}</button>}
      />
    </LayoutContextProvider>
  );
  const view = render(exchange("Ready?", "Yes"));
  const panel = view.container.querySelector(".overflow-y-auto")!;
  panel.scrollTop = 100;
  view.rerender(exchange("Ready?", "Please wait…"));
  expect(panel.scrollTop).toBe(100);
  view.rerender(exchange("Follow me.", "Continue"));
  expect(panel.scrollTop).toBe(0);
});

it("lets a line carry the controls that answer it", () => {
  const view = render(
    <SpeechBubble speaker="Lemu" footer={<button type="button">Yes</button>}>
      Ready?
    </SpeechBubble>,
  );
  const answer = view.getByRole("button", { name: "Yes" });
  expect(answer.closest(".pointer-events-auto")).toBeTruthy();
});

it("keeps a box over something on the map and hides it off the map", () => {
  const anchors = createMapAnchors();
  const view = render(
    <MapAnchored
      anchors={anchors}
      anchor={{ kind: "objective" }}
      box={{ width: 2, height: 1 }}
      id="target"
    />,
  );
  const box = view.container.querySelector<HTMLElement>("#target")!;
  expect(box.style.display).toBe("none");
  frame(anchors, { objective: point() });
  expect([box.style.left, box.style.width, box.style.display]).toEqual([
    "310px",
    "80px",
    "",
  ]);
  frame(anchors, { objective: point({ x: -50 }) });
  expect(box.style.display).toBe("none");
});

it("marks a figure standing on a ringed hex, and drops the mark once nothing stands there", () => {
  const anchors = createMapAnchors();
  const anchored = (pin?: { width: number; height: number; isFigure?: boolean }) => (
    <MapAnchored
      anchors={anchors}
      anchor={{ kind: "objective" }}
      box={{ width: 2, height: 1, isOnTile: true }}
      shape="hex"
      pin={pin}
      id="target"
    />
  );
  const view = render(anchored({ width: 0.6, height: 1.45, isFigure: true }));
  const box = view.container.querySelector<HTMLElement>("#target")!;
  frame(anchors, { objective: point() });
  expect(box.dataset.spotlightPin).toBe("0.350,-0.450,0.300,1.450,figure");
  view.rerender(anchored());
  frame(anchors, { objective: point() });
  expect(box.dataset.spotlightPin).toBeUndefined();
});

it("leaves room for guidance extending below a map target", () => {
  const anchors = createMapAnchors();
  const view = render(
    <MapSpeech
      anchors={anchors}
      lines={[line("a", "lemu")]}
      avoid={[
        {
          anchor: { kind: "tile", sector: 1, x: 2, y: 3 },
          box: { width: 2, height: 1, isOnTile: true },
          clearanceBelow: 100,
        },
      ]}
    />,
  );
  const bubble = view.container.querySelector<HTMLElement>("[data-map-speech-line=a]")!;
  Object.defineProperty(bubble, "offsetWidth", { value: 160 });
  Object.defineProperty(bubble, "offsetHeight", { value: 60 });
  frame(anchors, {
    lemu: point({ foot: 400, top: 360 }),
    tile: point({ foot: 280, top: 240 }),
  });
  expect(bubble.dataset.speechSide).not.toBe("above");
});

it("keeps tracks on projected tiles and only formats corners for a spotlight", () => {
  const anchors = createMapAnchors();
  const tile = point({
    polygon: [
      { x: 30, y: 40 },
      { x: 50, y: 20 },
      { x: 110, y: 20 },
      { x: 130, y: 40 },
      { x: 110, y: 60 },
      { x: 50, y: 60 },
    ],
  });
  const held = (shape?: "hex") => (
    <MapAnchored
      id="sign"
      shape={shape}
      anchors={anchors}
      anchor={{ kind: "tile", sector: 1, x: 4, y: 3 }}
      box={TILE_HEX_BOX}
    />
  );
  const view = render(held());
  const sign = view.container.querySelector<HTMLElement>("#sign")!;
  frame(anchors, { tile });
  expect([
    sign.style.left,
    sign.style.top,
    sign.style.width,
    sign.style.height,
  ]).toEqual(["30px", "20px", "100px", "40px"]);
  expect(sign.dataset.spotlightPolygon).toBeUndefined();
  view.rerender(held("hex"));
  frame(anchors, { tile });
  expect(sign.dataset.spotlightPolygon?.split(" ")).toHaveLength(6);
  view.rerender(held());
  frame(anchors, { tile });
  expect(sign.dataset.spotlightPolygon).toBeUndefined();
});

it("leaves the raised objective pin and the walk tile clear of its speaker", () => {
  const anchors = createMapAnchors();
  const view = render(
    <MapSpeech
      anchors={anchors}
      lines={[line("walk", "proctor")]}
      avoid={[{ anchor: { kind: "objective" }, box: TILE_HEX_BOX, clearanceBelow: 48 }]}
    />,
  );
  const bubble = view.container.querySelector<HTMLElement>(
    "[data-map-speech-line=walk]",
  )!;
  Object.defineProperties(bubble, {
    offsetWidth: { value: 210 },
    offsetHeight: { value: 50 },
  });
  frame(anchors, {
    proctor: point({ x: 300, foot: 340, top: 320 }),
    objective: point({ x: 350, foot: 330, top: 252 }),
  });
  const [left, top] = bubble.style.transform.match(/-?\d+(?=px)/g)?.map(Number) ?? [];
  if (left === undefined || top === undefined)
    throw new Error("Missing speech position");
  expect(left + 210 <= 310 || left >= 390 || top + 50 <= 252 || top >= 378).toBe(true);
});
