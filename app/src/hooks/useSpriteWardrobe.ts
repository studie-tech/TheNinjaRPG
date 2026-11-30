"use client";

import { useState } from "react";
import { api } from "@/app/_trpc/client";
import { showMutationToast } from "@/libs/toast";
import { useRequiredUserDataSelector } from "@/utils/UserContext";
import { defaultSpriteWardrobe } from "@/validators/spriteWardrobe";

/** Preview pending wardrobe selections locally and reconcile only the captured account's profile revision. */
export const useSpriteWardrobe = () => {
  const {
    data: user,
    prepareUserUpdate,
    updateUser,
  } = useRequiredUserDataSelector((u) => ({
    userId: u.userId,
    spriteWardrobe: u.spriteWardrobe,
  }));
  const [error, setError] = useState<string | null>(null);
  const save = api.profile.updateSpriteWardrobe.useMutation({
    onMutate: () => {
      setError(null);
      return { userId: user?.userId, revision: prepareUserUpdate() };
    },
    onSuccess: async (result, _input, context) => {
      if (!result.success) {
        setError(result.message);
        showMutationToast(result);
        return;
      }
      await updateUser(
        (current) => (current.userId === context.userId ? result.userPatch : undefined),
        { revision: context.revision },
      );
    },
    onError: async (cause, _input, context) => {
      setError(cause.message);
      await updateUser(undefined, { revision: context?.revision });
    },
  });
  const saved = user?.spriteWardrobe ?? defaultSpriteWardrobe;
  return {
    wardrobe: save.isPending ? { ...saved, ...save.variables } : saved,
    save,
    error,
  };
};
