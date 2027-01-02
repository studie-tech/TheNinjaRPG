import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import {
  cleanup,
  fireEvent,
  render as renderInteractive,
} from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import * as client from "@/app/_trpc/client";
import type { ContentProposalStatus } from "@/drizzle/constants";
import * as battlefieldPreview from "@/layout/BattlefieldPreview";
import * as ContentImage from "@/layout/ContentImage";
import { ContentReviewDetail } from "@/layout/ContentReviewDetail";
import * as ItemWithEffects from "@/layout/ItemWithEffects";
import { spyOnToasts } from "../setup/toastMock";
import { mockUserContextValue } from "../setup/userContext";

const state: {
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  applied: Record<string, unknown> | null;
  media: ReturnType<typeof imageCandidate>[];
  payload: Record<string, unknown> | null;
} = { before: {}, after: {}, applied: null, media: [], payload: null };
let canReview = false;
let revision = new Date("2026-10-02T10:00:00.000Z");
let status: ContentProposalStatus = "PENDING";
let isUndoing = false;
let undoResult: { success: boolean; message: string } | undefined;
const approve = vi.fn();
const unreject = vi.fn();

const imageCandidate = (id: string) => ({
  id,
  path: "image",
  kind: "IMAGE",
  source: "GENERATED",
  externalId: null,
  title: id,
  url: `https://example.com/${id}.webp`,
  lengthMs: null,
  chosen: false,
  currentValue: "old",
});

const api = {
  useUtils: () => ({}),
  contentReview: {
    getProposal: {
      useQuery: () => ({
        isPending: false,
        data: {
          id: "proposal",
          status,
          canReview,
          category: "VISUAL",
          title: "Update quest image",
          rationale: "Show the quest emblem",
          createdAt: new Date().toISOString(),
          statusChangedAt: revision,
          targets: [],
          basis: [],
          assets: {},
          changes: [
            {
              id: "change",
              entityType: "QUEST",
              operation: "UPDATE",
              label: "Quest",
              name: "Scene quest",
              ...state,
            },
          ],
        },
      }),
    },
    approve: { useMutation: () => ({ isPending: false, mutate: approve }) },
    reject: { useMutation: () => ({ isPending: false }) },
    unreject: {
      useMutation: () => ({ isPending: isUndoing, mutate: unreject, data: undoResult }),
    },
    revert: { useMutation: () => ({ isPending: false }) },
  },
};

const render = () =>
  renderToStaticMarkup(
    <ContentReviewDetail
      id="proposal"
      position={{ index: 0, total: 1 }}
      onMove={vi.fn()}
      onDecided={vi.fn()}
    />,
  );

describe("proposal review detail", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });
  beforeEach(() => {
    Object.assign(vi.spyOn(client, "api" as never), api);
    vi.spyOn(battlefieldPreview, "BattlefieldPreview").mockImplementation(() => null);
    vi.spyOn(ItemWithEffects, "default").mockImplementation(() => null);
    spyOnToasts();
    vi.spyOn(ContentImage, "default").mockImplementation((({
      image,
      alt,
    }: {
      image: string;
      alt: string;
    }) => <img src={image} alt={alt} />) as never);
    mockUserContextValue({
      prepareUserUpdate: vi.fn(),
      updateUser: vi.fn(),
    } as never);
    state.before = {};
    state.after = {};
    state.applied = null;
    state.media = [];
    state.payload = null;
    canReview = false;
    revision = new Date("2026-10-02T10:00:00.000Z");
    status = "PENDING";
    isUndoing = false;
    undoResult = undefined;
    approve.mockClear();
    unreject.mockClear();
  });

  it("lets reviewers undo a rejection of the revision they are viewing", () => {
    canReview = true;
    status = "REJECTED";
    const view = renderInteractive(
      <ContentReviewDetail
        id="proposal"
        position={{ index: 0, total: 1 }}
        onMove={vi.fn()}
        onDecided={vi.fn()}
      />,
    );
    fireEvent.click(view.getByRole("button", { name: "Undo rejection" }));
    expect(unreject).toHaveBeenCalledWith({
      id: "proposal",
      expectedStatusChangedAt: revision.toISOString(),
    });
    expect(view.queryByRole("button", { name: /Approve and apply/ })).toBeNull();
  });

  it("hides undo from non-reviewers and proposals that are not rejected", () => {
    status = "REJECTED";
    expect(render()).not.toContain("Undo rejection");
    canReview = true;
    for (const next of ["PENDING", "APPLIED", "OUTDATED", "REVERTED"] as const) {
      status = next;
      expect(render()).not.toContain("Undo rejection");
    }
  });

  it("disables undo while pending and shows a recoverable failure beside the button", () => {
    canReview = true;
    status = "REJECTED";
    isUndoing = true;
    const view = renderInteractive(
      <ContentReviewDetail
        id="proposal"
        position={{ index: 0, total: 1 }}
        onMove={vi.fn()}
        onDecided={vi.fn()}
      />,
    );
    expect(
      (view.getByRole("button", { name: /Undo rejection/ }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    isUndoing = false;
    undoResult = {
      success: false,
      message: "This suggestion changed. Reload before undoing its rejection.",
    };
    view.rerender(
      <ContentReviewDetail
        id="proposal"
        position={{ index: 0, total: 1 }}
        onMove={vi.fn()}
        onDecided={vi.fn()}
      />,
    );
    expect(view.getByRole("alert").textContent).toBe(undoResult.message);
    expect(
      (view.getByRole("button", { name: "Undo rejection" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });

  it("previews nested image URLs while keeping unrelated IDs as text", () => {
    state.after = {
      content: {
        objectives: [{ image: "https://example.com/image.webp", targetId: "next" }],
      },
    };
    const html = render();
    expect(html).toContain('src="https://example.com/image.webp"');
    expect(html).not.toContain('src="https://example.com/new.webp"');
  });

  it("clears media picks, exclusions and approval confirmation on a refined revision", () => {
    canReview = true;
    state.after = {
      description: "Proposed description",
      image: "https://example.com/first.webp",
    };
    state.media = [imageCandidate("first"), imageCandidate("second")];
    const detail = (
      <ContentReviewDetail
        id="proposal"
        position={{ index: 0, total: 1 }}
        onMove={vi.fn()}
        onDecided={vi.fn()}
      />
    );
    const view = renderInteractive(detail);
    fireEvent.click(view.getByRole("button", { name: /Edit/ }));
    fireEvent.change(view.getByRole("textbox"), { target: { value: "Staff wording" } });
    fireEvent.click(view.getAllByRole("radio")[1]!);
    fireEvent.click(view.getAllByRole("checkbox")[1]!);
    fireEvent.keyDown(document.body, { key: "a" });
    expect(view.getByText("Press A again to apply")).toBeTruthy();

    revision = new Date("2026-10-02T10:01:00.000Z");
    view.rerender(
      <ContentReviewDetail
        id="proposal"
        position={{ index: 0, total: 1 }}
        onMove={vi.fn()}
        onDecided={vi.fn()}
      />,
    );
    expect(
      view
        .getAllByRole("checkbox")
        .every((input) => (input as HTMLInputElement).checked),
    ).toBe(true);
    expect((view.getAllByRole("radio")[0] as HTMLInputElement).checked).toBe(true);
    expect(view.queryByText("Press A again to apply")).toBeNull();
    fireEvent.keyDown(document.body, { key: "a" });
    expect(approve).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: "a" });
    expect(approve).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedStatusChangedAt: revision.toISOString(),
        exclude: [],
        edits: [],
        media: [],
      }),
    );
  });
});
