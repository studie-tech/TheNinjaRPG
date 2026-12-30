import { getQueryKey } from "@trpc/react-query";
import { z } from "zod";
import { api, type RouterInputs, type RouterOutputs } from "@/app/_trpc/client";
import { getToggledEmailReminder } from "@/deltas/emailReminder";
import { useQueryCacheUpdate } from "@/hooks/useQueryCacheUpdate";
import { showMutationToast } from "@/libs/toast";
import type { BaseServerResponse } from "@/validators/base";

type Reminder = RouterOutputs["misc"]["getEmailReminder"];

// A paused recheck leaves a potentially revoked address visible. Let offline
// reads fail into the error UI and recheck automatically when online again.
export const emailReminderQueryOptions = {
  networkMode: "always",
  refetchOnReconnect: true,
} as const;

/** Keep settings and mutation recovery bound to the link that initiated the request. */
export const useEmailReminder = (input: RouterInputs["misc"]["getEmailReminder"]) => {
  const isValidLink = !!input.secret && z.regexes.email.test(input.email);
  const query = api.misc.getEmailReminder.useQuery(input, {
    ...emailReminderQueryOptions,
    enabled: isValidLink,
    // External cleanup can revoke a live link. A missing link stays invalid.
    staleTime: (query) => (query.state.data ? 0 : Infinity),
  });
  const cache = useQueryCacheUpdate<Reminder>(
    getQueryKey(api.misc.getEmailReminder, input, "query"),
  );
  const options = <Input>(
    update: (current: Reminder, variables: Input) => Reminder | undefined,
  ) => ({
    onMutate: cache.prepareUpdate,
    onSuccess: (data: BaseServerResponse) => {
      showMutationToast(data, { hideSuccess: true });
    },
    onSettled: async (
      data: BaseServerResponse | undefined,
      _error: unknown,
      variables: Input,
      snapshot: ReturnType<typeof cache.prepareUpdate> | undefined,
    ) => {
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
  return { query, toggleMutation, deleteMutation, isValidLink };
};
