import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as surveyHooks from "@/hooks/useSurveys";
import * as ContentBox from "@/layout/ContentBox";
import { playerDraftKey, readPlayerDraft } from "@/libs/playerDrafts";
import { Surveys } from "@/screens/manual/opinions/Surveys";
import * as UserContext from "@/utils/UserContext";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
  swapProperty,
} from "../setup/browserGlobals";

const prompt = {
  id: "game-feedback",
  title: "The future of the game",
  description:
    "How is the game?\n\nConsider these questions:\n- What works well?\n- What should we improve?",
  reputationReward: 5,
  isActive: true,
  answered: false,
};
let prompts = [{ ...prompt }];
let role = "USER";
const submit = {
  mutateAsync: vi.fn(
    (_values: unknown): Promise<{ success: boolean; message: string }> =>
      new Promise(() => {}),
  ),
  isPending: false,
  variables: undefined as { surveyId: string } | undefined,
  error: undefined as Error | undefined,
  data: undefined as { success: boolean; message: string } | undefined,
};
const create = { mutate: vi.fn(), isPending: false };

beforeEach(() => {
  installBrowserGlobals();
  prompts = [{ ...prompt }];
  role = "USER";
  Object.assign(submit, {
    isPending: false,
    variables: undefined,
    error: undefined,
    data: undefined,
  });
  create.isPending = false;
  sessionStorage.clear();
  submit.mutateAsync.mockReset().mockImplementation(() => new Promise(() => {}));
  create.mutate.mockClear();
  vi.spyOn(UserContext, "useUserDataSelector").mockImplementation(
    () => ({ data: { role, userId: "survey-player" } }) as never,
  );
  vi.spyOn(ContentBox, "default").mockImplementation(
    ({ children, topRightContent }) => (
      <div>
        {topRightContent}
        {children}
      </div>
    ),
  );
  vi.spyOn(surveyHooks, "useSurveys").mockImplementation(
    () =>
      ({
        surveys: { data: { pages: [{ data: prompts }] }, isPending: false },
        submit,
      }) as never,
  );
  vi.spyOn(surveyHooks, "useManageSurveys").mockImplementation(
    () => ({ create, setActive: { isPending: false } }) as never,
  );
});

afterEach(() => {
  cleanup();
  restoreBrowserGlobals();
  vi.restoreAllMocks();
});

it("validates both response fields and submits a numeric rating without owner controls", async () => {
  const view = render(<Surveys />);
  expect(view.queryByText("Owner controls")).toBeNull();
  expect(view.queryByRole("button", { name: "Create survey" })).toBeNull();
  expect(view.getAllByRole("listitem")).toHaveLength(2);
  fireEvent.click(view.getByRole("button", { name: "Submit feedback" }));
  await waitFor(() => expect(view.getAllByRole("alert")).toHaveLength(2));
  expect(submit.mutateAsync).not.toHaveBeenCalled();
  const rating = view.getByRole("radio", { name: "Rating 4 of 5" });
  fireEvent.click(rating);
  fireEvent.change(view.getByRole("textbox", { name: "Your feedback" }), {
    target: { value: "More cooperative events would help." },
  });
  fireEvent.click(view.getByRole("button", { name: "Submit feedback" }));
  await waitFor(() =>
    expect(submit.mutateAsync).toHaveBeenCalledWith({
      surveyId: prompt.id,
      score: 4,
      description: "More cooperative events would help.",
    }),
  );
  expect((rating as HTMLInputElement).checked).toBe(true);
});

it("preserves feedback through pending, transport and expected rejection states", async () => {
  const view = render(<Surveys />);
  fireEvent.click(view.getByRole("radio", { name: "Rating 2 of 5" }));
  fireEvent.change(view.getByRole("textbox", { name: "Your feedback" }), {
    target: { value: "The tutorial needs more guidance." },
  });
  Object.assign(submit, { isPending: true, variables: { surveyId: prompt.id } });
  view.rerender(<Surveys />);
  expect(
    view.getByRole("button", { name: "Submit feedback" }).hasAttribute("disabled"),
  ).toBe(true);
  expect(
    (view.getByRole("radio", { name: "Rating 2 of 5" }) as HTMLInputElement).matches(
      ":disabled",
    ),
  ).toBe(true);
  fireEvent.submit(view.getByRole("form"));
  await waitFor(() => expect(submit.mutateAsync).not.toHaveBeenCalled());
  Object.assign(submit, { isPending: false, error: new Error("offline") });
  view.rerender(<Surveys />);
  expect(view.getByRole("alert").textContent).toContain("Your feedback is still here");
  expect((view.getByRole("textbox") as HTMLTextAreaElement).value).toBe(
    "The tutorial needs more guidance.",
  );
  expect(
    (view.getByRole("radio", { name: "Rating 2 of 5" }) as HTMLInputElement).checked,
  ).toBe(true);
  Object.assign(submit, {
    error: undefined,
    data: { success: false, message: "Please try again." },
  });
  view.rerender(<Surveys />);
  expect(view.getByRole("alert").textContent).toBe("Please try again.");
  expect(
    view.getByRole("button", { name: "Submit feedback" }).hasAttribute("disabled"),
  ).toBe(false);
  prompts = [{ ...prompt, answered: true }];
  view.rerender(<Surveys />);
  expect(view.queryByRole("form")).toBeNull();
  expect(view.getByRole("status").textContent).toContain(
    "Your anonymous response has been submitted",
  );
});

