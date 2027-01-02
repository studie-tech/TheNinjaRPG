import { afterEach, expect, it, vi } from "bun:test";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { DialoguePlayer, DialogueVoice } from "@/layout/DialogueVoice";
import { WalkingCaption } from "@/layout/map/MapSpeech";
import { dialogueKey } from "@/libs/quest/dialogueVoices";
import { STORY_LINES } from "@/libs/storyScene";
import { TUTORIAL_HOSPITALIZED_STEP, TUTORIAL_STEPS } from "@/libs/tutorialSteps";
import * as audio from "@/utils/audio";
import { nodeText } from "@/utils/nodeText";
import { parseHtml } from "@/utils/parse";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";

afterEach(() => {
  cleanup();
  restoreBrowserGlobals();
  vi.restoreAllMocks();
});

it("covers every lesson and the spoken variants on the map and in live visits", () => {
  for (const step of [...TUTORIAL_STEPS, TUTORIAL_HOSPITALIZED_STEP]) {
    for (const line of [
      step.description,
      step.sceneLead?.description,
      step.worldVisit?.says,
      step.mapScene?.says,
      step.afterFight?.returnScene?.says,
      step.afterFight?.description,
      step.afterAction?.description,
      step.fightOpening?.lead,
      step.wayLead,
      step.walkLead,
      step.onArrival?.description,
      step.gameMenuLead,
      ...Object.values(step.worldGuidance ?? {}),
      step.sidebarDescription,
      step.onEntryPage?.description,
      ...Object.values(step.elementDescriptions ?? {}),
      step.fadedPointers?.gameMenuLead,
      step.fadedPointers?.onEntryPage?.description,
    ]) {
      if (!line || (typeof line === "object" && "from" in line)) continue;
      const text = nodeText(typeof line === "string" ? parseHtml(line) : line);
      expect(dialogueKey(text), `${step.id} ${text}`).toBeDefined();
    }
  }
  expect(dialogueKey(STORY_LINES.yelp)).toBeDefined();
  expect(dialogueKey(`${STORY_LINES.order} Changed.`)).toBeUndefined();
});

it("skips a passing control and plays only the settled world instruction", async () => {
  const play = vi.spyOn(audio, "playDialogue").mockReturnValue(null);
  const caption = (text: string) => (
    <>
      <DialoguePlayer volume={1} />
      <DialogueVoice layer="lesson" line={text} delayMs={30} />
    </>
  );
  const view = render(caption(STORY_LINES.order));
  view.rerender(caption(STORY_LINES.yelp));
  await waitFor(() => expect(play).toHaveBeenCalledTimes(1));
  expect(play.mock.calls[0]?.[0]).toBe(dialogueKey(STORY_LINES.yelp));
});

it("gives a scene priority, adjusts volume without restarting and stops on dismissal", async () => {
  const clip = new Audio();
  const play = vi.spyOn(audio, "playDialogue").mockReturnValue(clip);
  const scene = (volume: number) => (
    <>
      <DialoguePlayer volume={volume} />
      <DialogueVoice layer="lesson" line={TUTORIAL_STEPS[0]?.description} />
      <DialogueVoice line={STORY_LINES.order} />
    </>
  );
  const view = render(scene(0));
  expect(play).not.toHaveBeenCalled();
  view.rerender(scene(0.8));
  await waitFor(() => expect(play).toHaveBeenCalledTimes(1));
  const [key, , signal] = play.mock.calls[0] ?? [];
  expect(key).toBe(dialogueKey(STORY_LINES.order));
  view.rerender(scene(0.4));
  expect(clip.volume).toBe(0.4);
  expect(play).toHaveBeenCalledTimes(1);
  view.unmount();
  expect(signal?.aborted).toBe(true);
});

