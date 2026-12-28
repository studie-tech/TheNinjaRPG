import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useRef } from "react";
import { useForm, useWatch } from "react-hook-form";
import { api, type RouterInputs } from "@/app/_trpc/client";
import type { UserRole } from "@/drizzle/constants";
import { UserRanks } from "@/drizzle/constants";
import { useMutationFeedback } from "@/hooks/useMutationFeedback";
import type { FormEntry } from "@/layout/EditContent";
import { calculateContentDiff } from "@/utils/diff";
import type { UpdateUserInput, UpdateUserSchema } from "@/validators/user";
import { updateUserSchema } from "@/validators/user";

export interface EditUserPermissions {
  canEditUsername?: boolean;
  canEditBloodline?: boolean;
  canEditVillage?: boolean;
  canEditRank?: boolean;
  canEditJutsus?: boolean;
  canEditItems?: boolean;
  canEditStaffAccountFlag?: boolean;
  canEditUserRoles?: UserRole[];
  canEditRankedLp?: boolean;
}

/** Keep the reviewed stacks alongside the editable catalog IDs so a top-up or replacement invalidates the selection. */
export type EditUserProfile = UpdateUserSchema & {
  expectedItems: NonNullable<RouterInputs["profile"]["updateUser"]["expectedItems"]>;
};

