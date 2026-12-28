import { ChevronDown, CopyPlus, Plus, RotateCcw, TriangleAlert } from "lucide-react";
import { nanoid } from "nanoid";
import type React from "react";
import { useEffect, useId, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { validateNumberInputs } from "@/components/ui/number-input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { AI_PROFILE_MAX_RULES } from "@/drizzle/constants";
import { useMutationFeedback } from "@/hooks/useMutationFeedback";
import { useUpdateAiProfile } from "@/hooks/useUpdateAiProfile";
import { RuleEditor, type Usable } from "@/layout/aiRules/RuleEditor";
import {
  FallbackRules,
  MenuButton,
  ReadOnlyRules,
  RuleList,
} from "@/layout/aiRules/RuleList";
import { SaveBar, SaveFeedback } from "@/layout/aiRules/SaveBar";
import ContentBox from "@/layout/ContentBox";
import { FeedbackAlert, type MutationFeedback } from "@/layout/FeedbackAlert";
import Loader from "@/layout/Loader";
import Modal from "@/layout/Modal";
import { unpickedChoice } from "@/libs/ai/ruleText";
import { cn } from "@/libs/shadui";
import { showMutationToast } from "@/libs/toast";
import { getUnique } from "@/utils/grouping";
import { canChangeContent, canChangeDefaultAiProfile } from "@/utils/permissions";
import { useRequiredUserDataSelector } from "@/utils/UserContext";
import type { AiRuleType, ZodAllAiAction } from "@/validators/ai";
import {
  ActionMoveTowardsOpponent,
  AiRule,
  countCustomRules,
  countRulesWithUnequippedActions,
  enforceExtraRules,
  getBackupRules,
  normalizeAiRuleRounds,
  updateAiProfileSchema,
} from "@/validators/ai";

type SaveSource = "inline" | "floating" | "reset";

interface AiProfileEditProps {
  /** Profile identity and selectable definitions; saved rules can reference missing entries. */
  userData: {
    aiProfileId: string | null;
    userId: string;
    jutsus: { jutsuId: string; jutsu: Usable }[];
    items: { itemId: string; item: Usable }[];
  };
  hideTitle?: boolean;
  /** Owned names for saved jutsu, item and combo references outside the selectable loadout. */
  comboActionNames?: Record<string, string>;
  /** Controlled mode skips profile loading and delegates persistence/pending state to the owner. */
  configuration?: {
    profile: { rules: AiRuleType[]; includeDefaultRules: boolean };
    isSaving: boolean;
    feedback?: MutationFeedback;
    disabled?: boolean;
    onSave: (profile: { rules: AiRuleType[]; includeDefaultRules: boolean }) => void;
    /** Names the save after what the owner saves with it, "Save rules" by default. */
    saveLabel?: string;
  };
  /** Restrict the shared editor to actions supported by the caller's combat actor. */
  availableActionTypes?: readonly ZodAllAiAction["type"][];
  /** Restrict highest-power action filters without changing the shared rule executor. */
  availableActionEffects?: readonly string[];
  /** Show a rule counter and stop adding rules at this many custom rules (backup rules aside). */
  maxCustomRules?: number;
  /** Count every saved rule, including fallback rules, toward this limit. */
  maxTotalRules?: number;
  /** Hear whether the draft holds edits that are not saved yet. */
  onDirtyChange?: (isDirty: boolean) => void;
  /** Hold the active loadout while its rules switch, save or reset. */
  onBusyChange?: (busy: boolean) => void;
  /** Keep the rules read-only while the caller switches loadouts. */
  locked?: boolean;
  /** Other saved profiles whose rules can be copied into the draft. */
  copySources?: { id: string; name: string }[];
  /**
   * Caches that follow a player's own toggle: `prepare` runs when the toggle starts and its
   * snapshot reaches `update` with the rules the active jutsu loadout now fights with.
   */
  toggleCache?: {
    prepare: () => unknown;
    update: (
      toggled: { jutsuLoadout: string; aiProfileId: string | null },
      snapshot: unknown,
    ) => unknown;
  };
  /** The jutsu loadout picker these rules belong to, shown first in the header. */
  loadoutSlot?: React.ReactNode;
  /** Id for the unsaved-changes notice, so a control it locks can point to it. */
  unsavedNoticeId?: string;
}

/** Edit an ordinary AI profile or a caller-controlled companion configuration as a rule list. */
const AiProfileEdit: React.FC<AiProfileEditProps> = (props) => {
  const saveFeedback = useMutationFeedback();
  const resetFeedback = useMutationFeedback();
  // The copy notice describes the exact draft it installed, including an unchanged copy.
  const [copyFeedback, setCopyFeedback] = useState<
    MutationFeedback & { rules: AiRuleType[] }
  >();
  // User information
  const {
    data: userData,
    prepareUserUpdate,
    updateUser,
    refreshUser,
  } = useRequiredUserDataSelector((u) => ({ role: u.role, userId: u.userId }));

  // State
  const [includeDefault, setIncludeDefault] = useState<boolean | undefined>(undefined);
  const [rules, setRules] = useState<AiRuleType[]>([]);
  const [activeElement, setActiveElement] = useState<string>("");
  const [collapsedGroups, setCollapsedGroups] = useState<string[]>([]);
  // Compare the editable draft with the last confirmed rules, ignoring editor IDs.
  const [savedDraft, setSavedDraft] = useState("");
  const [copyingId, setCopyingId] = useState<string | null>(null);
  // Copied rules wait here until they can replace the draft they were copied for.
  const [pendingCopy, setPendingCopy] = useState<{
    draft: AiRuleType[];
    profile: typeof profile;
    rules: AiRuleType[];
    name: string;
  } | null>(null);
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const [confirming, setConfirming] = useState<
    { kind: "copy"; id: string; name: string } | { kind: "reset" } | null
  >(null);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const moreRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const saveSource = useRef<SaveSource>("inline");
  // The control that takes focus once an edit has moved or removed the one that had it.
  const [focusRequest, setFocusRequest] = useState<string | null>(null);
  const ownUnsavedId = useId();
  const unsavedId = props.unsavedNoticeId ?? ownUnsavedId;
  const catchAllId = useId();
  const resetLockedId = useId();
  const aiProfileId = props.userData.aiProfileId || "Default";
  const utils = api.useUtils();
  const isControlled = !!props.configuration;
  const isDefault = !isControlled && aiProfileId === "Default";

  // Check role. Battles always add the fallback rules to a player's own loadout rules, so
  // those stay a player's rules for staff too.
  const isOwnRules = props.maxCustomRules !== undefined;
  const editsAsStaff = canChangeContent(userData?.role ?? "USER") && !isOwnRules;
  // A player's own rules always end with the fallback rules, as in battle.
  const requiresFallback = !editsAsStaff && !isControlled;
  const canChangeDefault =
    canChangeDefaultAiProfile(userData?.role ?? "USER") && !isOwnRules;

  // Data
  const { data: loadedProfile, isPending: isLoadingProfile } =
    api.ai.getAiProfile.useQuery(
      { id: aiProfileId },
      { enabled: !props.configuration },
    );
  // A failed recovery read can leave the submitted profile in cache. Discard must still
  // restore the confirmed rules, but a different profile or a newer read takes priority.
  const submittedProfile = useRef<typeof loadedProfile>(undefined);
  const [confirmed, setConfirmed] = useState<{
    previous: typeof loadedProfile;
    saved: Pick<NonNullable<typeof loadedProfile>, "rules" | "includeDefaultRules">;
  }>();
  const profile =
    props.configuration?.profile ??
    (confirmed && confirmed.previous === loadedProfile
      ? confirmed.saved
      : loadedProfile);
  const isPending = !props.configuration && isLoadingProfile;

  const ownerFeedback = props.configuration?.feedback;
  // Discarding the draft settles a refusal of it.
  const [discardedFeedback, setDiscardedFeedback] = useState<typeof ownerFeedback>();
  // Its receipt may sit out of view, as below for a player's own rules.
  useEffect(() => {
    if (!ownerFeedback || saveSource.current !== "floating") return;
    saveSource.current = "inline";
    if (ownerFeedback.success) showMutationToast(ownerFeedback);
  }, [ownerFeedback]);

  // Mutations
  const { mutate: toggleAiProfile, isPending: isToggling } =
    api.ai.toggleAiProfile.useMutation({
      onMutate: () => ({
        revision: prepareUserUpdate(),
        caller: props.toggleCache?.prepare(),
      }),
      onSuccess: async (data, _variables, snapshot) => {
        showMutationToast(data, { hideSuccess: true });
        if (!data.success) {
          // The active loadout changed elsewhere; read the profile again to show it.
          if (props.userData.userId === userData?.userId) await refreshUser();
          return;
        }
        const toggled = data.userPatch;
        await Promise.all([
          // A player's own toggle patches their profile; staff pages read the edited user again.
          toggled
            ? updateUser(data, { revision: snapshot?.revision })
            : utils.profile.getPublicUser.invalidate(),
          toggled?.jutsuLoadout
            ? props.toggleCache?.update(
                {
                  jutsuLoadout: toggled.jutsuLoadout,
                  aiProfileId: toggled.aiProfileId ?? null,
                },
                snapshot?.caller,
              )
            : undefined,
          utils.profile.getAi.invalidate(),
        ]);
      },
    });

  const { mutate: updateAiProfile, isPending: isUpdatingProfile } = useUpdateAiProfile(
    aiProfileId,
    (data, saved) => {
      if (saved) setConfirmed({ previous: submittedProfile.current, saved });
      // Confirm near the control that submitted the rules.
      if (saveSource.current === "reset") resetFeedback.report(data, "AI rules reset");
      else if (data.success && saveSource.current === "floating")
        showMutationToast(data);
      else saveFeedback.report(data);
    },
  );
  const isSaving = props.configuration?.isSaving ?? isUpdatingProfile;
  const isBusy = isToggling || isSaving || !!props.locked;
  // Edits need settled rules on screen: others still loading would replace them.
  const canEdit =
    !!profile &&
    !isBusy &&
    !props.configuration?.disabled &&
    (canChangeDefault || !isDefault);
  // Rules store definition IDs, so multiple owned copies must produce one choice.
  const jutsus = getUnique(props.userData.jutsus, "jutsuId");
  const items = getUnique(props.userData.items, "itemId");
  const names: Record<string, string> = {
    ...props.comboActionNames,
    ...Object.fromEntries(jutsus.map((entry) => [entry.jutsuId, entry.jutsu.name])),
    ...Object.fromEntries(items.map((entry) => [entry.itemId, entry.item.name])),
  };
  const nameOf = (id: string) => names[id];

  // With includeDefault, enforceExtraRules keeps the backup rules last and locked.
  const backupRules = getBackupRules();
  const fallbackCount = includeDefault ? backupRules.length : 0;
  const customRules = rules.slice(0, rules.length - fallbackCount);
  const fallbackRules = rules.slice(rules.length - fallbackCount);
  // The shared Default counts every rule, even when opened from an NPC's editor.
  const ruleLimit = isDefault
    ? canChangeDefault
      ? AI_PROFILE_MAX_RULES
      : undefined
    : (props.maxTotalRules ?? props.maxCustomRules);
  const countsFallback = isDefault || props.maxTotalRules !== undefined;
  const ruleCount = countsFallback ? rules.length : countCustomRules(rules);
  const isAtRuleLimit = ruleLimit !== undefined && ruleCount >= ruleLimit;
  // Copying and equipment notes apply to a player's own custom rules.
  const editsOwnRules = isOwnRules && !isDefault && !isControlled;
  const equippedIds = [
    ...jutsus.map((entry) => entry.jutsuId),
    ...items.map((entry) => entry.itemId),
  ];
  const unequippedRuleCount = countRulesWithUnequippedActions(rules, equippedIds);
  const copySources = editsOwnRules ? (props.copySources ?? []) : [];
  const isPlayerDefaultView = isDefault && !editsAsStaff;
  const unequippedNotice = editsOwnRules && unequippedRuleCount > 0;
  const copyingName = copySources.find((source) => source.id === copyingId)?.name;

  const copyRulesFrom = async (id: string, name: string) => {
    const draft = rules;
    const from = profile;
    setCopyFeedback(undefined);
    setCopyingId(id);
    // The shared query error handler reports a failure; the draft stays as it was.
    const source = await utils.ai.getAiProfile.fetch({ id }).catch(() => null);
    setCopyingId(null);
    if (!source) return;
    setPendingCopy({
      draft,
      profile: from,
      rules: prepareDraftRules(source.rules, requiresFallback || !!includeDefault),
      name,
    });
  };

  /** Restore the current profile on a switch, a confirmed change or an explicit discard. */
  const hydrate = (discard = false) => {
    if (!profile) return;
    const includes = requiresFallback || profile.includeDefaultRules;
    const draft = prepareDraftRules(profile.rules, includes);
    const key = draftKey(draft, includes);
    // A companion reload can echo a confirmed save after the next edit has started.
    if (isControlled && !discard && key === savedDraft) return;
    setRules(draft);
    setIncludeDefault(includes);
    setSavedDraft(key);
    setActiveElement("");
    setCollapsedGroups([]);
  };
  useEffect(() => {
    hydrate();
  }, [profile, editsAsStaff, isControlled]);

  // A refusal belongs to the draft that was submitted, including its rule numbers.
  useEffect(() => {
    void rules;
    void includeDefault;
    if (saveFeedback.feedback?.success === false) saveFeedback.clear();
  }, [rules, includeDefault]);

  // Edits, a switch to other rules or a reload while copying made a new draft; that one stays.
  // Rules locked meanwhile are about to be replaced, so the copy is dropped too.
  useEffect(() => {
    if (!pendingCopy) return;
    setPendingCopy(null);
    if (!canEdit || rules !== pendingCopy.draft || profile !== pendingCopy.profile)
      return;
    setRules(pendingCopy.rules);
    setActiveElement("");
    // A failed save was about the rules just replaced.
    saveFeedback.clear();
    const copied = draftKey(pendingCopy.rules, includeDefault);
    setCopyFeedback({
      rules: pendingCopy.rules,
      success: true,
      message:
        copied === draftKey(pendingCopy.draft, includeDefault)
          ? `Your rules already match the rules of ${pendingCopy.name}.`
          : copied === savedDraft
            ? `Copied the rules of ${pendingCopy.name}, which match your saved rules.`
            : `Copied the rules of ${pendingCopy.name}. Save to keep them.`,
    });
  }, [pendingCopy, rules, profile, includeDefault, savedDraft, canEdit]);

  // Messages about one loadout's rules leave with them.
  useEffect(() => {
    void aiProfileId;
    saveFeedback.clear();
    resetFeedback.clear();
    setCopyFeedback(undefined);
  }, [aiProfileId]);

  const isDirty = savedDraft !== "" && draftKey(rules, includeDefault) !== savedDraft;
  const { onDirtyChange, onBusyChange } = props;
  useEffect(() => {
    if (isDirty) resetFeedback.clear();
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);
  useEffect(() => {
    onBusyChange?.(isToggling || isSaving);
  }, [isToggling, isSaving, onBusyChange]);
  useEffect(() => {
    if (!focusRequest) return;
    const findAll = (selector: string) =>
      Array.from(rootRef.current?.querySelectorAll<HTMLElement>(selector) ?? []);
    const [requested] = findAll(focusRequest);
    // A rule in a folded group cannot take focus, nor "Add rule" at the rule limit.
    // The last rule stands next to it, so the page stays in place.
    for (const control of [
      ...(requested ? [requested] : []),
      ...findAll(ADD_RULE),
      ...findAll("[data-rule-id]").reverse(),
    ]) {
      control.focus();
      if (document.activeElement === control) break;
    }
    // A rule comes into view with the editor open below it.
    requested?.closest("li")?.scrollIntoView?.({ block: "nearest" });
    setFocusRequest(null);
  }, [focusRequest]);

  const groups = getUnique(
    rules.flatMap((rule) => (rule.group ? [rule.group] : [])),
    "id",
  );
  const updateGroup = (id: string, field: "name" | "note", value: string) => {
    setRules((previous) =>
      previous.map((rule) =>
        rule.group?.id === id
          ? { ...rule, group: { ...rule.group, [field]: value } }
          : rule,
      ),
    );
  };
  const ungroup = (id: string) => {
    const first = customRules.find((rule) => rule.group?.id === id);
    if (first?.id) setFocusRequest(ruleSelector(first.id));
    setRules((previous) =>
      previous.map((rule) =>
        rule.group?.id === id ? { ...rule, group: undefined } : rule,
      ),
    );
  };
  /** Insert within the chosen rule's group, or append before the fallback rules. */
  const addRule = (group?: AiRuleType["group"], before?: number) => {
    const id = nanoid();
    setRules((previous) => {
      const index = before ?? countCustomRules(previous);
      return [
        ...previous.slice(0, index),
        { id, group, conditions: [], action: ActionMoveTowardsOpponent.parse({}) },
        ...previous.slice(index),
      ];
    });
    openRule(id);
  };
  const openRule = (id: string) => {
    setActiveElement(id);
    setFocusRequest(ruleSelector(id));
  };
  /** Swap a rule with a neighbour among the custom rules; other moves keep the order. */
  const moveRule = (from: number, to: number) => {
    // A move can take a rule into another run of its group, which mounts its row anew.
    const moved = customRules[from]?.id;
    if (moved) setFocusRequest(`[data-rule-menu="${moved}"]`);
    setRules((previous) => {
      const end = previous.length - fallbackCount;
      if (to < 0 || to >= end || from < 0 || from >= end) return previous;
      const next = [...previous];
      const a = next[from];
      const b = next[to];
      if (a && b) {
        next[from] = b;
        next[to] = a;
      }
      return next;
    });
  };
  const updateRule = (id: string, update: (rule: AiRuleType) => AiRuleType) => {
    setRules((previous) =>
      previous.map((rule) => (rule.id === id ? update(rule) : rule)),
    );
  };
  const deleteRule = (id: string) => {
    const index = customRules.findIndex((rule) => rule.id === id);
    const neighbour = customRules[index + 1] ?? customRules[index - 1];
    setRules((previous) => previous.filter((rule) => rule.id !== id));
    setFocusRequest(neighbour?.id ? ruleSelector(neighbour.id) : ADD_RULE);
  };
  const unfoldGroup = (id: string) =>
    setCollapsedGroups((previous) => previous.filter((value) => value !== id));
  const toggleGroup = (id: string) => {
    if (collapsedGroups.includes(id)) {
      unfoldGroup(id);
      return;
    }
    setCollapsedGroups((previous) => [...previous, id]);
    // A hidden editor could not show what is wrong with its numbers, so it closes.
    if (rules.find((rule) => rule.id === activeElement)?.group?.id === id) {
      setActiveElement("");
    }
  };
  const reject = (message: string) => saveFeedback.report({ success: false, message });
  /** A player can only pick from equipped actions on the active loadout. */
  const choicePrompt = (action: ZodAllAiAction) => {
    const choice = unpickedChoice(action);
    if (!choice) return;
    if (editsOwnRules) {
      if ("comboIds" in action && !equippedIds.length)
        return "equip a jutsu or item to build a combo, or choose another action";
      if (
        ("jutsuId" in action && !jutsus.length) ||
        ("itemId" in action && !items.length)
      )
        return `equip ${choice} or choose another action`;
    }
    return `choose ${choice}`;
  };
  const submit = (
    nextRules: AiRuleType[],
    includeDefaultRules: boolean,
    source: SaveSource,
  ) => {
    saveSource.current = source;
    const next = { rules: nextRules, includeDefaultRules };
    if (props.configuration) props.configuration.onSave(next);
    else {
      submittedProfile.current = loadedProfile;
      updateAiProfile({ id: aiProfileId, ...next });
    }
  };
  const save = (source: SaveSource) => {
    saveFeedback.clear();
    resetFeedback.clear();
    setCopyFeedback(undefined);
    if (source === "reset") {
      // The first fallback is the move-towards-opponent rule the player starts with.
      if (editsOwnRules && canEdit && !isDirty)
        submit(backupRules.slice(0, 1), true, source);
      return;
    }
    if (ruleLimit !== undefined && ruleCount > ruleLimit) {
      reject(`Maximum of ${ruleLimit} rules allowed`);
      return;
    }
    // A number in the open rule says itself what is wrong with it.
    if (!validateNumberInputs(rootRef.current)) return;
    const parsed = updateAiProfileSchema.safeParse({
      id: aiProfileId,
      rules: rules.map(({ id: _id, ...rule }) => rule),
      includeDefaultRules: !!includeDefault,
    });
    // Battles skip an action without its jutsu, item or combo steps, so it is not saved.
    const unpicked = customRules.findIndex(({ action }) => unpickedChoice(action));
    if (parsed.success && unpicked < 0) {
      // Omit undefined keys as JSON storage does, so a later reload keeps newer edits.
      const stored: AiRuleType[] = JSON.parse(JSON.stringify(parsed.data.rules));
      submit(stored, parsed.data.includeDefaultRules, source);
      return;
    }
    // Open the first rule that cannot be saved and say what it needs.
    const issue = parsed.error?.issues[0];
    const index = issue ? Number(issue.path[1]) : unpicked;
    const rule = rules[index];
    if (rule?.group) unfoldGroup(rule.group.id);
    if (issue?.path[2] === "group") {
      setFocusRequest("[data-unnamed-group]");
      reject("Give every group a name before saving.");
      return;
    }
    if (rule?.id) openRule(rule.id);
    const prompt = rule && choicePrompt(rule.action);
    reject(
      `Rule ${index + 1}: ${
        prompt ?? (issue?.code === "custom" ? issue.message : "fill in every field")
      }.`,
    );
  };
  const confirm = (next: NonNullable<typeof confirming>) => {
    setIsMoreOpen(false);
    setConfirming(next);
    setIsConfirmOpen(true);
  };
  const copy = (id: string, name: string) => {
    if (isDirty) confirm({ kind: "copy", id, name });
    else {
      setIsMoreOpen(false);
      void copyRulesFrom(id, name);
    }
  };

  // An AI profile with no rules at all would leave its fighter idle; companion owners decide
  // that for their own configurations.
  const hasNoRules = !isControlled && rules.length === 0;
  const barText = !isDirty
    ? ""
    : hasNoRules
      ? // The shared Default rules keep their fallback switch locked.
        isDefault
        ? "Add a rule to save."
        : "Add a rule or include the fallback rules to save."
      : props.loadoutSlot
        ? "Unsaved changes. Save or discard them to switch loadout."
        : "Unsaved changes.";
  const latestFeedback =
    saveFeedback.feedback ??
    (ownerFeedback === discardedFeedback ? undefined : ownerFeedback);
  // A save under way or edits made since outdate an earlier success.
  const feedback =
    isSaving || (isDirty && latestFeedback?.success) ? undefined : latestFeedback;

  // Render
  return (
    <ContentBox
      title={props.hideTitle ? "" : "AI Profile"}
      initialBreak={true}
      padding={false}
    >
      <div
        ref={rootRef}
        // Tabbing keeps the focused control clear of the floating save bar.
        className="@container flex flex-col [&_:is(button,input,textarea,[role=combobox])]:scroll-mb-[calc(var(--game-bottom-nav-h,0px)+8rem)]"
      >
        {/* Always present, so edits that bring up the save bar are announced. */}
        <p role="status" className="sr-only">
          {barText}
        </p>
        {/* Header: which rules these are, and the rarely used actions */}
        <div className="border-primary/20 flex flex-col gap-3 border-b px-4 py-3">
          {(!isControlled || props.loadoutSlot) && (
            <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
              {props.loadoutSlot && (
                <div className="w-full @[440px]:w-auto @[440px]:min-w-[8rem] @[440px]:flex-1">
                  {props.loadoutSlot}
                </div>
              )}
              {!isControlled && (
                <fieldset aria-busy={isToggling}>
                  <legend className="mb-1 text-sm">Rules</legend>
                  <div className="bg-background flex h-[44px] rounded-md border">
                    {(["Default", "Custom"] as const).map((mode) => {
                      const isChosen = (mode === "Default") === isDefault;
                      return (
                        <button
                          key={mode}
                          type="button"
                          aria-pressed={isChosen}
                          aria-describedby={isDirty ? unsavedId : undefined}
                          // Unsaved edits belong to the rules on screen; save or discard first.
                          disabled={isBusy || isDirty || isPending}
                          onClick={() => {
                            if (isChosen) return;
                            toggleAiProfile({
                              aiId: props.userData.userId,
                              custom: mode === "Custom",
                            });
                          }}
                          className={cn(
                            "-my-px min-h-[44px] min-w-[72px] rounded-md px-3 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                            isChosen
                              ? "bg-primary text-primary-foreground"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {mode}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              )}
              {isToggling && <Loader size={16} noPadding />}
              <div className={cn("grow", props.loadoutSlot && "@[440px]:hidden")} />
              {editsOwnRules && (
                <Popover open={isMoreOpen} onOpenChange={setIsMoreOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      ref={moreRef}
                      variant="outline"
                      className="min-h-[44px]"
                      disabled={isBusy || !profile}
                    >
                      More
                      <ChevronDown className="ml-1 h-4 w-4" aria-hidden />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent
                    align="end"
                    aria-label="More"
                    className="flex w-64 flex-col p-1"
                  >
                    {copySources.length > 0 && (
                      <p className="text-foreground/80 px-3 pt-2 pb-1 text-sm">
                        Copy rules from
                      </p>
                    )}
                    {copySources.map((source) => (
                      <MenuButton
                        key={source.id}
                        aria-label={`Copy rules from ${source.name}`}
                        disabled={!canEdit || copyingId !== null}
                        onClick={() => copy(source.id, source.name)}
                      >
                        {copyingId === source.id ? (
                          <Loader size={16} noPadding />
                        ) : (
                          <CopyPlus className="h-4 w-4" aria-hidden />
                        )}
                        {source.name}
                      </MenuButton>
                    ))}
                    <MenuButton
                      tone="destructive"
                      disabled={!canEdit || isDirty}
                      aria-describedby={isDirty ? resetLockedId : undefined}
                      onClick={() => confirm({ kind: "reset" })}
                    >
                      <RotateCcw className="h-4 w-4" aria-hidden />
                      Reset rules
                    </MenuButton>
                    {isDirty && (
                      <p
                        id={resetLockedId}
                        className="text-foreground/80 px-3 pb-2 text-sm"
                      >
                        Save or discard your changes to reset.
                      </p>
                    )}
                  </PopoverContent>
                </Popover>
              )}
            </div>
          )}
          <p className="text-muted-foreground max-w-prose text-sm">
            The AI uses the first matching rule it can carry out.
            {props.loadoutSlot &&
              " Kage seats, patrols and auto combat use this loadout. Switching also equips its jutsu. For jumps and summons, name the jutsu or item in a rule or combo and aim at a free tile. Your AI skips summons in Kage title fights."}
          </p>
          <p role="status" className="text-sm empty:hidden">
            {copyingName ? `Copying the rules of ${copyingName}…` : ""}
          </p>
          {copyFeedback?.rules === rules && <FeedbackAlert feedback={copyFeedback} />}
          {resetFeedback.feedback && (
            <FeedbackAlert feedback={resetFeedback.feedback} />
          )}
        </div>

        {isPending ? (
          <Loader explanation="Loading AI Profile" />
        ) : !profile ? (
          <p className="text-muted-foreground px-4 py-6 text-center text-sm">
            These rules could not be loaded. Reload the page to try again.
          </p>
        ) : isPlayerDefaultView ? (
          <div className="flex flex-col gap-4 p-4">
            <div className="border-primary/40 bg-popover/40 rounded-md border border-dashed p-4">
              <p className="text-base font-medium">
                This loadout fights with the Default rules.
              </p>
              <p className="text-muted-foreground mt-1 text-sm">
                Write your own rules to choose which jutsu it uses and when.
              </p>
              <Button
                className="mt-3 min-h-[44px] focus-visible:ring-2 focus-visible:ring-offset-2"
                disabled={isBusy}
                onClick={() =>
                  toggleAiProfile({ aiId: props.userData.userId, custom: true })
                }
              >
                Write custom rules
              </Button>
            </div>
            <ReadOnlyRules rules={customRules} nameOf={nameOf} label="Default rule" />
            <FallbackRules rules={fallbackRules} nameOf={nameOf} className="px-0" />
          </div>
        ) : (
          <>
            {isDefault && (
              <p className="border-primary/40 bg-popover/40 mx-4 mt-3 rounded-md border px-3 py-2 text-sm">
                {canChangeDefault
                  ? "These are the shared Default rules. Saving changes them for everyone who fights with the Default rules."
                  : "These are the shared Default rules. Only senior admins can change them."}
              </p>
            )}
            {unequippedNotice && (
              <p className="mx-4 mt-3 flex items-start gap-2 rounded-md border border-amber-600/40 bg-amber-100/60 px-3 py-2 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-200">
                <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <span>
                  {unequippedRuleCount === 1
                    ? "1 rule names jutsu or items you don't have equipped. Battles skip that rule"
                    : `${unequippedRuleCount} rules name jutsu or items you don't have equipped. Battles skip those rules`}
                  , and a combo never gets past a missing step, until they're equipped
                  again.
                </span>
              </p>
            )}
            <div className={cn((isDefault || unequippedNotice) && "mt-2")}>
              <RuleList
                rules={customRules}
                canEdit={canEdit}
                openId={activeElement}
                onToggleOpen={(id) => setActiveElement(activeElement === id ? "" : id)}
                collapsedGroups={collapsedGroups}
                onToggleGroup={toggleGroup}
                onChangeGroup={updateGroup}
                onUngroup={ungroup}
                onInsert={
                  isAtRuleLimit
                    ? undefined
                    : (index) => addRule(customRules[index]?.group, index)
                }
                onMove={moveRule}
                onDelete={deleteRule}
                isUnequipped={
                  editsOwnRules
                    ? (rule) => countRulesWithUnequippedActions([rule], equippedIds) > 0
                    : undefined
                }
                nameOf={nameOf}
                renderEditor={(rule) => (
                  <RuleEditor
                    rule={rule}
                    canEdit={canEdit}
                    editsOwnRules={editsOwnRules}
                    onChange={(update) => updateRule(rule.id ?? "", update)}
                    onGroupChange={(groupId) => {
                      // The rule moves under its new heading, which mounts it anew.
                      if (groupId) unfoldGroup(groupId);
                      if (rule.id) setFocusRequest(ruleSelector(rule.id));
                    }}
                    jutsus={jutsus}
                    items={items}
                    groups={groups}
                    comboActionNames={props.comboActionNames}
                    availableActionTypes={props.availableActionTypes}
                    availableActionEffects={props.availableActionEffects}
                  />
                )}
              />
            </div>
            {customRules.length === 0 && (
              <p className="border-primary/10 text-muted-foreground border-t px-4 py-6 text-center text-sm">
                {fallbackCount > 0
                  ? "No rules yet. Rules you add come before the fallback rules."
                  : "No rules yet."}
              </p>
            )}
            <FallbackRules rules={fallbackRules} nameOf={nameOf} />
            {(editsAsStaff || isControlled) && (
              <div className="border-primary/10 flex flex-col gap-2 border-t px-4 py-3">
                <div className="flex items-center gap-2">
                  <Switch
                    id={catchAllId}
                    touchTarget
                    checked={!!includeDefault}
                    disabled={isDefault || !canEdit}
                    onCheckedChange={(value) => {
                      setIncludeDefault(value);
                      if (!value) return;
                      setRules((previous) => {
                        const next = [...previous];
                        enforceExtraRules(next, getBackupRules());
                        return next.map((rule) => ({
                          ...rule,
                          id: rule.id ?? nanoid(),
                        }));
                      });
                    }}
                  />
                  <Label htmlFor={catchAllId}>Include the fallback rules</Label>
                </div>
                {!includeDefault && (
                  <p
                    role="note"
                    className="flex items-start gap-2 rounded-md border border-red-600/50 bg-red-100/60 px-3 py-2 text-sm text-red-900 dark:bg-red-900/20 dark:text-red-200"
                  >
                    <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                    <span>
                      Without the fallback rules, an AI whose rules all fail usually
                      just ends its turn; if it cannot afford any attack, it gives up
                      and loses the battle (summons and fighters in raids only end their
                      turn). Keep them as a final catch-all unless you are sure.
                    </span>
                  </p>
                )}
              </div>
            )}
            <div className="border-primary/10 flex flex-wrap items-center gap-2 border-t px-4 py-3">
              {canEdit && (
                <>
                  <Button
                    variant="outline"
                    className="min-h-[44px]"
                    disabled={isAtRuleLimit}
                    data-add-rule
                    onClick={() => addRule()}
                  >
                    <Plus className="mr-1 h-4 w-4" aria-hidden /> Add rule
                  </Button>
                  <Button
                    variant="ghost"
                    className="min-h-[44px]"
                    disabled={isAtRuleLimit}
                    onClick={() =>
                      addRule({ id: nanoid(), name: "New group", note: "" })
                    }
                  >
                    Add group
                  </Button>
                </>
              )}
              <span className="grow" />
              {ruleLimit !== undefined && (
                <span className="text-muted-foreground text-sm">
                  {ruleCount} of {ruleLimit} rules
                  {countsFallback && fallbackCount > 0 && ", fallback rules included"}
                </span>
              )}
            </div>
            {canEdit && isAtRuleLimit && (
              <p className="text-muted-foreground px-4 pb-3 text-sm">
                Rule limit reached. Delete a rule to add another.
              </p>
            )}
          </>
        )}

        {/* Companion editors keep Save in reach: their owners save the whole form with it. */}
        {isDirty || isControlled ? (
          <SaveBar
            isDirty={isDirty}
            text={barText}
            textId={unsavedId}
            feedback={feedback}
            renderActions={(isFloating) => (
              <>
                {isDirty && (
                  <Button
                    variant="ghost"
                    className="min-h-[44px]"
                    tabIndex={isFloating ? -1 : undefined}
                    disabled={!canEdit}
                    onClick={() => {
                      saveFeedback.clear();
                      setCopyFeedback(undefined);
                      setDiscardedFeedback(ownerFeedback);
                      hydrate(true);
                      // Only the keyboard reaches the controls in place while a copy floats.
                      if (!isFloating) setFocusRequest(ADD_RULE);
                    }}
                  >
                    Discard
                  </Button>
                )}
                <Button
                  className="min-h-[44px]"
                  tabIndex={isFloating ? -1 : undefined}
                  loading={isSaving}
                  // Copied rules that are still loading would land in the draft after it is saved.
                  disabled={!canEdit || copyingId !== null || hasNoRules}
                  onClick={() => save(isFloating ? "floating" : "inline")}
                >
                  {props.configuration?.saveLabel ?? "Save rules"}
                </Button>
              </>
            )}
          />
        ) : (
          feedback && (
            <div className="mx-3 mb-3">
              <SaveFeedback feedback={feedback} />
            </div>
          )
        )}
      </div>
      <Modal
        title={confirming?.kind === "reset" ? "Reset rules" : "Replace unsaved rules"}
        isOpen={isConfirmOpen}
        setIsOpen={setIsConfirmOpen}
        returnFocusRef={moreRef}
        tone={confirming?.kind === "reset" ? "destructive" : undefined}
        proceed_label={confirming?.kind === "reset" ? "Reset rules" : "Replace"}
        onAccept={() => {
          if (confirming?.kind === "reset") save("reset");
          if (confirming?.kind === "copy")
            void copyRulesFrom(confirming.id, confirming.name);
        }}
      >
        {confirming?.kind === "reset"
          ? "Reset this loadout to one rule that moves towards an opponent, plus the fallback rules? Other loadouts stay unchanged. This cannot be undone."
          : `Replace your unsaved rules with the rules of ${confirming?.kind === "copy" ? confirming.name : ""}? Your unsaved edits are lost.`}
      </Modal>
    </ContentBox>
  );
};

/** Give loaded or copied rules fresh editor identities, including any required fallbacks. */
const prepareDraftRules = (source: AiRuleType[], includeDefault: boolean) => {
  const rules = normalizeAiRuleRounds(source);
  if (includeDefault) enforceExtraRules(rules, getBackupRules());
  return rules.map((rule) => ({ ...rule, id: nanoid() }));
};

/**
 * Rules and the backup-rule switch as they would be saved, ignoring the editor's rule
 * identities, so a value typed back to its saved number is no edit.
 */
const draftKey = (rules: AiRuleType[], includeDefault: boolean | undefined) =>
  JSON.stringify({
    rules: rules.map(({ id: _id, ...rule }) => {
      const parsed = AiRule.safeParse(rule);
      return parsed.success ? parsed.data : rule;
    }),
    includeDefault: !!includeDefault,
  });

const ADD_RULE = "[data-add-rule]";
const ruleSelector = (id: string) => `[data-rule-id="${id}"]`;

export default AiProfileEdit;
