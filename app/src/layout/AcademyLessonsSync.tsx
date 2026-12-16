"use client";

import { useSetAtom } from "jotai";
import { useEffect } from "react";
import { api } from "@/app/_trpc/client";
import { academyQuestIdsAtom, selectStoryUser } from "@/hooks/useStoryGuidance";
import { getStoryDockItem } from "@/libs/storyGuidance";
import { useUserDataSelector } from "@/utils/UserContext";

/** How long the Academy's lesson list is trusted before a page change checks it again. */
const ACADEMY_LESSONS_STALE_MS = 60_000;

/**
 * Keeps the Academy's lesson list on hand while a story chapter looks ready, so the
 * village "New" marker, the dock and the logbook only send the player to the Academy
 * when it actually lists the chapter's next quest. A follow-up taken elsewhere (the
 * Battle Pyramid) or one the player cannot take is then not announced there.
 */
export const AcademyLessonsSync: React.FC = () => {
  const { data: user } = useUserDataSelector(selectStoryUser);
  const setAcademyQuestIds = useSetAtom(academyQuestIdsAtom);
  const isChapterReady = !!user && getStoryDockItem(user)?.kind === "chapterReady";
  const { data, isError } = api.quests.specificQuests.useQuery(
    { level: user?.level ?? 0, questType: "starter" },
    { enabled: isChapterReady, staleTime: ACADEMY_LESSONS_STALE_MS },
  );
  useEffect(() => {
    setAcademyQuestIds(
      isChapterReady && !isError && data ? data.map((quest) => quest.id) : undefined,
    );
  }, [data, isChapterReady, isError, setAcademyQuestIds]);
  useEffect(() => () => setAcademyQuestIds(undefined), [setAcademyQuestIds]);
  return null;
};
