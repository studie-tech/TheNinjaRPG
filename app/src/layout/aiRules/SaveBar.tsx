"use client";

import { TriangleAlert } from "lucide-react";
import type React from "react";
import { useState } from "react";
import { createPortal } from "react-dom";
import { FeedbackAlert, type MutationFeedback } from "@/layout/FeedbackAlert";
import { cn } from "@/libs/shadui";

/**
 * Save controls at the end of the rules. While they hold edits and their place is out of
 * view, a copy floats above the page. The copy is portalled because the settings panel is a
 * container, which anchors fixed elements to itself; it serves pointers only, so the
 * keyboard and assistive technology always meet one set of controls.
 */
export const SaveBar: React.FC<SaveBarProps> = (props) => {
  const { isDirty, text, textId, feedback, renderActions } = props;
  const [isLaidOut, setIsLaidOut] = useState(false);
  const [isInView, setIsInView] = useState(true);
  const isFloating = isDirty && isLaidOut && !isInView;

  const watchPlace = (place: HTMLDivElement | null) => {
    // A dialog scrolls on its own and would cover the copy.
    if (!place || place.closest('[role="dialog"]')) return;
    const nav =
      Number.parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue(
          "--game-bottom-nav-h",
        ),
      ) || 0;
    // A hidden tab takes the place's box away, and its floating copy with it.
    const layout = new IntersectionObserver(
      // Entries queue up oldest first.
      (entries) => setIsLaidOut(!!entries.at(-1)?.isIntersecting),
      { rootMargin: "100000px 0px" },
    );
    // The bar floats only to reach a place further down, never one scrolled past.
    const view = new IntersectionObserver(
      (entries) => setIsInView((entries.at(-1)?.intersectionRatio ?? 0) >= 1),
      { rootMargin: `100000px 0px -${nav}px 0px`, threshold: 1 },
    );
    layout.observe(place);
    view.observe(place);
    return () => {
      layout.disconnect();
      view.disconnect();
    };
  };

  const bar = (floats: boolean) => (
    <div
      data-floating-save-bar={floats || undefined}
      aria-hidden={floats || undefined}
      className={cn(
        "text-foreground flex flex-wrap items-center gap-2 rounded-lg px-4 py-2",
        // Without edits there is nothing to point out, only the button.
        isDirty && "border-primary/50 bg-popover border",
        floats
          ? "fixed inset-x-3 bottom-[calc(var(--game-bottom-nav-h,0px)+0.75rem)] z-40 mx-auto max-w-xl shadow-xl"
          : "mx-3 mb-3",
      )}
    >
      {feedback && (
        <div className="w-full">
          <SaveFeedback feedback={feedback} />
        </div>
      )}
      <span id={floats ? undefined : textId} className="min-w-0 grow text-sm">
        {text}
      </span>
      <div className="ml-auto flex gap-2">{renderActions(floats)}</div>
    </div>
  );

  return (
    <>
      <section
        ref={watchPlace}
        aria-label="Save rules"
        // Tabbing to the covered controls scrolls them into view and shows them there.
        className={cn(isFloating && "opacity-0 focus-within:opacity-100")}
      >
        {bar(false)}
      </section>
      {isFloating && createPortal(bar(true), document.body)}
    </>
  );
};

/** The outcome of a save; a failure stands out from an ordinary message. */
export const SaveFeedback: React.FC<{ feedback: MutationFeedback }> = ({ feedback }) =>
  feedback.success ? (
    <FeedbackAlert feedback={feedback} foreground />
  ) : (
    <p
      role="alert"
      className="flex items-start gap-2 text-sm text-red-700 dark:text-red-300"
    >
      <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <span className="min-w-0">{feedback.message}</span>
    </p>
  );

interface SaveBarProps {
  isDirty: boolean;
  /** What is waiting to be saved, or why it cannot be. */
  text: string;
  /** Id of the text, for a control the unsaved edits lock to point to. */
  textId: string;
  /** The latest outcome, shown beside the controls that caused it. */
  feedback?: MutationFeedback | null;
  /** Discard and Save, taken out of the tab order in the floating copy. */
  renderActions: (isFloating: boolean) => React.ReactNode;
}
