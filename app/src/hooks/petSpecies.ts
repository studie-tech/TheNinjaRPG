import { zodResolver } from "@hookform/resolvers/zod";
import { getQueryKey } from "@trpc/react-query";
import { useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { api } from "@/app/_trpc/client";
import { getSavedPetSpecies } from "@/deltas/pets";
import {
  BasicElementName,
  PET_POTENTIAL_TIERS,
  PetPotentialModes,
  PetRarities,
  PetRoles,
} from "@/drizzle/constants";
import type { PetSpecies } from "@/drizzle/schema";
import { useQueryCacheUpdate } from "@/hooks/useQueryCacheUpdate";
import type { FormEntry } from "@/layout/EditContent";
import { type MutationFeedback, saveErrorMessage } from "@/layout/FeedbackAlert";
import { getPreferredDamageElement } from "@/libs/combat/elementalDamage";
import { isPetJutsuAllowedForSpecies } from "@/libs/pets/abilities";
import { showMutationToast } from "@/libs/toast";
import type { AiRuleType } from "@/validators/ai";
import {
  PetSpeciesValidator,
  type ZodPetSpeciesInput,
  type ZodPetSpeciesType,
} from "@/validators/petSpecies";

/** Name each tier while the shared validator preserves its numeric storage value. */
const potentialOptions = PET_POTENTIAL_TIERS.map((tier) => ({
  id: String(tier.value),
  name: `${tier.title} · ${Number((tier.capMultiplier * 100).toFixed(2))}% stat caps`,
}));

const emptySpecies: ZodPetSpeciesType = {
  potentialMode: "FIXED",
  potentialValue: 1,
  potentialMin: 1,
  potentialMax: 5,
  potentialWeights: PET_POTENTIAL_TIERS.map((tier) => tier.weight),
  name: "",
  description: "",
  artDirection: null,
  rankConcepts: [],
  rarity: "COMMON",
  role: "ASSAULT",
  preferredDamageElement: null,
  isActive: false,
  defaultJutsuIds: [],
  aiRules: [],
  includeDefaultRules: true,
  effects: [],
};

/** Share the Manual create/edit form while keeping rejected saves recoverable. */
export const usePetSpeciesEditForm = (
  species: PetSpecies | undefined,
  onSaved: () => void | Promise<void>,
) => {
  const utils = api.useUtils();
  const [result, setResult] = useState<MutationFeedback | null>(null);
  const [hasRuleEdits, setHasRuleEdits] = useState(false);
  const form = useForm<ZodPetSpeciesInput, unknown, ZodPetSpeciesType>({
    mode: "all",
    criteriaMode: "all",
    values: species ?? emptySpecies,
    defaultValues: species ?? emptySpecies,
    resetOptions: { keepDirtyValues: true },
    resolver: zodResolver(PetSpeciesValidator),
  });
  const [isActive, effects, defaultJutsuIds, rarity, potentialMode] = useWatch({
    control: form.control,
    name: ["isActive", "effects", "defaultJutsuIds", "rarity", "potentialMode"],
  });
  const { aiRules, includeDefaultRules } = species ?? emptySpecies;
  // The rule editor alone holds unsaved rules and hands them over with its own save. The form
  // keeps the stored ones, so no other save can store an outdated draft.
  const aiProfile = useMemo(
    () => ({ rules: aiRules as AiRuleType[], includeDefaultRules }),
    [aiRules, includeDefaultRules],
  );
  const catalogue = api.jutsu.getAll.useInfiniteQuery(
    { jutsuType: ["PETS"], hidden: false, limit: 1000 },
    { getNextPageParam: (page) => page.nextCursor },
  );
  // New species have no ID yet; only editing can offer jutsu locked to this species.
  const availableJutsus =
    catalogue.data?.pages
      .flatMap((page) => page.data)
      .filter((entry) => isPetJutsuAllowedForSpecies(entry, species?.id)) ?? [];
  const cache = useQueryCacheUpdate<PetSpecies>(
    getQueryKey(api.petSpecies.get, { id: species?.id }, "query"),
  );
  const report = (saved: MutationFeedback) => {
    showMutationToast(saved, { hideSuccess: true });
    setResult(saved);
  };
  const onError = (error: Parameters<typeof saveErrorMessage>[0]) =>
    setResult({ success: false, message: saveErrorMessage(error) });
  const create = api.petSpecies.create.useMutation({
    onError,
    onSuccess: async ({ success, message }) => {
      report({ success, message: success ? "Companion species created." : message });
      if (!success) return;
      form.reset(form.getValues());
      await utils.petSpecies.getAll.invalidate();
      await onSaved();
    },
  });
  const update = api.petSpecies.update.useMutation({
    onMutate: cache.prepareUpdate,
    onError,
    onSuccess: async (result, input, snapshot) => {
      const isCurrent = species?.id === input.id;
      if (isCurrent) report(result);
      if (!result.success) return;
      const saved = PetSpeciesValidator.parse(input.data);
      if (isCurrent) form.reset(saved);
      await Promise.all([
        cache.updateCache(
          (current) => getSavedPetSpecies(current, input.id, saved, result.updatedAt),
          snapshot,
        ),
        // The catalogue includes full definitions in database name order.
        utils.petSpecies.getAll.invalidate(),
      ]);
      if (isCurrent) await onSaved();
    },
  });
  const save = async (
    rules?: Pick<ZodPetSpeciesType, "aiRules" | "includeDefaultRules">,
  ) => {
    // Creating closes the form, which would drop rules that are not part of the save.
    if (!species && !rules && hasRuleEdits) {
      setResult({ success: false, message: UNSAVED_RULES });
      return;
    }
    // Checked with the new rules, so they can replace stored ones that are no longer allowed.
    const parsed = PetSpeciesValidator.safeParse({ ...form.getValues(), ...rules });
    if (!parsed.success) {
      // Lists the fields to correct.
      await form.handleSubmit(() => {})();
      setResult({ success: false, message: INVALID_FIELDS });
      return;
    }
    setResult(null);
    if (species) update.mutate({ id: species.id, data: parsed.data });
    else create.mutate(parsed.data);
  };
  // Problems go once they are put right, and a receipt once the form changes again.
  const isSettled =
    (result?.success && form.formState.isDirty) ||
    (result?.message === INVALID_FIELDS &&
      Object.keys(form.formState.errors).length === 0) ||
    (result?.message === UNSAVED_RULES && !hasRuleEdits);
  const formData: FormEntry<keyof ZodPetSpeciesType>[] = [
    { id: "name", label: "Species name", type: "text" },
    {
      id: "potentialMode",
      label: "Potential mode",
      type: "str_array",
      values: PetPotentialModes,
    },
    // Invalid inactive drafts stay visible so validation never blocks a hidden field.
    ...(potentialMode === "FIXED" || form.formState.errors.potentialValue
      ? ([
          {
            id: "potentialValue",
            label: "Fixed potential",
            type: "db_values",
            values: potentialOptions,
          },
        ] as FormEntry<keyof ZodPetSpeciesType>[])
      : []),
    ...(potentialMode === "RANDOM" ||
    form.formState.errors.potentialMin ||
    form.formState.errors.potentialMax ||
    form.formState.errors.potentialWeights
      ? ([
          {
            id: "potentialMin",
            label: "Random minimum",
            type: "db_values",
            values: potentialOptions,
          },
          {
            id: "potentialMax",
            label: "Random maximum",
            type: "db_values",
            values: potentialOptions,
          },
          ...PET_POTENTIAL_TIERS.map((tier, index) => ({
            id: `potentialWeights.${index}` as keyof ZodPetSpeciesType,
            label: `${tier.title} roll weight (normalized within range)`,
            type: "number" as const,
          })),
        ] as FormEntry<keyof ZodPetSpeciesType>[])
      : []),
    { id: "rarity", label: "Rarity", type: "str_array", values: PetRarities },
    { id: "role", label: "Role", type: "str_array", values: PetRoles },
    {
      id: "preferredDamageElement",
      label: `Primary damage element [default: ${getPreferredDamageElement({})}]`,
      type: "str_array",
      values: BasicElementName,
      resetButton: true,
    },
    {
      id: "description",
      label: "Visual description",
      type: "textarea",
      rows: 4,
      fullWidth: true,
    },
    {
      id: "isActive",
      label: "Available for daily offers",
      type: "boolean",
      fullWidth: true,
    },
  ];
  const loadoutFormData: FormEntry<keyof ZodPetSpeciesType>[] = [
    {
      id: "defaultJutsuIds",
      label: "Default PETS jutsu",
      type: "db_values",
      multiple: true,
      fullWidth: true,
      values: [
        ...availableJutsus.map(({ id, name }) => ({ id, name })),
        ...(defaultJutsuIds ?? [])
          .filter((id) => !availableJutsus.some((entry) => entry.id === id))
          .map((id) => ({ id, name: `${id} (unavailable)` })),
      ],
    },
  ];
  return {
    form,
    formData,
    loadoutFormData,
    catalogue,
    aiProfile,
    onRulesDirtyChange: setHasRuleEdits,
    effects: effects ?? [],
    rarity,
    save,
    isActive,
    isSaving: create.isPending || update.isPending,
    feedback: isSettled ? undefined : (result ?? undefined),
  };
};

const INVALID_FIELDS = "Not saved. Correct the fields listed at the top.";
const UNSAVED_RULES =
  "The AI tab has unsaved rules. Create the species there, or discard them first.";
