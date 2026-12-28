"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { Globe, Swords } from "lucide-react";
import { useState } from "react";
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
import { useAdminEndWar, useTriggerWorldWar } from "@/hooks/useWarActions";
import Loader from "@/layout/Loader";
import Modal from "@/layout/Modal";
import { WorldWarEndButton } from "@/layout/WorldWarEndButton";
import { showMutationToast } from "@/libs/toast";
import { canTriggerWorldWar } from "@/utils/permissions";
import { useUserDataSelector } from "@/utils/UserContext";
import { defaultWorldWarRules, worldWarRulesSchema } from "@/validators/war";

/** Edit Battle Config rules for future World Wars; active World Wars keep their frozen snapshot. */
export const WorldWarRulesForm = () => {
  const [message, setMessage] = useState("");
  const { data, isPending, isFetching, refetch } = api.war.getWorldWarRules.useQuery();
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
      <h3 className="font-semibold text-lg">World War settings</h3>
      <p className="mb-3 text-muted-foreground text-sm">
        Rules are frozen when a World War is triggered. Active World Wars retain their
        saved rules.
      </p>
      {isPending ? (
        <Loader explanation="Loading World War settings" />
      ) : !data ? (
        <div role="alert" className="space-y-2">
          <p>Could not load World War settings.</p>
          <Button onClick={() => void refetch()} disabled={isFetching}>
            Try again
          </Button>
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
                  <h4 className="font-semibold text-sm">{group.label}</h4>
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

/** Admins and the owner can manage a World War from any settlement. */
export const WorldWarAdminControls = () => {
  const { data: user } = useUserDataSelector((u) => ({ role: u.role }));
  const isAllowed = !!user && canTriggerWorldWar(user.role);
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

  const activeWorldWarId = preview?.activeWorldWarId;
  const eligibleCount = preview?.eligibleVillages.length ?? 0;
  const isLoadingPreview = fetchStatus !== "idle" || !preview;

  return (
    <section className="space-y-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <h4 className="flex items-center gap-1.5 font-semibold text-sm">
            <Globe className="h-4 w-4 text-destructive" aria-hidden />
            {activeWorldWarId ? "World War Active" : "World War Trigger"}
          </h4>
          <p className="text-muted-foreground text-xs">
            {activeWorldWarId
              ? "You can end the war without declaring a winner or granting victory rewards."
              : "Admins and Owner only. Cancels all active wars and launches a free-for-all."}
          </p>
        </div>
        {activeWorldWarId ? (
          <ActiveWorldWarControls key={activeWorldWarId} warId={activeWorldWarId} />
        ) : (
          <Button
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
        proceed_label="Trigger World War"
        proceed_loading_label="Triggering..."
        confirmClassName="bg-destructive text-destructive-foreground hover:bg-destructive/90"
        isLoading={isPending}
        proceedDisabled={isLoadingPreview || !!activeWorldWarId || eligibleCount < 2}
        keepOpenOnAccept={true}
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
            <div className="grid grid-cols-2 gap-2 rounded-md border bg-muted/40 p-2.5 text-xs">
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
              <p className="font-medium text-xs">Enrolled settlements:</p>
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

const ActiveWorldWarControls = ({ warId }: { warId: string }) => {
  const adminEnd = useAdminEndWar(warId);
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
  {
    label: "War Camp",
    fields: [
      { name: "campDamage", label: "Camp victory damage (to all rivals)" },
      { name: "campIntervalHours", label: "Event rotation interval (hours)" },
      { name: "campDurationHours", label: "Camp duration (hours)" },
    ],
  },
  {
    label: "Cypher Hunt",
    fields: [
      { name: "cypherHuntDurationHours", label: "Hunt duration (hours)" },
      { name: "cypherHuntTarget", label: "Encryption target (points)" },
      { name: "cypherHuntPointsRegular", label: "Regular encryption points" },
      { name: "cypherHuntPointsAnbu", label: "ANBU / Assassin encryption points" },
      { name: "cypherHuntPointsLeader", label: "Elder / Co-leader / Kage points" },
      { name: "cypherHuntHealPercRegular", label: "Regular enemy boss heal (%)" },
      { name: "cypherHuntHealPercAnbu", label: "ANBU / Assassin boss heal (%)" },
      { name: "cypherHuntHealPercLeader", label: "Elder / Co-leader / Kage heal (%)" },
      { name: "cypherHuntDamage", label: "Boss kill town hall damage (to all rivals)" },
      { name: "cypherHuntHealing", label: "Boss kill town hall healing" },
      { name: "cypherHuntLobbySeconds", label: "Boss lobby timer (seconds)" },
      { name: "cypherHuntMaxPlayers", label: "Max players per boss group" },
      { name: "cypherHuntMaxConcurrentTeams", label: "Max concurrent boss groups" },
    ],
  },
  {
    label: "Role Damage & Recovery",
    fields: [
      { name: "regularDamage", label: "Regular damage" },
      { name: "regularRecovery", label: "Regular recovery" },
      { name: "anbuDamage", label: "ANBU damage" },
      { name: "anbuRecovery", label: "ANBU recovery" },
      { name: "assassinDamage", label: "Assassin damage" },
      { name: "assassinRecovery", label: "Assassin recovery" },
      { name: "elderDamage", label: "Elder damage" },
      { name: "elderRecovery", label: "Elder recovery" },
      { name: "coleaderDamage", label: "Co-leader damage" },
      { name: "coleaderRecovery", label: "Co-leader recovery" },
      { name: "leaderDamage", label: "Leader damage" },
      { name: "leaderRecovery", label: "Leader recovery" },
    ],
  },
] as const;
