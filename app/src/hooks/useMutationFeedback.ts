"use client";

import { useState } from "react";
import type { MutationFeedback } from "@/layout/FeedbackAlert";
import { showMutationToast } from "@/libs/toast";

/** Retain a confirmed outcome beside its controls while delivering consumed notices once. */
export const useMutationFeedback = () => {
  const [feedback, setFeedback] = useState<MutationFeedback | null>(null);
  const report = (
    result: MutationFeedback & { actionNotice?: string; announcements?: string[] },
    successMessage?: string,
  ) => {
    setFeedback({
      success: result.success,
      message: result.success ? (successMessage ?? result.message) : result.message,
    });
    showMutationToast(result, { hideSuccess: true, hideError: true });
  };
  return { feedback, report, clear: () => setFeedback(null) };
};
