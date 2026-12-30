"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { Globe, Swords } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useForm, useFormState } from "react-hook-form";
import type { z } from "zod";
import { api } from "@/app/_trpc/client";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { NumberInput } from "@/components/ui/number-input";
import { useTriggerWorldWar, useWarEndDialog } from "@/hooks/useWarActions";
import Loader from "@/layout/Loader";
import Modal from "@/layout/Modal";
import { WorldWarEndButton } from "@/layout/WorldWarEndButton";
import { getSharedWarRuleGroups } from "@/libs/objectiveWar";
import { showMutationToast } from "@/libs/toast";
import { canTriggerWorldWar } from "@/utils/permissions";
import { useUserDataSelector } from "@/utils/UserContext";
import { defaultWorldWarRules, worldWarRulesSchema } from "@/validators/war";

/** Edit Battle Config rules for future World Wars; active World Wars keep their frozen snapshot. */
export const WorldWarRulesForm = () => {
  const [message, setMessage] = useState("");
  // The form submits every field. Stale objective damage would override the inherited value.
  const { data, isPending, fetchStatus, isError, refetch } =
    api.war.getWorldWarRules.useQuery(undefined, { refetchOnMount: "always" });
  const utils = api.useUtils();
  const form = useForm<
    z.input<typeof worldWarRulesSchema>,
    unknown,
    z.output<typeof worldWarRulesSchema>
  >({
    defaultValues: defaultWorldWarRules,
    values: data,
    resetOptions: { keepDirtyValues: true, keepDirty: true },
    resolver: zodResolver(worldWarRulesSchema),
  });
  const { isDirty } = useFormState({ control: form.control });
  const mutation = api.war.setWorldWarRules.useMutation({
    onSuccess: (result, values) => {
      setMessage(result.message);
      showMutationToast(result);
      if (result.success) {
        form.reset(values, { keepDirtyValues: false, keepDirty: false });
        void utils.war.getWorldWarRules.invalidate();
        void utils.war.getWorldWarPreview.invalidate();
      }
    },
    onError: (error) => setMessage(error.message),
  });
  return (
    <section className="space-y-3">
      <h3 className="text-lg font-semibold">World War settings</h3>
      <p className="text-muted-foreground mb-3 text-sm">
        Rules are frozen when a World War is triggered. Active World Wars retain their
        saved rules.
      </p>
      {isPending || fetchStatus !== "idle" ? (
        <Loader explanation="Loading World War settings" />
      ) : isError || !data ? (
        <div role="alert" className="space-y-2">
          <p>Could not load World War settings.</p>
          <Button onClick={() => void refetch()}>Try again</Button>
        </div>
      ) : (
        <Form {...form}>
          <form
            className="space-y-3"
            onSubmit={form.handleSubmit((values) => mutation.mutate(values))}
          >
            <fieldset disabled={mutation.isPending} className="space-y-4">
              {WORLD_WAR_RULE_GROUPS.map((group) => (
                <div key={group.label} className="space-y-2">
                  <h4 className="text-sm font-semibold">{group.label}</h4>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {group.fields.map(({ name, label }) => (
                      <FormField
                        key={name}
                        control={form.control}
                        name={name}
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-xs">{label}</FormLabel>
                            <FormControl>
                              <NumberInput
                                {...field}
                                min={
                                  worldWarRulesSchema.shape[name].minValue ?? undefined
                                }
                                max={
                                  worldWarRulesSchema.shape[name].maxValue ?? undefined
                                }
                                onValueChange={field.onChange}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    ))}
                  </div>
                </div>
              ))}
              {message && (
                <p role="status" className="text-sm">
                  {message}
                </p>
              )}
              <Button disabled={mutation.isPending || !isDirty} type="submit">
                {mutation.isPending ? "Saving..." : "Save World War settings"}
              </Button>
            </fieldset>
          </form>
        </Form>
      )}
    </section>
  );
};

