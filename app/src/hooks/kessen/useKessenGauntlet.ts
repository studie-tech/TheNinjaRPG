import { getQueryKey } from "@trpc/react-query";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { getSavedKessenGauntlet } from "@/deltas/kessenGauntlet";
import { useQueryCacheUpdate } from "@/hooks/useQueryCacheUpdate";

/** Keep the staff configuration and player Circuit listing aligned after a confirmed save. */
export const useKessenGauntlet = () => {
  const utils = api.useUtils();
  const { prepareUpdate, updateCache } = useQueryCacheUpdate<
    RouterOutputs["kessenGauntlet"]["get"]
  >(getQueryKey(api.kessenGauntlet.get, undefined, "query"));
  return api.kessenGauntlet.save.useMutation({
    onMutate: prepareUpdate,
    onSuccess: async (result, input, snapshot) => {
      if (!result.success || !("configuration" in result)) return;
      if (snapshot) {
        await updateCache(
          (current) =>
            getSavedKessenGauntlet(current, input.revision, {
              configuration: result.configuration,
              revision: result.revision,
            }),
          snapshot,
        );
      }
      await utils.kessen.getHub.invalidate();
    },
  });
};