/** Submit inventory only for explicit item edits and reconcile partial saves with the reviewed profile. */
export const useUserEditForm = (
  userId: string,
  profile: EditUserProfile,
  permissions: EditUserPermissions,
) => {
  const { expectedItems, ...user } = profile;
  const form = useForm<UpdateUserInput, unknown, UpdateUserSchema>({
    mode: "all",
    criteriaMode: "all",
    defaultValues: user,
    resolver: zodResolver(updateUserSchema),
  });

  // Inventory changes invalidate the reviewed selection, even when a top-up
  // or replacement leaves the catalog IDs unchanged. Keep unrelated drafts.
  const reviewed = useRef(profile);
  useEffect(() => {
    const { expectedItems: stacks, items: _items, ...previous } = reviewed.current;
    const { expectedItems: nextStacks, items, ...next } = profile;
    reviewed.current = profile;
    if (calculateContentDiff(previous, next).length) {
      form.reset({ ...next, items });
    } else if (calculateContentDiff(stacks, nextStacks).length) {
      // resetField requires registration even while the editor tab is hidden.
      form.register("items");
      form.resetField("items", { defaultValue: items });
    }
  }, [form, profile]);

  // Permissions with defaults set to false
  const {
    canEditUsername = false,
    canEditBloodline = false,
    canEditVillage = false,
    canEditRank = false,
    canEditJutsus = false,
    canEditItems = false,
    canEditStaffAccountFlag = false,
    canEditUserRoles = [],
    canEditRankedLp = false,
  } = permissions;

  // Conditional queries based on permissions
  const { data: jutsus, isPending: l1 } = api.jutsu.getAllNames.useQuery(undefined, {
    enabled: canEditJutsus,
  });
  const { data: items, isPending: l2 } = api.item.getAllNames.useQuery(undefined, {
    enabled: canEditItems,
  });
  const { data: lines, isPending: l3 } = api.bloodline.getAllNames.useQuery(undefined, {
    enabled: canEditBloodline,
  });
  const { data: sageModes, isPending: l7 } = api.sageMode.getAllNames.useQuery(
    undefined,
    {
      enabled: canEditBloodline,
    },
  );
  const selectedBloodlineId = useWatch({ control: form.control, name: "bloodlineId" });
  const { data: lineReskins } = api.bloodline.getReskinsForBloodline.useQuery(
    { bloodlineId: selectedBloodlineId || "" },
    { enabled: canEditBloodline && !!selectedBloodlineId },
  );
  const { data: villages, isPending: l5 } = api.village.getAllNames.useQuery(
    undefined,
    { enabled: canEditVillage },
  );
  const { data: userJutsus, isPending: l6 } = api.jutsu.getPublicUserJutsus.useQuery(
    { userId: userId },
    { enabled: canEditJutsus },
  );

  // tRPC utility
  const utils = api.useUtils();

  // Update jutsus with level
  const jutsusWithNames = jutsus?.map((jutsu) => {
    const userjutsu = userJutsus?.find((uj) => uj.jutsuId === jutsu.id);
    return userjutsu ? { ...jutsu, name: `${jutsu.name} (${userjutsu.level})` } : jutsu;
  });

  const saveFeedback = useMutationFeedback();
  // Mutation for updating the user
  const { mutate: updateUser, isPending: l4 } = api.profile.updateUser.useMutation({
    onSuccess: async (data, submitted) => {
      saveFeedback.report(data, data.skippedItemRemovals ? undefined : "Saved");
      // A skipped removal still commits profile edits. Restore only the reviewed
      // item IDs so a failed refresh cannot undo edits or retry the deletion.
      if (data.success) {
        form.reset(
          data.skippedItemRemovals
            ? {
                jutsus: form.getValues("jutsus"),
                ...submitted.data,
                items: user.items,
                reason: "",
              }
            : { ...form.getValues(), reason: "" },
        );
      }
      // A change to the viewer's own role can change visibility on every profile.
      const viewer = utils.profile.getUser.getData()?.userData;
      const viewerRoleChanged =
        data.success &&
        viewer?.userId === submitted.id &&
        viewer.role !== submitted.data.role;
      const target = { userId: submitted.id };
      const scope = viewerRoleChanged ? undefined : target;
      // Keep Save pending until staff can review the confirmed inventory.
      await Promise.all([
        utils.profile.getPublicUser.invalidate(scope),
        submitted.data.jutsus || viewerRoleChanged
          ? utils.jutsu.getPublicUserJutsus.invalidate(scope)
          : undefined,
        submitted.data.items
          ? utils.item.getPublicUserItems.invalidate(target)
          : undefined,
      ]);
    },
  });

  // A successful save updates the form defaults even when the profile refresh fails.
  // Explicit inventory edits still require the last reviewed stack snapshot.
  const baseline = form.formState.defaultValues ?? user;
  const handleUserSubmit = form.handleSubmit((data) => {
    // The audit reason can outlive a pending removal after a stack refresh.
    const diff = calculateContentDiff(baseline, { ...data, reason: baseline.reason });
    if (diff.length > 0) {
      // Omission preserves concurrent grants even if the profile refresh failed.
      // An explicit change to [] still requests removal of the reviewed items.
      for (const field of ["items", "jutsus"] as const) {
        if (!calculateContentDiff(baseline[field] ?? [], data[field] ?? []).length)
          delete data[field];
      }
      updateUser({
        id: userId,
        data,
        expectedItems: data.items ? expectedItems : undefined,
      });
    } else {
      saveFeedback.report({ success: true, message: "No unsaved changes" });
      form.reset(form.getValues());
    }
  });

  // Build formData based on permissions
  const formData: FormEntry<keyof UpdateUserSchema>[] = [];

  if (canEditUsername) {
    formData.push({ id: "username", type: "text" });
  }
  if (canEditUserRoles.length > 0)
    formData.push({ id: "role", type: "str_array", values: canEditUserRoles });
  if (canEditRank) {
    formData.push({ id: "rank", type: "str_array", values: UserRanks });
    formData.push({ id: "isElder", label: "Elder position", type: "boolean" });
  }
  if (canEditBloodline)
    formData.push(
      {
        id: "bloodlineId",
        type: "db_values",
        values: lines || [],
        resetButton: true,
      },
      {
        id: "bloodlineReskinId",
        type: "db_values",
        values: [{ id: "", name: "None", image: "" }].concat(
          (lineReskins ?? []).map((r) => ({ id: r.id, name: r.name, image: r.image })),
        ),
        label: "Bloodline Reskin",
        resetButton: true,
      },
      {
        id: "sageModeId",
        type: "db_values",
        values: [{ id: "", name: "None", image: "" }].concat(sageModes ?? []),
        label: "Sage Mode",
        resetButton: true,
      },
    );
  if (canEditVillage)
    formData.push({
      id: "villageId",
      type: "db_values",
      values: villages || [],
      resetButton: true,
    });
  if (canEditStaffAccountFlag)
    formData.push({ id: "staffAccount", type: "boolean", label: "Staff Benefits" });

  if (canEditRankedLp)
    formData.push({ id: "rankedLp", type: "number", label: "Ranked LP" });

  if (canEditJutsus)
    formData.push({
      id: "jutsus",
      type: "db_values",
      values: jutsusWithNames || [],
      multiple: true,
      doubleWidth: true,
    });
  if (canEditItems)
    formData.push({
      id: "items",
      type: "db_values",
      values: items || [],
      multiple: true,
      doubleWidth: true,
    });
  formData.push({ id: "reason", type: "textarea", doubleWidth: true });

  // Determine if any of the queries we actually executed are loading
  const loading =
    l4 ||
    (canEditJutsus ? l1 : false) ||
    (canEditItems ? l2 : false) ||
    (canEditBloodline ? l3 || l7 : false) ||
    (canEditVillage ? l5 : false) ||
    (canEditJutsus ? l6 : false);

  return {
    saveFeedback: saveFeedback.feedback,
    isSaving: l4,
    user,
    loading,
    form,
    formData,
    userJutsus,
    handleUserSubmit,
  };
};
