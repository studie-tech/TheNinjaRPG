"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import type React from "react";
import { useEffect, useId, useState } from "react";
import { useForm } from "react-hook-form";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  AI_PROFILE_MAX_RULES,
  BasicElementName,
  GeneralTypes,
} from "@/drizzle/constants";
import { useAutoCombatSetting } from "@/hooks/combat";
import { useJutsuLoadoutCacheUpdate } from "@/hooks/useJutsuLoadoutCacheUpdate";
import { useMutationFeedback } from "@/hooks/useMutationFeedback";
import { useSingleFlight } from "@/hooks/useSingleFlight";
import AiProfileEdit from "@/layout/AiProfileEdit";
import Confirm from "@/layout/Confirm";
import { FeedbackAlert } from "@/layout/FeedbackAlert";
import JutsuLoadoutSelector from "@/layout/JutsuLoadoutSelector";
import Loader from "@/layout/Loader";
import { getPreferredDamageElement } from "@/libs/combat/elementalDamage";
import { showMutationToast } from "@/libs/toast";
import { useRequiredUserDataSelector } from "@/utils/UserContext";
import {
  ActionMoveTowardsOpponent,
  AiRule,
  ConditionDistanceHigherThan,
} from "@/validators/ai";
import {
  type UpdateUserPreferencesSchema,
  updateUserPreferencesSchema,
} from "@/validators/user";

/**
 * Battle Settings Edit
 */