it("lets the pup call over Lemu without replacing her and cancels both when the scene changes", async () => {
  const play = vi.spyOn(audio, "playDialogue").mockReturnValue(null);
  const scene = (chase: boolean) => (
    <>
      <DialoguePlayer volume={1} />
      <DialogueVoice
        line={
          chase
            ? TUTORIAL_STEPS.find((step) => step.sceneLead)?.sceneLead?.description
            : STORY_LINES.order
        }
      />
      {chase && <DialogueVoice layer="call" line={STORY_LINES.yelp} />}
    </>
  );
  const view = render(scene(true));
  await waitFor(() => expect(play).toHaveBeenCalledTimes(2));
  const signals = play.mock.calls.map(([, , signal]) => signal);
  expect(signals.every((signal) => !signal.aborted)).toBe(true);
  view.rerender(scene(false));
  await waitFor(() => expect(play).toHaveBeenCalledTimes(3));
  expect(signals.every((signal) => signal.aborted)).toBe(true);
  expect(play.mock.calls[2]?.[0]).toBe(dialogueKey(STORY_LINES.order));
});

it("lets timed voices finish across cuts, but mutes the whole sequence on dismissal", async () => {
  const first = new Audio();
  const next = new Audio();
  Object.defineProperties(first, {
    paused: { value: false },
    currentTime: { value: 1.8 },
  });
  const play = vi
    .spyOn(audio, "playDialogue")
    .mockReturnValueOnce(first)
    .mockReturnValueOnce(next);
  const scene = (line: string, volume: number) => (
    <>
      <DialoguePlayer volume={volume} />
      <DialogueVoice key={line} sequence="chase" line={line} />
    </>
  );
  const view = render(scene("Watch out! Something’s chasing that pup!", 1));
  await waitFor(() => expect(play).toHaveBeenCalledTimes(1));
  view.rerender(scene(STORY_LINES.order, 1));
  await waitFor(() => expect(play).toHaveBeenCalledTimes(2));
  expect(play.mock.calls.every(([, , signal]) => !signal.aborted)).toBe(true);
  view.rerender(scene(STORY_LINES.order, 0.3));
  expect([first.volume, next.volume]).toEqual([0.3, 0.3]);
  view.unmount();
  expect(play.mock.calls.every(([, , signal]) => signal.aborted)).toBe(true);
});

it("remembers a heard lesson through menu changes but retries a blocked take", async () => {
  const clip = new Audio();
  const play = vi.spyOn(audio, "playDialogue").mockReturnValue(clip);
  const line = TUTORIAL_STEPS.find((step) => step.id === "combat-assign-notice")!
    .worldGuidance!["tutorial-gameBtn"]!;
  const menu = (id?: string) => (
    <>
      <DialoguePlayer volume={1} />
      {id && <DialogueVoice layer="lesson" line={line} lessonId={id} />}
    </>
  );
  const view = render(menu("assign"));
  await waitFor(() => expect(play).toHaveBeenCalledTimes(1));
  view.rerender(menu());
  view.rerender(menu("assign"));
  await waitFor(() => expect(play).toHaveBeenCalledTimes(2));
  clip.currentTime = 1;
  view.rerender(menu());
  await act(async () => {
    view.rerender(menu("assign"));
  });
  expect(play).toHaveBeenCalledTimes(2);
  view.rerender(menu("next"));
  await waitFor(() => expect(play).toHaveBeenCalledTimes(3));
});

it("voices the reason to walk to the Academy alongside the waypoint", async () => {
  installBrowserGlobals({ resizeObserver: true });
  const step = TUTORIAL_STEPS.find((step) => step.id === "academy-building")!;
  const play = vi.spyOn(audio, "playDialogue").mockReturnValue(null);
  const view = render(
    <>
      <DialoguePlayer volume={1} />
      <WalkingCaption lessonId={step.id} line={step.wayLead} />
    </>,
  );
  expect(view.getByRole("status").textContent).toContain(
    "Let’s finish our walk to the Academy. I’ll show you how to train",
  );
  await waitFor(() => expect(play).toHaveBeenCalledTimes(1));
  expect(play.mock.calls[0]?.[0]).toBe(dialogueKey(step.wayLead!));
});