it("previews the owner draft as escaped text and preserves its publishing contract", async () => {
  role = "OWNER";
  const view = render(<Surveys />);
  fireEvent.click(view.getByRole("button", { name: "Create survey" }));
  fireEvent.change(view.getByLabelText("Survey title"), {
    target: { value: "Next update" },
  });
  fireEvent.change(view.getByLabelText("Question and context"), {
    target: { value: "Which features?\n\n- Events\n- <img src=x onerror=alert(1)>" },
  });
  fireEvent.input(view.getByLabelText("Reputation point reward"), {
    target: { value: "10" },
  });
  fireEvent.click(view.getByText("Preview survey"));
  expect(view.getByRole("heading", { name: "Next update" })).toBeDefined();
  expect(view.getByText("<img src=x onerror=alert(1)>")).toBeDefined();
  expect(view.container.querySelector("img[src=x]")).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "Publish survey" }));
  await waitFor(() =>
    expect(create.mutate).toHaveBeenCalledWith(
      {
        title: "Next update",
        description: "Which features?\n\n- Events\n- <img src=x onerror=alert(1)>",
        reputationReward: 10,
      },
      expect.any(Object),
    ),
  );
  create.isPending = true;
  view.rerender(<Surveys />);
  expect(
    view.getByRole("button", { name: "Publish survey" }).hasAttribute("disabled"),
  ).toBe(true);
  expect(view.getByRole("button", { name: "Cancel" }).hasAttribute("disabled")).toBe(
    true,
  );
});

it("shows closed surveys without an answer form or a zero reward promise", () => {
  prompts = [{ ...prompt, isActive: false, reputationReward: 0 }];
  const view = render(<Surveys />);
  expect(view.queryByRole("form")).toBeNull();
  expect(view.queryByText(/reputation points/)).toBeNull();
  expect(
    view.getByText("This survey is closed and no longer accepts responses."),
  ).toBeDefined();
});

it.each([false, true])(
  "acknowledges unsaved survey feedback after unmount without removing newer writing (%s)",
  async (hasNewerDraft) => {
    let finish!: (result: { success: boolean; message: string }) => void;
    submit.mutateAsync.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const view = render(<Surveys />);
    fireEvent.click(view.getByRole("radio", { name: "Rating 4 of 5" }));
    fireEvent.change(view.getByRole("textbox", { name: "Your feedback" }), {
      target: { value: "Saved survey writing A" },
    });
    const key = playerDraftKey("survey-player", `survey:${prompt.id}`);
    const storage = window.sessionStorage;
    const restore = swapProperty(window, "sessionStorage", {
      getItem: storage.getItem.bind(storage),
      removeItem: storage.removeItem.bind(storage),
      setItem() {
        throw Error("quota");
      },
    });
    try {
      fireEvent.change(view.getByRole("textbox", { name: "Your feedback" }), {
        target: { value: "New unsaved survey writing AB" },
      });
      expect(readPlayerDraft(key, ["description", "score"])?.values.description).toBe(
        "Saved survey writing A",
      );
      fireEvent.click(view.getByRole("button", { name: "Submit feedback" }));
      await waitFor(() => expect(submit.mutateAsync).toHaveBeenCalledTimes(1));
      expect(submit.mutateAsync).toHaveBeenCalledWith({
        surveyId: prompt.id,
        score: 4,
        description: "New unsaved survey writing AB",
      });
      view.unmount();
      restore();
      if (hasNewerDraft) {
        const next = render(<Surveys />);
        fireEvent.change(next.getByRole("textbox", { name: "Your feedback" }), {
          target: { value: "Newer feedback after reopening" },
        });
      }
      const current = sessionStorage.getItem(key);
      await act(async () => finish({ success: true, message: "Saved" }));
      if (hasNewerDraft) {
        expect(sessionStorage.getItem(key)).toBe(current);
        expect(readPlayerDraft(key, ["description", "score"])?.values.description).toBe(
          "Newer feedback after reopening",
        );
      } else expect(sessionStorage.getItem(key)).toBeNull();
    } finally {
      restore();
    }
  },
);
