import { zodResolver } from "@hookform/resolvers/zod";
import { getQueryKey } from "@trpc/react-query";
import { useForm, useWatch } from "react-hook-form";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { applyAiWardrobeUpdate } from "@/deltas/ai";
import {
  AvatarFacings,
  BasicElementName,
  ElementNames,
  GeneralTypes,
  UserRanks,
} from "@/drizzle/constants";
import type { UserData, UserItem, UserJutsu } from "@/drizzle/schema";
import { useMutationFeedback } from "@/hooks/useMutationFeedback";
import { useQueryCacheUpdate } from "@/hooks/useQueryCacheUpdate";
import type { FormEntry } from "@/layout/EditContent";
import { getPreferredDamageElement } from "@/libs/combat/elementalDamage";
import { calculateContentDiff } from "@/utils/diff";
import {
  type InsertAiSchema,
  type InsertAiSchemaInput,
  insertAiSchema,
} from "@/validators/aiInput";
import type { ZodAllTags } from "@/validators/combat";

/** Hook used when creating frontend forms for editing AIs */
export const useAiEditForm = (
  user: UserData & { jutsus: UserJutsu[]; items: UserItem[] },
) => {
  // Process data for form
  const processedUser = {
    ...user,
    jutsus: user?.jutsus?.map((jutsu) => jutsu.jutsuId),
    // For AI editor, allow configuring per-item drop chance using ids-with-number structure
    items:
      user?.items?.map((item) => ({
        ids: [item.itemId],
        number: item.dropChancePerc ?? 0,
      })) ?? [],
  };

  // Form handling
  const form = useForm<InsertAiSchemaInput, unknown, InsertAiSchema>({
    mode: "all",
    criteriaMode: "all",
    values: processedUser,
    defaultValues: processedUser,
    resolver: zodResolver(insertAiSchema),
  });

  // Query for content
  const { data: jutsus, isPending: l1 } = api.jutsu.getAllNames.useQuery(undefined);
  const { data: items, isPending: l2 } = api.item.getAllNames.useQuery(undefined);
  const { data: lines, isPending: l3 } = api.bloodline.getAllNames.useQuery(undefined);
  const { data: clans, isPending: l5 } = api.clan.getAllNames.useQuery(undefined);
  const { data: anbus, isPending: l6 } = api.anbu.getAllNames.useQuery(undefined);

  // tRPC utility
  const utils = api.useUtils();

  const saveFeedback = useMutationFeedback();
  // Mutation for updating the AI
  const { mutate: updateAi, isPending: l4 } = api.profile.updateAi.useMutation({
    onSuccess: async (data) => {
      saveFeedback.report(data, "Saved");
      if (data.success) form.reset(form.getValues());
      if (data.success) {
        await Promise.all([
          utils.profile.getAi.invalidate(),
          utils.ai.getWardrobe.invalidate({ id: user.userId }),
          utils.profile.getAllAiNames.invalidate(),
          utils.spriteAnimation.getAiConfig.invalidate({ userId: user.userId }),
        ]);
      }
    },
  });

  // Form submission
  const handleUserSubmit = form.handleSubmit((data) => {
    const diff = calculateContentDiff(user, data);
    if (diff.length > 0) {
      updateAi({ id: user.userId, data: data });
    } else {
      saveFeedback.report({ success: true, message: "No unsaved changes" });
      form.reset(form.getValues());
    }
  });

  // Watch for changes to avatar
  const avatarUrl = useWatch({
    control: form.control,
    name: "avatar",
    defaultValue: user.avatar,
  });
  const effects = useWatch({
    control: form.control,
    name: "effects",
    defaultValue: user.effects,
  });
  // The default hint follows the draft innate element when the preference is cleared.
  const primaryElement = useWatch({ control: form.control, name: "primaryElement" });
  const equippedJutsuIds = useWatch({ control: form.control, name: "jutsus" });
  const basicAttackJutsuId = useWatch({
    control: form.control,
    name: "basicAttackJutsuId",
  });

  // Handle updating of effects
  const setEffects = (newEffects: ZodAllTags[]) => {
    form.setValue("effects", newEffects, { shouldDirty: true });
  };

  // Are we loading data
  const loading = l1 || l2 || l3 || l4 || l5 || l6;

  // Object for form values
  const formData: FormEntry<keyof InsertAiSchema | "jutsus" | "items">[] = [
    { id: "username", type: "text" },
    { id: "npcTitle", type: "text" },
    { id: "avatar", type: "avatar", href: avatarUrl },
    {
      id: "avatarFacing",
      label: "Avatar Faces [combat mirrors it toward the opponent]",
      type: "str_array",
      values: AvatarFacings,
    },
    {
      id: "battleFootprintRadius",
      label: "Battlefield footprint radius [0: 1 hex, 1: 7 hexes, 2: 19 hexes]",
      type: "number",
    },
    { id: "gender", type: "text" },
    { id: "level", type: "number" },
    { id: "regeneration", type: "number" },
    { id: "rank", type: "str_array", values: UserRanks },
    {
      id: "bloodlineId",
      type: "db_values",
      values: lines,
      resetButton: true,
    },
    { id: "offence", label: "Offence Focus", type: "number" },
    { id: "defence", label: "Defence Focus", type: "number" },
    { id: "ninjutsuMastery", label: "Ninjutsu Mastery", type: "number" },
    { id: "genjutsuMastery", label: "Genjutsu Mastery", type: "number" },
    { id: "taijutsuMastery", label: "Taijutsu Mastery", type: "number" },
    { id: "bukijutsuMastery", label: "Bukijutsu Mastery", type: "number" },
    { id: "bloodlineMastery", label: "Bloodline Mastery", type: "number" },
    { id: "sageMastery", label: "Sage Mastery", type: "number" },
    { id: "statsMultiplier", type: "number", label: "Stat Multiplier [Go beyond cap]" },
    { id: "poolsMultiplier", type: "number", label: "Pool Modifier [Go beyond cap]" },
    { id: "strength", label: "Strength Focus", type: "number" },
    { id: "intelligence", label: "Intelligence Focus", type: "number" },
    { id: "willpower", label: "Willpower Focus", type: "number" },
    { id: "speed", label: "Speed Focus", type: "number" },
    { id: "isSummon", type: "boolean" },
    { id: "isEvent", label: "Event AI", type: "boolean" },
    { id: "isWarCamp", label: "War Camp AI", type: "boolean" },
    { id: "isCypherBoss", label: "Cypher Boss AI", type: "boolean" },
    { id: "isCaravanAi", label: "Caravan AI", type: "boolean" },
    { id: "isGauntlet", label: "Gauntlet AI", type: "boolean" },
    { id: "isSkillTreeImmune", label: "Immune to Skill Tree Effects", type: "boolean" },
    { id: "preventPuppet", label: "Prevent Puppet", type: "boolean" },
    { id: "inArena", type: "boolean" },
    { id: "inShrines", type: "boolean" },
    {
      id: "primaryElement",
      type: "str_array",
      values: ElementNames,
      resetButton: true,
    },
    {
      id: "secondaryElement",
      type: "str_array",
      values: ElementNames,
      resetButton: true,
    },
    {
      id: "preferredDamageElement",
      label: `Primary damage element [default: ${getPreferredDamageElement({ primaryElement: primaryElement || null })}]`,
      type: "str_array",
      values: BasicElementName,
      resetButton: true,
    },
    {
      id: "preferredGeneral1",
      type: "str_array",
      values: GeneralTypes,
      resetButton: true,
    },
    {
      id: "preferredGeneral2",
      type: "str_array",
      values: GeneralTypes,
      resetButton: true,
    },
    {
      id: "anbuId",
      label: "Anbu Squad",
      type: "db_values",
      values: anbus,
    },
    {
      id: "clanId",
      label: "Clan",
      type: "db_values",
      values: clans,
    },
    {
      id: "jutsus",
      type: "db_values",
      label: "Equipped Jutsus",
      values: jutsus,
      multiple: true,
      doubleWidth: true,
    },
    {
      id: "basicAttackJutsuId",
      type: "db_values",
      label: "Basic Attack Replacement",
      searchable: true,
      values: [
        { id: "", name: "None" },
        ...(jutsus
          ?.filter(
            (jutsu) =>
              equippedJutsuIds?.includes(jutsu.id) || jutsu.id === basicAttackJutsuId,
          )
          .map((jutsu) => ({
            ...jutsu,
            name: equippedJutsuIds?.includes(jutsu.id)
              ? jutsu.name
              : `${jutsu.name} (not equipped)`,
          })) ?? []),
      ],
      nullable: true,
      doubleWidth: true,
    },
    {
      id: "items",
      type: "db_values_with_number",
      values: items,
      label: "Equipped Items [and drop chance%]",
      doubleWidth: true,
    },
  ];

  return {
    saveFeedback: saveFeedback.feedback,
    processedUser,
    effects,
    loading,
    form,
    formData,
    setEffects,
    handleUserSubmit,
  };
};

/** Keep the staff preview tied to the AI whose visual slot was edited. */
export const useAiWardrobe = (id: string, enabled: boolean) => {
  const feedback = useMutationFeedback();
  // Item and variant edits can change the choices without changing this AI.
  const wardrobe = api.ai.getWardrobe.useQuery({ id }, { enabled, staleTime: 0 });
  const cache = useQueryCacheUpdate<RouterOutputs["ai"]["getWardrobe"]>(
    getQueryKey(api.ai.getWardrobe, { id }, "query"),
  );
  const save = api.ai.saveWardrobe.useMutation({
    onMutate: cache.prepareUpdate,
    onSettled: async (result, _error, input, snapshot) => {
      if (result) feedback.report(result);
      if (!snapshot) return;
      const update = result?.success && result.wardrobeUpdate;
      await cache.updateCache(
        update ? (current) => applyAiWardrobeUpdate(current, input, update) : undefined,
        snapshot,
      );
    },
  });
  return { wardrobe, save, feedback };
};
