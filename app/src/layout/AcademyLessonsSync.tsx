"use client";

import { useSetAtom } from "jotai";
import { useEffect } from "react";
import { api } from "@/app/_trpc/client";
import { selectStoryUser } from "@/hooks/useStoryGuidance";
import { academyQuestIdsAtom } from "@/libs/academyLessons";
import { getStoryDockItem } from "@/libs/storyGuidance";
import { useUserDataSelector } from "@/utils/UserContext";

/**
 * Keeps the Academy's lesson list on hand while a story chapter looks ready, so the
 * village "New" marker, the dock and the logbook only send the player to the Academy
 * when it actually lists the chapter's next quest. A follow-up taken elsewhere (the
 * Battle Pyramid) or one the player cannot take is then not announced there.
 *
 * Writes `null` while mounted and pending (including before a chapter becomes ready)
 * so consumers never flash `chapterReady` or burn one-shot unlock effects on a loading
 * frame, and `undefined` on query error so consumers fail open. The layout shell owns
 * the pending hold across rank transitions and the fail-open reset on shell unmount.
 */
export const AcademyLessonsSync: React.FC = () => {
  const { data: user } = useUserDataSelector(selectStoryUser);
  const setAcademyQuestIds = useSetAtom(academyQuestIdsAtom);
  const isChapterReady = !!user && getStoryDockItem(user)?.kind === "chapterReady";
  useEffect(() => {
    if (!isChapterReady) setAcademyQuestIds(null);
  }, [isChapterReady, setAcademyQuestIds]);
  return isChapterReady ? <AcademyLessonsQuery level={user.level} /> : null;
};

/** Queries the Academy's starter list only while a chapter looks ready. */
const AcademyLessonsQuery: React.FC<{ level: number }> = ({ level }) => {
  const setAcademyQuestIds = useSetAtom(academyQuestIdsAtom);
  // Stays fresh until level changes, quest start/reward cache updates, or Academy mount.
  const { data, isError } = api.quests.specificQuests.useQuery(
    { level, questType: "starter" },
    { staleTime: Infinity, refetchOnWindowFocus: false, refetchOnReconnect: false },
  );
  useEffect(() => {
    if (isError) {
      setAcademyQuestIds(undefined);
    } else if (data) {
      const nextIds = data.map((quest) => quest.id);
      setAcademyQuestIds((current) =>
        Array.isArray(current) &&
        current.length === nextIds.length &&
        current.every((id, index) => id === nextIds[index])
          ? current
          : nextIds,
      );
    } else {
      setAcademyQuestIds(null);
    }
  }, [data, isError, setAcademyQuestIds]);
  return null;
};
