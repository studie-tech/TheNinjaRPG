import { getQueryKey } from "@trpc/react-query";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { getSavedAiProfile } from "@/deltas/ai";
import type { AiProfile } from "@/drizzle/schema";
import { useQueryCacheUpdate } from "@/hooks/useQueryCacheUpdate";
import { updateAiProfileSchema } from "@/validators/ai";

/** Saves and resets write only the rule fields on the profile selected at submission. */
export const useUpdateAiProfile = (
  id: string,
  report: (
    result: RouterOutputs["ai"]["updateAiProfile"],
    saved?: Pick<AiProfile, "rules" | "includeDefaultRules">,
  ) => void,
) => {
  const cache = useQueryCacheUpdate<AiProfile>(
    getQueryKey(api.ai.getAiProfile, { id }, "query"),
  );
  return api.ai.updateAiProfile.useMutation({
    onMutate: cache.prepareUpdate,
    onSuccess: async (result, input, snapshot) => {
      const saved = result.success ? updateAiProfileSchema.parse(input) : undefined;
      if (id === input.id) report(result, saved);
      if (saved)
        await cache.updateCache(
          (current) => getSavedAiProfile(current, saved),
          snapshot,
        );
    },
  });
};
