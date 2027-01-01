import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { CoachCard } from "@/layout/tutorial/CoachCard";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";

const originalInnerHeight = window.innerHeight;

beforeEach(() => {
  installBrowserGlobals();
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 900 });
});

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  Object.defineProperty(window, "innerHeight", {
    configurable: true,
    value: originalInnerHeight,
  });
  restoreBrowserGlobals();
});

/** Give an element a fixed viewport box. */
const place = (
  element: Element,
  box: { top: number; left: number; width: number; height: number },
) => {
  element.getBoundingClientRect = () =>
    ({
      ...box,
      x: box.left,
      y: box.top,
      right: box.left + box.width,
      bottom: box.top + box.height,
      toJSON: () => box,
    }) as DOMRect;
};

/**
 * A lesson in a dock of this box whose lead is `leadHeight` px tall, with the page's
 * highlight (what the spotlight keeps in view) at `highlight`.
 */
const lesson = ({
  dock,
  leadHeight = 160,
  highlight,
}: {
  dock: { top: number; left: number; width: number; height: number };
  leadHeight?: number;
  highlight?: { top: number; left: number; width: number; height: number };
}) => {
  if (highlight) {
    const hole = document.body.appendChild(document.createElement("div"));
    hole.setAttribute("data-spotlight-keep", "");
    place(hole, highlight);
  }
  const view = render(
    <aside data-activity-dock>
      <CoachCard
        title="Report for duty"
        foldKey="report"
        action="Walk to the marker: tap it on the map."
        lead={<p data-testid="lead">Welcome home. Every new Genin reports…</p>}
      />
    </aside>,
  );
  const aside = view.container.querySelector("[data-activity-dock]")!;
  place(aside, dock);
  const lead = view.getByTestId("lead").parentElement!;
  Object.defineProperty(lead, "scrollHeight", {
    configurable: true,
    value: leadHeight,
  });
  const page = document.body.appendChild(document.createElement("main"));
  return {
    view,
    tapPage: () => fireEvent.pointerDown(page),
    isFolded: () => !!view.container.querySelector("[data-lead-folded]"),
  };
};

/** A desktop dock: beside the page, a third of the screen tall. */
const desktopDock = { top: 600, left: 16, width: 334, height: 280 };

describe("coach card folding", () => {
  it("keeps the whole lesson open when the dock leaves the page and its highlight in view", () => {
    const { tapPage, isFolded } = lesson({
      dock: desktopDock,
      highlight: { top: 480, left: 480, width: 60, height: 70 },
    });
    tapPage();
    expect(isFolded()).toBe(false);
  });

  it("folds when the open lesson covers the highlighted control, until Show all", () => {
    const { view, tapPage, isFolded } = lesson({
      dock: desktopDock,
      highlight: { top: 640, left: 120, width: 60, height: 40 },
    });
    // A tap inside the dock is reading the lesson.
    fireEvent.pointerDown(view.getByText("Report for duty"));
    expect(isFolded()).toBe(false);
    tapPage();
    expect(isFolded()).toBe(true);
    fireEvent.click(view.getByRole("button", { name: "Show all" }));
    expect(isFolded()).toBe(false);
  });

  it("folds when the open lesson takes more than half the screen", () => {
    const { tapPage, isFolded } = lesson({
      dock: { top: 300, left: 16, width: 343, height: 480 },
    });
    tapPage();
    expect(isFolded()).toBe(true);
  });

  it("keeps a lead that already fits its two folded lines open", () => {
    const { tapPage, isFolded } = lesson({
      dock: { top: 300, left: 16, width: 343, height: 480 },
      leadHeight: 30,
    });
    tapPage();
    expect(isFolded()).toBe(false);
  });
});

it("opens folded where the whole lesson would cover its target, until asked to show all", () => {
  const view = render(
    <CoachCard
      title="Choose your strengths"
      action="Tap Mind, Body, Resolve or Tactics."
      lead={<p>Each specialization raises two stats.</p>}
      foldKey="strengths"
      startFolded
    />,
  );
  const folded = () => view.container.querySelector("[data-lead-folded]");
  expect(folded()).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Show all" }));
  expect(folded()).toBeNull();
  // The next lesson folds by itself again.
  view.rerender(
    <CoachCard
      title="Grow stronger"
      action="Pick a specialization."
      lead={<p>This time the choice is yours.</p>}
      foldKey="stronger"
      startFolded
    />,
  );
  expect(folded()).toBeTruthy();
});

