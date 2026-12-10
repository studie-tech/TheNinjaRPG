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
          "Your preference was saved, but could not be applied to this page. Check the setting and try again.",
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
          touchTarget
          checked={user?.autoWakeUp ?? true}
          disabled={isPending}
          onCheckedChange={(autoWakeUp) => mutate({ autoWakeUp })}
        />
        <label htmlFor={autoWakeId}>Wake up automatically for actions</label>
      </div>
      {isPending && (
        <p role="status" className="text-muted-foreground text-sm">
          Saving preference…
        </p>
      )}
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      <p className="text-muted-foreground text-sm">
        Actions that require you to be awake will wake you up and tell you. Turn this
        off to stay asleep until you wake up manually.
      </p>
      <div className="flex items-center gap-2">
        <Switch
          id={arenaWakeId}
          touchTarget
          checked={confirmArenaWake}
          disabled={isPending || user?.autoWakeUp === false}
          onCheckedChange={setConfirmArenaWake}
          aria-describedby={`${arenaWakeId}-description`}
        />
        <div>
          <label htmlFor={arenaWakeId}>Ask before waking in the Battle Arena</label>
          <p
            id={`${arenaWakeId}-description`}
            className="text-muted-foreground text-sm"
          >
            Applies to arena fights and dummy training in this browser when automatic
            waking is on.
          </p>
        </div>
      </div>
      <p className="text-muted-foreground text-sm">
        If you can leave the hospital for free, these actions will check you out
        automatically.
      </p>
    </div>
  );
};