/** Battle Config uses the account role. The War Room also checks Player View before mounting. */
export const WorldWarAdminControls = ({
  refreshWarProfile,
}: {
  refreshWarProfile?: () => Promise<void>;
}) => {
  const { data: user } = useUserDataSelector((u) => ({
    role: u.role,
    activeWorldWarId: u.activeWorldWarId,
  }));
  const isAllowed = !!user && canTriggerWorldWar(user.role);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const { isPending, showDialog, setShowDialog, triggerWorldWar } =
    useTriggerWorldWar();
  const {
    data: preview,
    fetchStatus,
    isError,
    refetch,
    isFetching,
  } = api.war.getWorldWarPreview.useQuery(undefined, {
    enabled: isAllowed,
    staleTime: 10_000,
  });
  const activeWorldWarId = preview?.activeWorldWarId;
  const profileWarId = user?.activeWorldWarId ?? null;
  // A cached preview can predate a peer's change while the tab was closed.
  // An in-flight read already checks the server, even if the profile lags behind.
  const observedWarId = useRef(
    fetchStatus === "idle" ? activeWorldWarId : profileWarId,
  );
  useEffect(() => {
    // Excluded settlements have no participant card to detect a peer's change.
    // Let a local trigger or cancellation finish refreshing the preview first.
    if (!isAllowed || fetchStatus !== "idle" || observedWarId.current === profileWarId)
      return;
    observedWarId.current = profileWarId;
    if (!isError && activeWorldWarId !== undefined && activeWorldWarId !== profileWarId)
      void refetch({ cancelRefetch: false });
  }, [isAllowed, fetchStatus, profileWarId, activeWorldWarId, isError, refetch]);

  if (!isAllowed) return null;

  if (isError)
    return (
      <div role="alert" className="flex items-center gap-2 text-sm">
        Unable to load the World War preview.
        <Button
          size="sm"
          variant="outline"
          disabled={isFetching}
          onClick={() => void refetch()}
        >
          Retry
        </Button>
      </div>
    );

  const eligibleCount = preview?.eligibleVillages.length ?? 0;
  const isLoadingPreview = fetchStatus !== "idle" || !preview;

  return (
    <section className="border-destructive/40 bg-destructive/5 space-y-2 rounded-lg border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <h4 className="flex items-center gap-1.5 text-sm font-semibold">
            <Globe className="text-destructive h-4 w-4" aria-hidden />
            {activeWorldWarId ? "World War Active" : "World War Trigger"}
          </h4>
          <p className="text-muted-foreground text-xs">
            {activeWorldWarId
              ? "You can end the war without declaring a winner or granting victory rewards."
              : "Admins and Owner only. Cancels all active wars and launches a free-for-all."}
          </p>
        </div>
        {activeWorldWarId ? (
          <ActiveWorldWarControls
            key={activeWorldWarId}
            warId={activeWorldWarId}
            refreshWarProfile={refreshWarProfile}
          />
        ) : (
          <Button
            ref={triggerRef}
            aria-haspopup="dialog"
            variant="destructive"
            size="sm"
            disabled={isPending || eligibleCount < 2}
            onClick={() => {
              void refetch();
              setShowDialog(true);
            }}
          >
            <Swords className="mr-1.5 h-4 w-4" aria-hidden />
            Trigger World War
          </Button>
        )}
      </div>
      <Modal
        id="trigger-world-war"
        title="Trigger World War?"
        isOpen={showDialog}
        setIsOpen={setShowDialog}
        returnFocusRef={triggerRef}
        proceed_label="Trigger World War"
        proceed_loading_label="Triggering..."
        confirmClassName="bg-destructive text-destructive-foreground hover:bg-destructive/90"
        isLoading={isPending}
        proceedDisabled={isLoadingPreview || !!activeWorldWarId || eligibleCount < 2}
        keepOpenOnAccept={true}
        guardsSecondPress
        onAccept={() => triggerWorldWar()}
      >
        {isLoadingPreview ? (
          <Loader explanation="Loading World War preview..." />
        ) : (
          <div className="space-y-3 text-sm">
            <Alert variant="destructive">
              <AlertDescription>
                {preview.activeWarCount > 0 && (
                  <p>
                    <strong>{preview.activeWarCount}</strong> active{" "}
                    {preview.activeWarCount === 1 ? "war" : "wars"} will be immediately
                    cancelled with no settlement rewards or penalties.
                  </p>
                )}
                <p>
                  This will cancel all pending alliance and war ally requests and reject
                  all pending war declaration votes.
                </p>
              </AlertDescription>
            </Alert>
            <div className="bg-muted/40 grid grid-cols-2 gap-2 rounded-md border p-2.5 text-xs">
              <div>
                <span className="text-muted-foreground">Participants:</span>{" "}
                <strong>{preview.eligibleVillages.length}</strong>
              </div>
              <div>
                <span className="text-muted-foreground">Shrines / Side:</span>{" "}
                <strong>{preview.shrinesPerSide}</strong> temporary (
                {preview.temporaryShrineCount} total)
              </div>
              <div>
                <span className="text-muted-foreground">Townhall HP:</span>{" "}
                <strong>{preview.rules.townhallHp.toLocaleString()}</strong>
              </div>
              <div>
                <span className="text-muted-foreground">Daily Drain:</span>{" "}
                <strong>{preview.rules.dailyDecay.toLocaleString()}</strong> /{" "}
                <strong>{preview.rules.dailyInactivityDecay.toLocaleString()}</strong>{" "}
                (&lt;{preview.rules.dailyKillQuota} kills)
              </div>
              <div>
                <span className="text-muted-foreground">Win Multiplier:</span>{" "}
                <strong>{preview.rules.rewardMultiplier}×</strong>
              </div>
              <div>
                <span className="text-muted-foreground">Defeat Cap:</span>{" "}
                <strong>Level {preview.rules.defeatPenaltyLevelCap}</strong> (
                {preview.rules.defeatPenaltyDays}d)
              </div>
            </div>
            <div className="space-y-1">
              <p className="text-xs font-medium">Enrolled settlements:</p>
              <div className="flex max-h-32 flex-wrap gap-1 overflow-y-auto">
                {preview.eligibleVillages.map((v) => (
                  <Badge key={v.id} variant="secondary" className="text-xs">
                    {v.name}
                  </Badge>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </section>
  );
};

/** Only mounted for an authorized viewer when the preview identifies an active war. */
const ActiveWorldWarControls = ({
  warId,
  refreshWarProfile,
}: {
  warId: string;
  refreshWarProfile?: () => Promise<void>;
}) => {
  const adminEnd = useWarEndDialog(warId, true, refreshWarProfile);
  return <WorldWarEndButton adminEnd={adminEnd} />;
};

const WORLD_WAR_RULE_GROUPS = [
  {
    label: "General & Daily Reset Rules",
    fields: [
      { name: "townhallHp", label: "Town hall HP" },
      { name: "shrineHp", label: "Shrine HP" },
      { name: "dailyDecay", label: "Daily base HP drain" },
      { name: "dailyKillQuota", label: "Daily PvP kill quota" },
      { name: "dailyInactivityDecay", label: "Daily low-kill HP drain" },
      { name: "guardianDamage", label: "Guardian victory damage" },
      { name: "objectiveDamage", label: "Objective destruction damage" },
    ],
  },
  {
    label: "Rewards & Penalties",
    fields: [
      { name: "rewardMultiplier", label: "Victory reward multiplier" },
      { name: "defeatPenaltyLevelCap", label: "Defeat structure level cap" },
      { name: "defeatPenaltyDays", label: "Defeat structure penalty (days)" },
      { name: "defeatCooldownDays", label: "Defeat exhaustion cooldown (days)" },
      { name: "winnerCooldownDays", label: "Winner exhaustion cooldown (days)" },
    ],
  },
  ...getSharedWarRuleGroups("WORLD_WAR"),
] as const;