it("lets the call to action show the control it names, and says that is all it does", () => {
  const onAction = vi.fn();
  const view = render(
    <CoachCard title="Item Shop" action="Tap Item shop." onAction={onAction} />,
  );
  const words = view.getByRole("button", {
    name: /^Show me where:\s*Tap Item shop\.$/,
  });
  // An open dialog or drawer holding the control stays open for the tap.
  expect(words.matches("[data-coach-instruction]")).toBe(true);
  fireEvent.click(words);
  expect(onAction).toHaveBeenCalledTimes(1);
  view.rerender(<CoachCard title="Item Shop" action="Tap Item shop." />);
  expect(view.queryByRole("button")).toBeNull();
  expect(view.queryByText(/Show me where/)).toBeNull();
});

describe("coach card nudge", () => {
  const card = (props: { action?: string; nudge?: { key: number; text: string } }) => (
    <CoachCard title="In reach: attack!" foldKey="attack" {...props} />
  );
  const shownNudge = (view: ReturnType<typeof render>) =>
    view.container.querySelector("[data-coach-nudge]");

  it("shows why a press did nothing above the call to action, replaying for a new press", () => {
    const view = render(card({ action: "Select Basic Attack." }));
    expect(shownNudge(view)).toBeNull();
    view.rerender(
      card({
        action: "Select Basic Attack.",
        nudge: { key: 1, text: "Not Meditate yet." },
      }),
    );
    const nudge = shownNudge(view);
    expect(nudge?.textContent).toBe("Not Meditate yet.");
    expect(nudge?.parentElement?.textContent).toContain("Select Basic Attack.");
    view.rerender(
      card({
        action: "Select Basic Attack.",
        nudge: { key: 2, text: "Not Meditate yet." },
      }),
    );
    // A new key remounts the callout, which restarts its shake.
    expect(shownNudge(view)).not.toBe(nudge);
  });

  it("shows the nudge alone for a lesson without a call to action", () => {
    const view = render(
      card({ nudge: { key: 1, text: "Your opponent is acting: wait for your turn." } }),
    );
    expect(shownNudge(view)?.textContent).toBe(
      "Your opponent is acting: wait for your turn.",
    );
  });
});

describe("coach card skip control", () => {
  const onDismiss = vi.fn();
  const card = (progress?: { position: number; total: number }) => (
    <CoachCard
      title="Your Energy"
      progress={progress}
      action="Tap Next, and we'll spend some."
      footer={<button type="button">Next</button>}
      onDismiss={onDismiss}
    />
  );
  beforeEach(() => onDismiss.mockClear());

  it("names the skip in words at the end of the progress bar, away from the step's controls", () => {
    const view = render(card({ position: 2, total: 5 }));
    const skip = view.getByRole("button", { name: "Skip tutorial" });
    expect(skip.textContent).toBe("Skip tutorial");
    expect(skip.parentElement?.querySelector("[role=progressbar]")).not.toBeNull();
    expect(skip.closest("header")).toBeNull();
    const next = view.getByRole("button", { name: "Next" });
    expect(next.closest("fieldset")?.contains(skip)).toBe(false);
    fireEvent.click(skip);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("keeps the skip in the header of a card without progress", () => {
    const view = render(card());
    expect(
      view.getByRole("button", { name: "Skip tutorial" }).closest("header"),
    ).not.toBeNull();
  });
});

it("offers the marked action on demand and surfaces a missed input immediately", () => {
  const props = {
    compact: "combat" as const,
    title: "Pick your target",
    action: "Tap your opponent.",
    lead: "Aim at the highlighted hex.",
    worldCue: "marker" as const,
  };
  const view = render(<CoachCard {...props} />);
  const button = () => view.getByRole("button", { name: /Tutorial help and options/ });
  expect(view.queryByText(props.title)).toBeNull();
  expect(button().querySelector(".sr-only")?.textContent).toBe(props.action);
  fireEvent.click(button());
  expect(view.getByText(props.lead)).toBeTruthy();
  fireEvent.click(button());
  view.rerender(<CoachCard {...props} nudge={{ key: 1, text: "Too far away." }} />);
  expect(button().textContent).toContain("Too far away.");
  view.rerender(<CoachCard {...props} worldCue="hint" />);
  expect(button().querySelector(".sr-only")).toBeNull();
  expect(button().textContent).toContain(props.action);
});

it("keeps the active move in view while help reveals costs and tutorial options", () => {
  const onDismiss = vi.fn();
  const view = render(
    <CoachCard
      compact="combat"
      title="Close the distance"
      progress={{ position: 2, total: 4 }}
      lead="Moving costs 10 AP."
      action="Select Move."
      onDismiss={onDismiss}
    />,
  );
  expect(view.getByText("Select Move.")).toBeTruthy();
  expect(view.queryByText("Moving costs 10 AP.")).toBeNull();
  const help = view.getByRole("button", { name: "Tutorial help and options" });
  fireEvent.click(help);
  expect(help.getAttribute("aria-expanded")).toBe("true");
  expect(view.getByText("Moving costs 10 AP.")).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Skip tutorial" }));
  expect(onDismiss).toHaveBeenCalledTimes(1);
});
