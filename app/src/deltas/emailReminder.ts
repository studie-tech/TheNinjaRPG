import type { RouterInputs, RouterOutputs } from "@/app/_trpc/client";

/** Apply a confirmed toggle to an existing reminder without recreating a revoked link. */
export const getToggledEmailReminder = (
  current: RouterOutputs["misc"]["getEmailReminder"],
  input: RouterInputs["misc"]["toggleEmailReminder"],
) => (current ? { ...current, disabled: input.disabled } : undefined);
