"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, Loader2, type LucideIcon, Sunrise, Swords } from "lucide-react";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import { ActionSettings } from "@/layout/ActionSettings";
import AiProfileEdit from "@/layout/AiProfileEdit";
import Confirm from "@/layout/Confirm";
import { ElementalMastery } from "@/layout/ElementalMastery";
import { FeedbackAlert } from "@/layout/FeedbackAlert";
import { SettingsToggle } from "@/layout/GameSettings";
import JutsuLoadoutSelector from "@/layout/JutsuLoadoutSelector";
import Loader from "@/layout/Loader";
import { QueryError } from "@/layout/QueryError";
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
  const {
    data: profile,
    isPending: isPendingProfile,
    isFetching: isFetchingProfile,
    refetch: refetchProfile,
  } = api.profile.getPublicUser.useQuery(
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
  const [tab, setTab] = useState("combat");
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
    const isSwitch =
      values.showPvpRecord !== undefined ||
      values.hideWarCommanderBattles !== undefined;
    await preferencesFlight.run(true, async () => {
      try {
        const result = await updatePreferences(values);
        if (!result.success) {
          actionFeedback.report(result);
          return;
        }
        if (isSwitch) {
          showMutationToast(result, { hideSuccess: true });
          actionFeedback.clear();
        } else {
          actionFeedback.report(result);
        }
        await updateUser(values);
      } catch {
        // Mutation errors are surfaced by the shared tRPC error handler. Keep the draft.
      }
    });
  };

  // Render
  return (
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
      className="w-full"
    >
      <TabsList>
        <TabsTrigger className="min-h-10 flex-1 px-2" value="combat">
          Settings
        </TabsTrigger>
        <TabsTrigger className="min-h-10 flex-1 px-2" value="preferred">
          Stats &amp; elements
        </TabsTrigger>
        <TabsTrigger className="min-h-10 flex-1 px-2" value="aiprofile">
          AI Profile
        </TabsTrigger>
      </TabsList>
      {actionFeedback.feedback && (
        <div className="mt-4">
          <FeedbackAlert feedback={actionFeedback.feedback} />
        </div>
      )}
      {/* Keep wake and mastery saves and their feedback alive across tab switches. */}
      <TabsContent
        value="combat"
        forceMount
        hidden={tab !== "combat"}
        className="mt-5 space-y-5"
      >
        <BattleSettingsGroup title="Display and privacy" icon={Eye}>
          <SettingsToggle
            touchTarget
            label="Show battle descriptions"
            description="Include a summary of each action in the battle log."
            checked={battleDescriptionDraft}
            disabled={isUpdatingBattleDescription}
            saving={isUpdatingBattleDescription}
            onCheckedChange={handleBattleDescriptionChange}
          />
          <SettingsToggle
            touchTarget
            label="Show PvP record on profile"
            description="Let other players see your PvP wins and losses."
            checked={userData?.showPvpRecord ?? false}
            disabled={isUpdatingPreferences}
            saving={
              isUpdatingPreferences && pendingPreferences?.showPvpRecord !== undefined
            }
            onCheckedChange={(checked) => void onSubmit({ showPvpRecord: checked })}
          />
          <SettingsToggle
            touchTarget
            label="Keep War Commander fights private"
            description="For new fights, only you and moderators can watch live or view history, logs and replays."
            checked={userData?.hideWarCommanderBattles ?? false}
            disabled={isUpdatingPreferences}
            saving={
              isUpdatingPreferences &&
              pendingPreferences?.hideWarCommanderBattles !== undefined
            }
            onCheckedChange={(checked) =>
              void onSubmit({ hideWarCommanderBattles: checked })
            }
          />
        </BattleSettingsGroup>
        <BattleSettingsGroup title="Auto combat" icon={Swords}>
          <SettingsToggle
            touchTarget
            label="Non-PvP battles"
            description="Let your AI fight computer opponents by default."
            checked={autoCombat}
            onCheckedChange={setAutoCombat}
          />
          <SettingsToggle
            touchTarget
            label="PvP and shrine wars"
            description="Use your loadout’s AI rules for attacks and defense."
            checked={pvpAutoCombat}
            onCheckedChange={setPvpAutoCombat}
          />
        </BattleSettingsGroup>
        <BattleSettingsGroup title="Waking up" icon={Sunrise}>
          <ActionSettings />
        </BattleSettingsGroup>
      </TabsContent>
      <TabsContent
        value="preferred"
        forceMount
        hidden={tab !== "preferred"}
        className="mt-5 space-y-6"
      >
        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(onSubmit)}
            className="grid grid-cols-2 gap-4"
            aria-busy={isUpdatingPreferences}
          >
            <div className="col-span-2 space-y-1">
              <h3 className="text-base font-semibold">Attack scaling</h3>
              <p className="text-muted-foreground text-sm">
                Choose which generals power “Highest” attacks. Keep Highest to use your
                strongest stats.
              </p>
            </div>
            {(["preferredGeneral1", "preferredGeneral2"] as const).map((name, i) => (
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
                        {GeneralTypes.filter((general) => general !== "Highest").map(
                          (general) => (
                            <SelectItem key={general} value={general}>
                              {general}
                            </SelectItem>
                          ),
                        )}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            ))}
            <FormField
              control={form.control}
              name="preferredDamageElement"
              render={({ field }) => (
                <FormItem className="col-span-2">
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
                  <FormDescription>
                    Applies to Elemental Damage in future battles, including ranked.
                    Your innate elements, trained elements and jutsu requirements stay
                    the same.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <Button
              className="col-span-2 justify-self-start"
              type="submit"
              disabled={isUpdatingPreferences}
            >
              {isUpdatingPreferences ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span role="status" aria-live="polite">
                    Saving
                  </span>
                </>
              ) : (
                "Save preferences"
              )}
            </Button>
          </form>
        </Form>
        <ElementalMastery />
      </TabsContent>
      <TabsContent value="aiprofile" className="mt-5">
        {profile ? (
          <>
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
          </>
        ) : isPendingProfile ? (
          <Loader explanation="Loading profile" />
        ) : (
          <QueryError
            message="Could not load your AI profile."
            onRetry={() => void refetchProfile()}
            isRetrying={isFetchingProfile}
          />
        )}
      </TabsContent>
    </Tabs>
  );
};

const BattleSettingsGroup = ({
  title,
  icon: Icon,
  children,
}: {
  title: string;
  icon: LucideIcon;
  children: React.ReactNode;
}) => {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h3
        id={id}
        className="text-primary flex items-center gap-2 text-base font-semibold"
      >
        <Icon className="size-5" aria-hidden="true" />
        {title}
      </h3>
      <div className="divide-border/15 divide-y">{children}</div>
    </section>
  );
};
