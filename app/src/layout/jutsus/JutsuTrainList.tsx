"use client";

import type { Ref } from "react";
import { JUTSU_LEVEL_CAP } from "@/drizzle/constants";
import type { Jutsu, UserJutsuWithRelations } from "@/drizzle/schema";
import type { JutsuTraining } from "@/hooks/useJutsuTraining";
import type { JutsuMenu } from "@/layout/jutsus/JutsuContextMenu";
import { JutsuEmptyList, NoJutsuMatches } from "@/layout/jutsus/JutsuEmptyList";
import { JutsuList } from "@/layout/jutsus/JutsuList";
import { JutsuTile } from "@/layout/jutsus/JutsuTile";
import { getJutsuTrainingSign, type JutsuSection } from "@/libs/jutsuSections";
import { getPlannedJutsuLevel, getTrainedJutsuLevel } from "@/libs/jutsuTraining";
import { calcJutsuTrainTime } from "@/libs/train";
import type { UserWithRelations } from "@/routers/profile";
import { formatMinutes } from "@/utils/time";

/** The player's jutsu that can still be trained, each with the time of its next level. */
export function JutsuTrainList({
  ref,
  lead,
  sections,
  notice,
  isUpdating,
  training,
  userData,
  favoriteJutsuIds,
  openId,
  onOpen,
  menuOf,
  isNarrowed,
  onClear,
  lessonJutsuId,
}: {
  ref: Ref<HTMLElement>;
  /** The queue, where it scrolls with the jutsu. */
  lead: React.ReactNode;
  sections: JutsuSection<UserJutsuWithRelations>[];
  /** Stands in place of the list: a failed read, nothing owned, or that it is being read. */
  notice: React.ReactNode;
  isUpdating: boolean;
  training: JutsuTraining;
  userData: NonNullable<UserWithRelations>;
  favoriteJutsuIds: ReadonlySet<string>;
  openId: string | null;
  onOpen: (jutsuId: string) => void;
  /** The entries of a jutsu's right-click menu. */
  menuOf: (jutsu: Jutsu, userJutsu?: UserJutsuWithRelations) => JutsuMenu;
  /** Category, name or filters leave jutsu out. */
  isNarrowed: boolean;
  onClear: () => void;
  /** The jutsu a lesson asks for. */
  lessonJutsuId: string | undefined;
}) {
  const { serverNow, waiting } = training;
  const now = new Date(serverNow);
  return (
    <JutsuList
      ref={ref}
      lead={lead}
      sections={notice ? [] : sections}
      isUpdating={isUpdating}
      renderTile={(row) => {
        const { jutsuId, jutsu } = row;
        const next = getPlannedJutsuLevel(jutsuId, row.level, waiting);
        return (
          <JutsuTile
            jutsu={jutsu}
            owned={{ ...row, level: getTrainedJutsuLevel(row, serverNow) }}
            trainTime={formatMinutes(calcJutsuTrainTime(jutsu, next, userData, now))}
            trainingNote={getTrainingNote(jutsuId, training)}
            // The headings of the other groups say it for all of theirs.
            sign={row.equipped ? getJutsuTrainingSign(jutsu) : undefined}
            isFavorite={favoriteJutsuIds.has(jutsuId)}
            isMarked={jutsuId === lessonJutsuId}
            isOpen={openId === jutsuId}
            onOpen={onOpen}
            menu={menuOf(jutsu, row)}
          />
        );
      }}
    >
      {notice ??
        (sections.length > 0 ? null : isNarrowed ? (
          <NoJutsuMatches onClear={onClear} />
        ) : (
          <JutsuEmptyList>
            None of your jutsu can be trained further now. Battles take them beyond
            level {JUTSU_LEVEL_CAP}.
          </JutsuEmptyList>
        ))}
    </JutsuList>
  );
}

/** That a jutsu trains or waits to, for the name of its tile. */
export const getTrainingNote = (
  jutsuId: string,
  { running, waiting }: Pick<JutsuTraining, "running" | "waiting">,
) => {
  if (running?.jutsuId === jutsuId) return `in training to level ${running.level}`;
  const job = waiting.find((entry) => entry.jutsuId === jutsuId);
  return job && `waiting for level ${job.level}`;
};
