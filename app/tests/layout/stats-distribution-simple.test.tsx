import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import {
  BLACKSTEEL_CHAPTERS,
  ELEMENTAL_MASTERY_CAP,
  getCombatStatCap,
  getUserCaps,
} from "@/drizzle/constants";
import * as tutorial from "@/hooks/tutorial";
import DistributeStatsForm from "@/layout/StatsDistributionForm";
import { getStoryLevelGuide } from "@/libs/storyObjectiveGuide";
import { TUTORIAL_STEPS } from "@/libs/tutorialSteps";
import type { UserWithRelations } from "@/routers/profile";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";

beforeEach(() => {
  installBrowserGlobals();
  vi.spyOn(tutorial, "useTutorialStep").mockReturnValue({
    currentStep: null,
    completeTutorialAction: vi.fn(async () => {}),
  } as unknown as ReturnType<typeof tutorial.useTutorialStep>);
});

afterEach(() => {
  cleanup();
  restoreBrowserGlobals();
  vi.restoreAllMocks();
});

const caps = getUserCaps("JONIN");
const statCap = getCombatStatCap(caps, "offence");
const genCap = getCombatStatCap(caps, "strength");

const trainee = {
  rank: "JONIN",
  status: "AWAKE",
  earnedExperience: 1001,
  offence: statCap,
  defence: statCap,
  strength: genCap,
  speed: genCap,
  intelligence: genCap - 100,
  willpower: 10,
  ninjutsuMastery: 10,
  genjutsuMastery: 10,
  taijutsuMastery: 10,
  bukijutsuMastery: 10,
  bloodlineMastery: 10,
  sageMastery: 10,
  masteryRanks: {},
  primaryElement: "Fire",
  secondaryElement: null,
  elementalMastery: { Lightning: ELEMENTAL_MASTERY_CAP },
} as unknown as NonNullable<UserWithRelations>;

const mount = (onAccept = vi.fn(), userData = trainee, includeMasteries = false) => {
  const view = render(
    <DistributeStatsForm
      includeMasteries={includeMasteries}
      showWrapper={false}
      userData={userData}
      availableStats={userData.earnedExperience}
      onAccept={onAccept}
      isPending={false}
    />,
  );
  if (includeMasteries) fireEvent.click(view.getByRole("button", { name: "Simple" }));
  return view;
};
const preset = (view: ReturnType<typeof render>, name: string) =>
  view
    .getAllByRole("button")
    .find((button) => button.querySelector("p")?.textContent === name)!;

describe("simple experience presets", () => {
  it("disables a preset only when every one of its stats is capped", () => {
    const view = mount();
    expect(preset(view, "Body").getAttribute("aria-disabled")).toBe("true");
    expect(preset(view, "Body").textContent).toContain("Stats maxed");
    for (const name of ["Mind", "Resolve", "Tactics"]) {
      expect(preset(view, name).getAttribute("aria-disabled")).toBe("false");
      expect(preset(view, name).textContent).not.toContain("Stats maxed");
    }
  });

  it("previews capped stats in the chosen card and applies the spilled split on Assign", () => {
    const accept = vi.fn();
    const view = mount(accept);
    fireEvent.click(preset(view, "Mind"));
    expect(view.queryByRole("dialog")).toBeNull();
    expect(accept).not.toHaveBeenCalled();
    const items = [
      ...view.getByRole("list", { name: "Mind split" }).querySelectorAll("li"),
    ];
    expect(items.map((item) => [item.textContent, item.className])).toEqual([
      ["Willpower +901", ""],
      ["Intelligence +100", ""],
      ["Offence +0 (maxed)", "font-semibold text-red-500"],
      ["Defence +0 (maxed)", "font-semibold text-red-500"],
    ]);
    fireEvent.click(view.getByRole("button", { name: "Assign" }));
    expect(accept).toHaveBeenCalledTimes(1);
    expect(accept.mock.calls[0]![0]).toEqual(
      expect.objectContaining({
        offence: 0,
        defence: 0,
        strength: 0,
        speed: 0,
        intelligence: 100,
        willpower: 901,
      }),
    );
  });

  it("compares presets by tapping them in turn, one chosen at a time", () => {
    const accept = vi.fn();
    const view = mount(accept);
    fireEvent.click(preset(view, "Mind"));
    fireEvent.click(
      view.getByRole("button", { name: "Tactics Intelligence and speed" }),
    );
    expect(preset(view, "Mind").getAttribute("aria-pressed")).toBe("false");
    expect(preset(view, "Tactics").getAttribute("aria-pressed")).toBe("true");
    expect(view.queryByRole("list", { name: "Mind split" })).toBeNull();
    expect(view.getByRole("list", { name: "Tactics split" }).textContent).toContain(
      "Speed +0 (maxed)",
    );
    expect(view.getAllByRole("button", { name: "Assign" })).toHaveLength(1);
    // A preset with every stat capped cannot be chosen.
    fireEvent.click(preset(view, "Body"));
    expect(view.queryByRole("list", { name: "Body split" })).toBeNull();
    expect(accept).not.toHaveBeenCalled();
  });

  it("keeps a refused preset chosen and closes an accepted one", async () => {
    let settle: (accepted: boolean) => void = () => {};
    const accept = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          settle = resolve;
        }),
    );
    const view = mount(accept);
    fireEvent.click(preset(view, "Mind"));
    fireEvent.click(view.getByRole("button", { name: "Assign" }));
    // While it is assigned, the card says so and the others cannot be chosen.
    expect(view.getByRole("status").textContent).toBe("Assigning");
    fireEvent.click(preset(view, "Tactics"));
    expect(preset(view, "Tactics").getAttribute("aria-pressed")).toBe("false");
    await act(async () => settle(false));
    expect(preset(view, "Mind").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(view.getByRole("button", { name: "Assign" }));
    await act(async () => settle(true));
    expect(preset(view, "Mind").getAttribute("aria-pressed")).toBe("false");
    expect(view.queryByRole("button", { name: "Assign" })).toBeNull();
  });

  it("gives each combat preset's Assign a target of the assignment lesson", () => {
    const lesson = TUTORIAL_STEPS.find((step) => step.id === "combat-assign-form")!;
    const view = mount(vi.fn(), {
      ...trainee,
      offence: 0,
      defence: 0,
      strength: 0,
      speed: 0,
      intelligence: 0,
    } as typeof trainee);
    for (const name of ["Mind", "Body", "Resolve", "Tactics"]) {
      fireEvent.click(preset(view, name));
      const card = preset(view, name).parentElement!;
      const id = within(card).getByRole("button", { name: "Assign" }).id;
      expect(lesson.elementIds).toContain(id);
      expect(lesson.elementActions?.[id]).toBe(
        "Tap Assign, or tap another path to compare.",
      );
    }
    // The other paths stay lit beside the chosen one's Assign.
    expect(lesson.marks).toContainEqual({
      selector: "#tutorial-specialization-options",
      label: "",
    });
  });

  it("labels elemental presets that cannot take points", () => {
    const view = mount(vi.fn(), trainee, true);
    expect(preset(view, "Lightning Mastery").textContent).toContain("Fully mastered");
    expect(preset(view, "Lightning Mastery").getAttribute("aria-disabled")).toBe(
      "true",
    );
    expect(preset(view, "Water Mastery").getAttribute("aria-disabled")).toBe("false");
    cleanup();
    const asleep = mount(
      vi.fn(),
      { ...trainee, status: "BATTLE" } as typeof trainee,
      true,
    );
    expect(preset(asleep, "Water Mastery").textContent).toContain("Must be awake");
    expect(preset(asleep, "Mind").getAttribute("aria-disabled")).toBe("false");
  });
});

