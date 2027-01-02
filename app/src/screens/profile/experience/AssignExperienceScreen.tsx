"use client";

import { useAtomValue } from "jotai";
import { useEffect, useRef } from "react";
import { api } from "@/app/_trpc/client";
import ContentBox from "@/layout/ContentBox";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import DistributeStatsForm from "@/layout/StatsDistributionForm";
import { academyQuestIdsAtom } from "@/libs/academyLessons";
import { experienceAssignmentBlockMessage } from "@/libs/profile";
import { getStoryDockItem } from "@/libs/storyGuidance";
import { showMutationToast } from "@/libs/toast";
import { isTutorialActive } from "@/libs/tutorialStatus";
import { useScreenNavigation } from "@/screens/ScreenNavigationContext";
import { useRequiredUserData } from "@/utils/UserContext";

/** Render the profile experience screen independently of its route adapter. */
export function AssignExperienceScreen() {
  // State
  const { data: userData, updateUser, prepareUserUpdate } = useRequiredUserData();
  const { onBack: closeScreen } = useScreenNavigation("/profile");
  const academyQuestIds = useAtomValue(academyQuestIdsAtom);
  const utils = api.useUtils();
  const submissionInFlight = useRef(false);

  // Alias the procedure so its action name is not interpreted as a React hook.
  const { useUnusedExperiencePoints: allocateExperience } = api.profile;
  const {
    mutateAsync: updateStats,
    isPending,
    data: assignment,
  } = allocateExperience.useMutation({
    onMutate: () => ({ userRevision: prepareUserUpdate() }),
    onSuccess: async (result, _variables, context) => {
      showMutationToast(result, { hideSuccess: true });
      await updateUser(result, { revision: context?.userRevision });
    },
    onError: async () => {
      await utils.profile.getUser.invalidate();
    },
  });

  // Stat caps can leave XP unspent. Wait for the reconciled balance, even when
  // a pending reward queue made the mutation refresh the profile.
  useEffect(() => {
    if (assignment?.success && userData?.earnedExperience === 0) closeScreen?.();
  }, [assignment, userData?.earnedExperience, closeScreen]);

  const submitStats = async (data: Parameters<typeof updateStats>[0]) => {
    if (submissionInFlight.current) return false;

    submissionInFlight.current = true;
    return (
      updateStats(data)
        .then((result) => result.success)
        // The shared tRPC error handler reports failures; retain the current draft.
        .catch(() => false)
        .finally(() => {
          submissionInFlight.current = false;
        })
    );
  };

  // Loaders
  if (!userData) return <Loader explanation="Loading userdata" />;
  const assignmentBlock = experienceAssignmentBlockMessage(userData);
  if (assignmentBlock)
    return (
      <ContentBox
        title="Elite Jonin progression"
        subtitle="Academy milestones"
        defaultBackHref="/profile"
      >
        <p>{assignmentBlock}</p>
        <Link href="/academy" className="underline">
          View milestones at the academy
        </Link>
      </ContentBox>
    );

  // Masteries and elements stay out of the tutorial: only combat stats count
  // towards a level, which is what its assignment lessons build up to.
  return (
    <div data-spotlight-panel="">
      <DistributeStatsForm
        includeMasteries={!isTutorialActive(userData)}
        // While the story walks the player to their next level, the presets lead.
        initialTab={isStoryAssignment(userData, academyQuestIds) ? "Simple" : undefined}
        userData={userData}
        onAccept={submitStats}
        availableStats={userData.earnedExperience}
        title="Assign Experience Points"
        subtitle={`You have ${userData.earnedExperience.toLocaleString()} unused experience points`}
        defaultBackHref="/profile"
        isPending={isPending}
        pendingLabel="Assigning"
      />
    </div>
  );
}

/** Whether the story dock is leading the player to assign experience. */
const isStoryAssignment = (
  userData: Parameters<typeof getStoryDockItem>[0],
  academyQuestIds?: readonly string[] | null,
) => {
  const kind = getStoryDockItem(userData, academyQuestIds)?.kind;
  return kind === "assignXp";
};
