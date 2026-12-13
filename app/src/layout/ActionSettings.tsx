import { useId, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Switch } from "@/components/ui/switch";
import { useArenaWakeConfirmationSetting } from "@/hooks/sleep";
import { showMutationToast } from "@/libs/toast";
import { useRequiredUserDataSelector } from "@/utils/UserContext";

/** Persist how awake-only actions handle a sleeping character. */
export const ActionSettings = () => {
  const autoWakeId = useId();
  const arenaWakeId = useId();
  const [confirmArenaWake, setConfirmArenaWake] = useArenaWakeConfirmationSetting();
  const { data: user, actionPreferences } = useRequiredUserDataSelector((u) => ({
    autoWakeUp: u.autoWakeUp,
  }));
  const [error, setError] = useState<string>();
  const { mutate, isPending } = api.profile.updatePreferences.useMutation({
    onMutate: (input) => {
      setError(undefined);
      return actionPreferences.prepareUpdate(input);
    },
    onSuccess: async (result, _input, snapshot) => {
      if (!result.success) {
        setError(result.message);
        return;
      }
      if (await actionPreferences.updateCache(result, snapshot))
        showMutationToast(result, { hideSuccess: true });
      else
        setError(
          "Saved, but this page is out of sync. Check the setting and try again.",
        );
    },
    onError: (error) => setError(error.message),
    onSettled: (_result, _error, _input, snapshot) => snapshot?.release(),
  });
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <Switch
          id={autoWakeId}
          checked={user?.autoWakeUp ?? true}
          disabled={isPending}
          onCheckedChange={(autoWakeUp) => mutate({ autoWakeUp })}
        />
        <label htmlFor={autoWakeId}>Wake automatically</label>
      </div>
      {isPending && (
        <p role="status" className="text-muted-foreground text-sm">
          Saving…
        </p>
      )}
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      <p className="text-muted-foreground text-sm">
        Wake for actions that need it. Turn off to stay asleep.
      </p>
      <div className="flex items-center gap-2">
        <Switch
          id={arenaWakeId}
          checked={confirmArenaWake}
          disabled={isPending || user?.autoWakeUp === false}
          onCheckedChange={setConfirmArenaWake}
          aria-describedby={`${arenaWakeId}-description`}
        />
        <div>
          <label htmlFor={arenaWakeId}>Confirm waking in the Arena</label>
          <p
            id={`${arenaWakeId}-description`}
            className="text-muted-foreground text-sm"
          >
            Fights and dummy training. This browser only.
          </p>
        </div>
      </div>
      <p className="text-muted-foreground text-sm">
        Leave hospital automatically when checkout is free.
      </p>
    </div>
  );
};
