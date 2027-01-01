"use client";

import type { Ref } from "react";
import type { Jutsu, UserJutsuWithRelations } from "@/drizzle/schema";
import type { JutsuMenu } from "@/layout/jutsus/JutsuContextMenu";
import { JutsuEmptyList, NoJutsuMatches } from "@/layout/jutsus/JutsuEmptyList";
import { JutsuList } from "@/layout/jutsus/JutsuList";
import { JutsuTile } from "@/layout/jutsus/JutsuTile";
import type { JutsuLocks } from "@/libs/jutsuRequirements";
import { getFoldedSectionKey, type JutsuSection } from "@/libs/jutsuSections";
import { getTrainedJutsuLevel } from "@/libs/jutsuTraining";

/** The player's jutsu for the loadout; those that cannot be used now are folded away. */
export function JutsuOwnedList({
  ref,
  sections,
  notice,
  isUpdating,
  serverNow,
  locks,
  favoriteJutsuIds,
  openId,
  onOpen,
  menuOf,
  isUnusableShown,
  onUnusableToggle,
  hasEquippedMatch,
  onClear,
}: {
  ref: Ref<HTMLElement>;
  sections: JutsuSection<UserJutsuWithRelations>[];
  /** Stands in place of the list: a failed read, nothing owned, or that it is being read. */
  notice: React.ReactNode;
  isUpdating: boolean;
  serverNow: number;
  locks: JutsuLocks;
  favoriteJutsuIds: ReadonlySet<string>;
  openId: string | null;
  onOpen: (jutsuId: string) => void;
  /** The entries of a jutsu's right-click menu. */
  menuOf: (jutsu: Jutsu, userJutsu?: UserJutsuWithRelations) => JutsuMenu;
  /** The jutsu that cannot be used now are unfolded. */
  isUnusableShown: boolean;
  onUnusableToggle: () => void;
  /** Nothing narrows the list, which then leaves equipped jutsu to the bar. */
  hasEquippedMatch: boolean;
  onClear: () => void;
}) {
  const foldedKey = getFoldedSectionKey(sections);
  return (
    <JutsuList
      ref={ref}
      sections={notice ? [] : sections}
      fold={
        foldedKey && {
          key: foldedKey,
          isOpen: isUnusableShown,
          onToggle: onUnusableToggle,
        }
      }
      isUpdating={isUpdating}
      renderTile={(row) => (
        <JutsuTile
          jutsu={row.jutsu}
          owned={{ ...row, level: getTrainedJutsuLevel(row, serverNow) }}
          lock={locks.get(row.jutsuId)}
          isFavorite={favoriteJutsuIds.has(row.jutsuId)}
          isOpen={openId === row.jutsuId}
          onOpen={onOpen}
          menu={menuOf(row.jutsu, row)}
        />
      )}
    >
      {notice ??
        (sections.length > 0 ? null : hasEquippedMatch ? (
          <JutsuEmptyList>
            All of these are equipped. They are in your loadout below.
          </JutsuEmptyList>
        ) : (
          <NoJutsuMatches onClear={onClear} />
        ))}
    </JutsuList>
  );
}
