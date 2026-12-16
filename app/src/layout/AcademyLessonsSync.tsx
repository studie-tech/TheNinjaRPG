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
 *
 * Writes `null` while mounted and pending (including before a chapter becomes ready)
 * so consumers never flash `chapterReady` or burn one-shot unlock effects on a loading
 * frame, `undefined` on query error or unmount so consumers fail open.
 */
export const AcademyLessonsSync: React.FC = () => {
  const { data: user } = useUserDataSelector(selectStoryUser);
  const setAcademyQuestIds = useSetAtom(academyQuestIdsAtom);
  const isChapterReady = !!user && getStoryDockItem(user)?.kind === "chapterReady";
  useEffect(() => {
    if (!isChapterReady) setAcademyQuestIds(null);
  }, [isChapterReady, setAcademyQuestIds]);
  useEffect(() => () => setAcademyQuestIds(undefined), [setAcademyQuestIds]);
  return isChapterReady ? <AcademyLessonsQuery level={user.level} /> : null;
};

/** Queries the Academy's starter list only while a chapter looks ready. */
const AcademyLessonsQuery: React.FC<{ level: number }> = ({ level }) => {
  const setAcademyQuestIds = useSetAtom(academyQuestIdsAtom);
  const { data, isError } = api.quests.specificQuests.useQuery(
    { level, questType: "starter" },
    { staleTime: ACADEMY_LESSONS_STALE_MS },
  );
  useEffect(() => {
    if (isError) setAcademyQuestIds(undefined);
    else if (data) setAcademyQuestIds(data.map((quest) => quest.id));
    else setAcademyQuestIds(null);
  }, [data, isError, setAcademyQuestIds]);
  return null;
};
