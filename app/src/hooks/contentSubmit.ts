import { useCallback, useRef } from "react";
import { calculateContentDiff } from "@/utils/diff";

/**
 * Submit content edits one at a time, skipping saves that change nothing and telling the
 * editor so, since the save button stays enabled without edits. The claim is taken
 * synchronously because React Query's pending state arrives too late to stop a double-click.
 * A rejected save resolves here: the mutation's error handling reports it, and the editor
 * keeps its draft for a deliberate retry.
 * `stored` maps both sides to the shape the server keeps, for editors whose payload carries
 * form-only fields (e.g. flattened quest rewards) that would otherwise always differ.
 */
export const useContentSubmit = (onNoChanges?: () => void) => {
  const submitInFlight = useRef(false);
  return useCallback(
    async <T extends object>(
      original: T,
      next: T,
      save: (next: T) => Promise<unknown>,
      stored: (value: T) => object = (value) => value,
    ) => {
      if (submitInFlight.current) return;
      if (calculateContentDiff(stored(original), stored(next)).length === 0) {
        onNoChanges?.();
        return;
      }
      submitInFlight.current = true;
      try {
        await save(next);
      } catch {
        // See the contract above.
      } finally {
        submitInFlight.current = false;
      }
    },
    [onNoChanges],
  );
};
