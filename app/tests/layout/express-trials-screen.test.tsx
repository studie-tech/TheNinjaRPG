import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as navigation from "next/navigation";
import * as client from "@/app/_trpc/client";
import { TUTORIAL_STEPS_FINGERPRINT } from "@/drizzle/constants";
import { ExpressTrialsScreen } from "@/layout/TutorialScreens";
import * as toast from "@/libs/toast";
import { TUTORIAL_STEPS } from "@/libs/tutorialSteps";
import * as UserContext from "@/utils/UserContext";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";

type Result = { success: boolean; message: string; userPatch?: unknown };
type Options = {
  onMutate: () => unknown;
  onSuccess: (result: Result, variables: unknown, context: unknown) => Promise<void>;
};

const state = {
  push: vi.fn(),
  start: vi.fn(),
  result: { success: true, message: "Skipped", userPatch: {} } as Result,
  order: [] as string[],
};
const spies: { mockRestore: () => void }[] = [];

beforeEach(() => {
  installBrowserGlobals();
  state.push.mockClear();
  state.start.mockClear();
  state.order = [];
  state.result = { success: true, message: "Skipped", userPatch: {} };
  state.push.mockImplementation(() => state.order.push("push"));
  spies.push(
    vi
      .spyOn(navigation, "useRouter")
      .mockImplementation(() => ({ push: state.push, replace: vi.fn() }) as never),
  );
  spies.push(vi.spyOn(toast, "showMutationToast").mockImplementation(() => {}));
  spies.push(
    vi.spyOn(UserContext, "useRequiredUserDataSelector").mockImplementation(
      () =>
        ({
          data: { userId: "actor" },
          prepareUserUpdate: () => 1,
          updateUser: async () => {
            // Record completion so navigating without awaiting the profile fails the test.
            await Promise.resolve();
            state.order.push("updateUser");
          },
        }) as never,
    ),
  );
  const invalidate = { invalidate: async () => {} };
  const api = Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({
      jutsu: { getUserJutsus: invalidate, getLoadouts: invalidate },
      item: { getUserItems: invalidate },
    }),
    profile: {
      startExpressTrials: {
        // Runs the mutation's own callbacks, as react-query does on a reply.
        useMutation: (options: Options) => ({
          isPending: false,
          mutate: (variables: unknown) => {
            state.start(variables);
            void options.onSuccess(state.result, variables, options.onMutate());
          },
        }),
      },
    },
  });
  spies.push(api as never);
});

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  for (const spy of spies.splice(0)) spy.mockRestore();
  restoreBrowserGlobals();
});

const skip = () =>
  fireEvent.click(screen.getByRole("button", { name: "Skip to the Genin exam" }));

it("lands the player where the lesson's first control waits once the skip is saved", async () => {
  render(
    <ExpressTrialsScreen
      examStep={40}
      landingPage="/profile/experience"
      onDecline={() => {}}
    />,
  );
  skip();
  expect(state.start).toHaveBeenCalledWith({
    step: 40,
    fingerprint: TUTORIAL_STEPS_FINGERPRINT,
  });
  await waitFor(() => expect(state.push).toHaveBeenCalledWith("/profile/experience"));
  // The profile holds the new lesson before the page that shows it opens.
  expect(state.order).toEqual(["updateUser", "push"]);
});

it("stays put when the skip is refused", async () => {
  state.result = { success: false, message: "Your character changed. Try again." };
  render(
    <ExpressTrialsScreen
      examStep={40}
      landingPage="/profile/experience"
      onDecline={() => {}}
    />,
  );
  skip();
  await waitFor(() => expect(state.start).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(state.push).not.toHaveBeenCalled();
});

it("lands on the experience page, where the Level 5 lesson's pointers start", () => {
  const step = TUTORIAL_STEPS.find((s) => s.id === "genin-level-up");
  // TutorialAssistant passes this page as the landing page after the skip.
  expect(step?.fadedPointers?.whileUnassigned.gameMenuEntryPage).toBe(
    "/profile/experience",
  );
});