export const BattleSettingsEdit: React.FC<{ userId: string }> = ({ userId }) => {
  const actionFeedback = useMutationFeedback();
  // Queries & mutations
  const { data: profile, isPending: isPendingProfile } =
    api.profile.getPublicUser.useQuery(
      { userId },
      // Tagging invalidates inventory queries, so reload these choices on return.
      { enabled: !!userId, refetchOnMount: "always" },
    );
  const { data: userData, updateUser } = useRequiredUserDataSelector((u) => ({
    preferredDamageElement: u.preferredDamageElement,
    preferredGeneral1: u.preferredGeneral1,
    preferredGeneral2: u.preferredGeneral2,
    primaryElement: u.primaryElement,
    showBattleDescription: u.showBattleDescription,
    hideWarCommanderBattles: u.hideWarCommanderBattles,
    showPvpRecord: u.showPvpRecord,
    // The active jutsu loadout and its rules, kept current by loadout and rule switches.
    aiProfileId: u.aiProfileId,
    jutsuLoadout: u.jutsuLoadout,
  }));
  const { data: loadouts } = api.jutsu.getLoadouts.useQuery();
  const [hasUnsavedRules, setHasUnsavedRules] = useState(false);
  const [isSwitchingLoadout, setIsSwitchingLoadout] = useState(false);
  const [isTogglingRules, setIsTogglingRules] = useState(false);
  const [tab, setTab] = useState("preferred");
  const unsavedRulesId = useId();
  const { prepareLoadoutUpdate, updateToggledAiLoadout } = useJutsuLoadoutCacheUpdate();
  const utils = api.useUtils();
  const [battleDescriptionDraft, setBattleDescriptionDraft] = useState(
    userData?.showBattleDescription ?? false,
  );
  const battleDescriptionFlight = useSingleFlight();
  const preferencesFlight = useSingleFlight();

  // Default auto-combat preferences (persisted on the user)
  const [autoCombat, setAutoCombat] = useAutoCombatSetting();
  const [pvpAutoCombat, setPvpAutoCombat] =
    useAutoCombatSetting("defaultPvpAutoCombat");

  // Form setup
  const form = useForm<UpdateUserPreferencesSchema>({
    resolver: zodResolver(updateUserPreferencesSchema),
    defaultValues: {
      preferredGeneral1: null,
      preferredGeneral2: null,
      preferredDamageElement: null,
    },
  });

  // Update battle description setting
  const {
    mutateAsync: updateBattleDescription,
    isPending: isUpdatingBattleDescription,
  } = api.profile.updateBattleDescription.useMutation({
    onSuccess: async (result, input) => {
      if (result.success) await updateUser(input);
    },
  });

  useEffect(() => {
    if (!battleDescriptionFlight.current() && userData) {
      setBattleDescriptionDraft(userData.showBattleDescription);
    }
  }, [userData]);

  const handleBattleDescriptionChange = async (checked: boolean) => {
    const previousValue = battleDescriptionDraft;
    await battleDescriptionFlight.run(true, async () => {
      setBattleDescriptionDraft(checked);

      try {
        const result = await updateBattleDescription({
          showBattleDescription: checked,
        });
        if (!result.success) {
          showMutationToast(result);
          setBattleDescriptionDraft(previousValue);
        }
      } catch {
        // Mutation errors are surfaced by the shared tRPC error handler.
        setBattleDescriptionDraft(previousValue);
      }
    });
  };

  const { mutate: updateAiProfile, isPending } = api.ai.updateAiProfile.useMutation({
    onSuccess: async (data, input) => {
      actionFeedback.report(data);
      if (data.success) {
        await Promise.all([
          utils.ai.getAiProfile.invalidate({ id: input.id }),
          utils.profile.getAi.invalidate(),
        ]);
      }
    },
  });

  // Update highest preferences
  const {
    mutateAsync: updatePreferences,
    isPending: isUpdatingPreferences,
    variables: pendingPreferences,
  } = api.profile.updatePreferences.useMutation();

  // Update form when the stored preferences change, keeping unsaved edits otherwise
  const storedGeneral1 = userData?.preferredGeneral1;
  const storedGeneral2 = userData?.preferredGeneral2;
  const storedDamageElement = userData?.preferredDamageElement;
  const hasUserData = !!userData;
  useEffect(() => {
    if (hasUserData) {
      form.reset({
        preferredGeneral1: storedGeneral1,
        preferredGeneral2: storedGeneral2,
        preferredDamageElement: storedDamageElement,
      });
    }
  }, [hasUserData, storedGeneral1, storedGeneral2, storedDamageElement, form]);

  // Form submission
  const onSubmit = async (values: UpdateUserPreferencesSchema) => {
    await preferencesFlight.run(true, async () => {
      try {
        const result = await updatePreferences(values);
        actionFeedback.report(result);
        if (result.success) {
          await updateUser(values);
        }
      } catch {
        // Mutation errors are surfaced by the shared tRPC error handler. Keep the draft.
      }
    });
  };

  // Loaders
  if (!profile || isPendingProfile) return <Loader explanation="Loading profile" />;

  // Render
  return (
    <div className="pb-3">
      {actionFeedback.feedback && <FeedbackAlert feedback={actionFeedback.feedback} />}
      <div className="m-2 mb-4 flex items-center space-x-2">
        <Tabs
          value={tab}
          onValueChange={(next) => {
            // Leaving the AI Profile tab would drop its unsaved rules.
            if (tab === "aiprofile" && hasUnsavedRules) {
              actionFeedback.report({
                success: false,
                message: "Save or discard your rule changes first",
              });
              return;
            }
            actionFeedback.clear();
            setTab(next);
          }}
          className="flex w-full flex-col items-center justify-center"
        >
          <TabsList className="text-center">
            <TabsTrigger value="preferred">Preferences</TabsTrigger>
            <TabsTrigger value="combat">Settings</TabsTrigger>
            <TabsTrigger value="aiprofile">AI Profile</TabsTrigger>
          </TabsList>
          <TabsContent value="preferred">
            <Form {...form}>
              <form
                onSubmit={form.handleSubmit(onSubmit)}
                className="grid w-full grid-cols-1 items-end gap-3 p-4 sm:grid-cols-2"
                aria-busy={isUpdatingPreferences}
              >
                {(["preferredGeneral1", "preferredGeneral2"] as const).map(
                  (name, i) => (
                    <FormField
                      key={name}
                      control={form.control}
                      name={name}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>General {i + 1}</FormLabel>
                          <Select
                            disabled={isUpdatingPreferences}
                            onValueChange={(value) =>
                              field.onChange(value === "__highest__" ? null : value)
                            }
                            value={field.value ?? "__highest__"}
                          >
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue placeholder="Highest" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value="__highest__">Highest</SelectItem>
                              {GeneralTypes.filter(
                                (general) => general !== "Highest",
                              ).map((general) => (
                                <SelectItem key={general} value={general}>
                                  {general}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  ),
                )}
                <FormField
                  control={form.control}
                  name="preferredDamageElement"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Primary damage element</FormLabel>
                      <Select
                        disabled={isUpdatingPreferences}
                        onValueChange={(value) =>
                          field.onChange(value === "__innate__" ? null : value)
                        }
                        value={field.value ?? "__innate__"}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="__innate__">
                            Default (
                            {getPreferredDamageElement({
                              primaryElement: userData?.primaryElement,
                            })}
                            )
                          </SelectItem>
                          {BasicElementName.map((element) => (
                            <SelectItem key={element} value={element}>
                              {element}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <Button type="submit" disabled={isUpdatingPreferences}>
                  {isUpdatingPreferences ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span role="status" aria-live="polite">
                        Saving
                      </span>
                    </>
                  ) : (
                    "Save"
                  )}
                </Button>
              </form>
              <FormDescription>
                Generals set &quot;Highest&quot; attack scaling. Choose Highest to use
                your strongest stats.
              </FormDescription>
              <FormDescription className="mt-2">
                Damage element affects Elemental Damage in future battles, including
                ranked. It doesn’t change your innate or trained elements, or jutsu
                requirements.
              </FormDescription>
            </Form>
          </TabsContent>
          <TabsContent value="combat">
            <div
              className="flex min-h-8 items-center gap-2"
              aria-busy={isUpdatingBattleDescription}
            >
              <Switch
                id="battle-description"
                checked={battleDescriptionDraft}
                disabled={isUpdatingBattleDescription}
                aria-describedby={
                  isUpdatingBattleDescription ? "battle-description-pending" : undefined
                }
                onCheckedChange={handleBattleDescriptionChange}
              />
              <Label htmlFor="battle-description">Show battle descriptions</Label>
              {isUpdatingBattleDescription && (
                <span
                  id="battle-description-pending"
                  role="status"
                  aria-live="polite"
                  className="inline-flex items-center gap-1 text-muted-foreground text-sm"
                >
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Saving
                </span>
              )}
            </div>
            <br />
            <div
              className="flex min-h-8 items-center gap-2"
              aria-busy={isUpdatingPreferences}
            >
              <Switch
                id="show-pvp-record"
                checked={userData?.showPvpRecord ?? false}
                disabled={isUpdatingPreferences}
                onCheckedChange={(checked) => {
                  void onSubmit({ showPvpRecord: checked });
                }}
              />
              <Label htmlFor="show-pvp-record">Show PvP record on profile</Label>
              {isUpdatingPreferences &&
                pendingPreferences?.showPvpRecord !== undefined && <SavingPreference />}
            </div>
            <br />
            <div
              className="flex min-h-8 items-center gap-2"
              aria-busy={isUpdatingPreferences}
            >
              <Switch
                id="private-war-commander"
                checked={userData?.hideWarCommanderBattles ?? false}
                disabled={isUpdatingPreferences}
                aria-describedby="private-war-commander-hint"
                onCheckedChange={(checked) => {
                  void onSubmit({ hideWarCommanderBattles: checked });
                }}
              />
              <Label htmlFor="private-war-commander">
                Keep War Commander fights private
              </Label>
              {isUpdatingPreferences &&
                pendingPreferences?.hideWarCommanderBattles !== undefined && (
                  <SavingPreference />
                )}
            </div>
            <p
              id="private-war-commander-hint"
              className="text-muted-foreground mt-1 text-sm"
            >
              Only you and moderators can watch these fights or see their history, logs
              and replays. Applies to fights you start while this is on.
            </p>
            <br />
            <div className="flex min-h-8 items-center gap-2">
              <Switch
                id="default-auto-combat"
                checked={autoCombat}
                onCheckedChange={setAutoCombat}
              />
              <Label htmlFor="default-auto-combat">
                Auto combat for non-PvP battles
              </Label>
            </div>
            <br />
            <div className="flex min-h-8 items-center gap-2">
              <Switch
                id="default-pvp-auto-combat"
                checked={pvpAutoCombat}
                onCheckedChange={setPvpAutoCombat}
              />
              <Label htmlFor="default-pvp-auto-combat">
                Auto combat for PvP and shrine wars
              </Label>
            </div>
            <p className="text-muted-foreground mt-2 text-sm">
              Uses your active loadout’s rules when attacking or defending.
            </p>
          </TabsContent>
          <TabsContent value="aiprofile">
            <div className="mb-3 flex flex-col gap-2 px-3">
              <div className="max-w-xs">
                <JutsuLoadoutSelector
                  variant="dropdown"
                  label="Jutsu loadout"
                  // A Default or Custom switch applies to the loadout active when it lands.
                  disabled={hasUnsavedRules || isTogglingRules || isPending}
                  describedBy={hasUnsavedRules ? unsavedRulesId : undefined}
                  onSelecting={setIsSwitchingLoadout}
                  // Equipping changes the jutsu these rules can use.
                  onSelected={() => utils.profile.getPublicUser.invalidate({ userId })}
                />
              </div>
              {hasUnsavedRules && (
                <p id={unsavedRulesId} className="text-muted-foreground text-sm">
                  Save or discard your rule changes to switch loadout.
                </p>
              )}
              <p className="text-muted-foreground text-sm">
                {userData?.aiProfileId
                  ? "Rules for your active loadout, using equipped jutsu and items."
                  : "Default rules are active. Choose Custom to edit this loadout’s rules."}{" "}
                Kage seats, patrols and auto combat use this loadout. Switching also
                equips its jutsu.
              </p>
            </div>
            <AiProfileEdit
              userData={{
                ...profile,
                aiProfileId: userData?.aiProfileId ?? null,
                jutsus: profile.jutsus.filter((entry) => entry.equipped),
                items: profile.items.filter(
                  (entry) => entry.equipped !== "NONE" && entry.quantity > 0,
                ),
              }}
              comboActionNames={Object.fromEntries([
                // Full ownership supplies display names, while the choices above stay tagged-only.
                ...profile.jutsus.map((entry) => [entry.jutsuId, entry.jutsu.name]),
                ...profile.items.map((entry) => [entry.itemId, entry.item.name]),
              ])}
              maxCustomRules={AI_PROFILE_MAX_RULES}
              onDirtyChange={setHasUnsavedRules}
              onTogglingChange={setIsTogglingRules}
              locked={isSwitchingLoadout || isPending}
              toggleCache={{
                prepare: prepareLoadoutUpdate,
                update: (toggled, snapshot) =>
                  updateToggledAiLoadout(
                    toggled,
                    snapshot as ReturnType<typeof prepareLoadoutUpdate>,
                  ),
              }}
              copySources={(loadouts ?? []).flatMap((loadout, index) =>
                loadout.customAi &&
                loadout.aiProfile &&
                loadout.id !== userData?.jutsuLoadout &&
                loadout.aiProfile.id !== userData?.aiProfileId
                  ? [
                      {
                        id: loadout.aiProfile.id,
                        name: loadout.name || `Jutsu loadout ${index + 1}`,
                      },
                    ]
                  : [],
              )}
              hideTitle
            />
            {userData?.aiProfileId && (
              <div className="px-3">
                <Confirm
                  title="Reset rules"
                  tone="destructive"
                  button={
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={
                        isPending ||
                        hasUnsavedRules ||
                        isSwitchingLoadout ||
                        isTogglingRules
                      }
                    >
                      {isPending ? <Loader size={5} /> : "Reset rules"}
                    </Button>
                  }
                  onAccept={() => {
                    if (!userData?.aiProfileId) return;
                    updateAiProfile({
                      id: userData.aiProfileId,
                      rules: [
                        AiRule.parse({
                          conditions: [ConditionDistanceHigherThan.parse({ value: 2 })],
                          action: ActionMoveTowardsOpponent.parse({}),
                        }),
                      ],
                      includeDefaultRules: true,
                    });
                  }}
                >
                  Reset this loadout to one "move towards opponent" rule and fallback
                  rules? Other loadouts stay unchanged. This cannot be undone.
                </Confirm>
              </div>
            )}
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
};

const SavingPreference = () => (
  <span
    role="status"
    aria-live="polite"
    className="text-muted-foreground inline-flex items-center gap-1 text-sm"
  >
    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
    Saving
  </span>
);
