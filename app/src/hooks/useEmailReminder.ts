import { getQueryKey } from "@trpc/react-query";
import { api, type RouterInputs, type RouterOutputs } from "@/app/_trpc/client";
import { useQueryCacheUpdate } from "@/hooks/useQueryCacheUpdate";
import { showMutationToast } from "@/libs/toast";
import type { BaseServerResponse } from "@/validators/base";

/** Keep settings and mutation recovery bound to the link that initiated the request. */
export const useEmailReminder = (input: RouterInputs["misc"]["getEmailReminder"]) => {
  const query = api.misc.getEmailReminder.useQuery(input, {
    enabled: !!input.email && !!input.secret,
    // External cleanup can revoke a live link. A missing link stays invalid.
    staleTime: (query) => (query.state.data ? 0 : Infinity),
  });
  const cache = useQueryCacheUpdate<RouterOutputs["misc"]["getEmailReminder"]>(
    getQueryKey(api.misc.getEmailReminder, input, "query"),
  );
  const options = (action: "delete" | "toggle") => ({
    onMutate: () => {
      document.body.style.cursor = "wait";
      return cache.prepareUpdate();
    },
    onSuccess: (data: BaseServerResponse) => {
      showMutationToast(data, { hideSuccess: true });
    },
    onSettled: async (
      data: BaseServerResponse | undefined,
      _error: unknown,
      _input: unknown,
      snapshot: ReturnType<typeof cache.prepareUpdate> | undefined,
    ) => {
      document.body.style.cursor = "default";
      if (!snapshot) return;
      // Only a confirmed deletion proves the link is gone. Keep controls hidden during recovery.
      const deleted = action === "delete" && data?.success;
      await cache.updateCache(deleted ? () => null : undefined, snapshot);
    },
  });
  const toggleMutation = api.misc.toggleEmailReminder.useMutation(options("toggle"));
  const deleteMutation = api.misc.deleteEmailReminder.useMutation(options("delete"));
  return { query, toggleMutation, deleteMutation };
};
