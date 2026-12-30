import { getQueryKey } from "@trpc/react-query";
import { api, type RouterInputs, type RouterOutputs } from "@/app/_trpc/client";
import { getToggledEmailReminder } from "@/deltas/emailReminder";
import { useQueryCacheUpdate } from "@/hooks/useQueryCacheUpdate";
import { showMutationToast } from "@/libs/toast";
import type { BaseServerResponse } from "@/validators/base";

type Reminder = RouterOutputs["misc"]["getEmailReminder"];

/** Keep settings and mutation recovery bound to the link that initiated the request. */
export const useEmailReminder = (input: RouterInputs["misc"]["getEmailReminder"]) => {
  const query = api.misc.getEmailReminder.useQuery(input, {
    enabled: !!input.email && !!input.secret,
    // External cleanup can revoke a live link. A missing link stays invalid.
    staleTime: (query) => (query.state.data ? 0 : Infinity),
  });
  const cache = useQueryCacheUpdate<Reminder>(
    getQueryKey(api.misc.getEmailReminder, input, "query"),
  );
  const options = <Input>(
    update: (current: Reminder, variables: Input) => Reminder | undefined,
  ) => ({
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
      variables: Input,
      snapshot: ReturnType<typeof cache.prepareUpdate> | undefined,
    ) => {
      document.body.style.cursor = "default";
      if (!snapshot) return;
      // Keep stale controls hidden until any required recovery read finishes.
      await cache.updateCache(
        data?.success ? (current) => update(current, variables) : undefined,
        snapshot,
      );
    },
  });
  const toggleMutation = api.misc.toggleEmailReminder.useMutation(
    options(getToggledEmailReminder),
  );
  const deleteMutation = api.misc.deleteEmailReminder.useMutation(options(() => null));
  return { query, toggleMutation, deleteMutation };
};
