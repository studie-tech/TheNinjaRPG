"use client";

import type React from "react";
import { api } from "@/app/_trpc/client";
import { useMutationFeedback } from "@/hooks/useMutationFeedback";
import { FeedbackAlert } from "@/layout/FeedbackAlert";
import Loader from "@/layout/Loader";
import NindoChange from "@/layout/NindoChange";
import { useRequiredUserDataSelector } from "@/utils/UserContext";

/**
 * Nindo change component
 */
export const OwnNindoChange: React.FC = () => {
  const actionFeedback = useMutationFeedback();
  // State
  const { data: userData } = useRequiredUserDataSelector((u) => ({ userId: u.userId }));
  const utils = api.useUtils();

  // Mutations
  const { mutate, isPending: isUpdating } = api.profile.updateNindo.useMutation({
    onSuccess: async (data) => {
      actionFeedback.report(data);
      if (data.success) {
        await utils.profile.getNindo.invalidate();
      }
    },
  });

  if (isUpdating) return <Loader explanation="Updating" />;
  if (!userData) return <Loader explanation="Loading profile..." />;

  return (
    <>
      <NindoChange
        userId={userData.userId}
        onChange={(data) => mutate({ userId: userData.userId, content: data.content })}
      />
      {actionFeedback.feedback && <FeedbackAlert feedback={actionFeedback.feedback} />}
    </>
  );
};