describe("opening mode", () => {
  const open = (initialTab?: "Simple" | "Advanced") =>
    render(
      <DistributeStatsForm
        includeMasteries
        initialTab={initialTab}
        showWrapper={false}
        userData={trainee}
        availableStats={trainee.earnedExperience}
        onAccept={vi.fn()}
        isPending={false}
      />,
    );

  it("opens a form with masteries where they are placed", () => {
    const view = open();
    expect(view.getByText("Choose how many points go into each stat.")).toBeDefined();
    expect(preset(view, "Mind")).toBeUndefined();
  });

  it("opens on the presets when the caller leads with them", () => {
    const view = open("Simple");
    expect(preset(view, "Mind")).toBeDefined();
  });

  it("guides a player on Advanced back to Simple before pointing at presets", () => {
    const guide = getStoryLevelGuide(
      { kind: "assignXp", chapter: BLACKSTEEL_CHAPTERS[0], experience: 17_500 },
      "/profile/experience",
    )!;
    const view = open("Simple");
    const target = () => guide.targets.find((id) => document.getElementById(id));
    fireEvent.click(view.getByRole("button", { name: "Advanced" }));
    expect(target()).toBe("tutorial-Simple");
    expect(guide.getAction(target())).toBe("Open the Simple tab.");
    fireEvent.click(view.getByRole("button", { name: "Simple" }));
    expect(target()).toBe("tutorial-specialization-options");
    expect(guide.getAction(target())).toContain("Tap Mind");
  });

  it.each([{ isRedistribution: true }, { advanceTutorial: false }])(
    "keeps player XP targets off other allocations (%j)",
    (props) => {
      const view = render(
        <DistributeStatsForm
          {...props}
          showWrapper={false}
          userData={trainee}
          availableStats={trainee.earnedExperience}
          onAccept={vi.fn()}
          isPending={false}
        />,
      );
      if ("advanceTutorial" in props) {
        fireEvent.click(preset(view, "Mind"));
        expect(view.getByRole("button", { name: "Assign" })).toBeTruthy();
      }
      expect(view.container.querySelectorAll('[id^="tutorial-"]').length).toBe(0);
    },
  );

  it("keeps the assignment lessons' target on the page on either tab", () => {
    const view = open("Simple");
    const target = () => view.container.querySelector("#tutorial-stats-distribution");
    expect(target()?.contains(preset(view, "Mind"))).toBe(true);
    fireEvent.click(view.getByRole("button", { name: "Advanced" }));
    expect(preset(view, "Mind")).toBeUndefined();
    expect(target()?.querySelector("form")).toBeTruthy();
    expect(
      TUTORIAL_STEPS.find((step) => step.id === "combat-assign-form")?.elementIds,
    ).toContain("tutorial-stats-distribution");
    for (const id of ["mission-level-up", "genin-level-up"])
      expect(TUTORIAL_STEPS.find((step) => step.id === id)?.revealId).toBe(
        "tutorial-stats-distribution",
      );
  });
});
