import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { api } from "@/app/_trpc/client";
import type { Badge } from "@/drizzle/schema";
import { useContentSubmit } from "@/hooks/contentSubmit";
import { useMutationFeedback } from "@/hooks/useMutationFeedback";
import type { FormEntry } from "@/layout/EditContent";
import type { ZodBadgeType } from "@/validators/badge";
import { BadgeValidator } from "@/validators/badge";

/** Hook used when creating frontend forms for editing badges */
export const useBadgeEditForm = (badge: Badge, refetch: () => void) => {
  // Form handling
  const saveFeedback = useMutationFeedback();
  const form = useForm<ZodBadgeType>({
    mode: "all",
    criteriaMode: "all",
    values: badge,
    defaultValues: badge,
    resetOptions: { keepDirtyValues: true },
    resolver: zodResolver(BadgeValidator),
  });
  const submitContent = useContentSubmit(() => {
    saveFeedback.report({ success: true, message: "No unsaved changes" });
    form.reset(form.getValues());
  });

  // Mutation for updating badges
  const { mutateAsync: updateBadge, isPending: isUpdating } =
    api.badge.update.useMutation({
      onSuccess: (data) => {
        saveFeedback.report(data, "Saved");
        if (data.success) form.reset(form.getValues());
        if (data.success) refetch();
      },
    });

  // Form submission
  const handleBadgeSubmit = form.handleSubmit((data: ZodBadgeType) =>
    submitContent(badge, { ...badge, ...data }, (newBadge) =>
      updateBadge({ id: badge.id, data: newBadge }),
    ),
  );

  // Watch the badge image
  const imageUrl = useWatch({
    control: form.control,
    name: "image",
  });

  // Object for form values
  const formData: FormEntry<keyof ZodBadgeType>[] = [
    { id: "name", label: "Badge Name", type: "text" },
    { id: "image", type: "avatar", href: imageUrl },
    { id: "description", type: "text" },
  ];

  return {
    saveFeedback: saveFeedback.feedback,
    badge,
    form,
    formData,
    handleBadgeSubmit,
    isUpdating,
  };
};
