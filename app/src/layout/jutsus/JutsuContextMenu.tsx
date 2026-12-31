"use client";

import type React from "react";
import {
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
} from "@/components/ui/context-menu";
import type { Jutsu, UserJutsuWithRelations } from "@/drizzle/schema";
import { canFavoriteJutsu, type useFavoriteJutsu } from "@/hooks/useFavoriteJutsu";
import type { JutsuLesson } from "@/hooks/useJutsuLesson";
import type { JutsuLoadoutControl } from "@/hooks/useJutsuLoadoutControl";
import type { JutsuTraining } from "@/hooks/useJutsuTraining";
import {
  type JutsuTrainingPlace,
  useJutsuTrainingOffer,
} from "@/hooks/useJutsuTrainingOffer";
import type { TileMenuLater } from "@/layout/items/ItemContextMenu";
import { getJutsuEquipState } from "@/layout/jutsus/JutsuEquipButton";
import { canReskinJutsu } from "@/libs/jutsu";
import type { JutsuRequirementFailure } from "@/libs/jutsuRequirements";
import { getTrainedJutsuLevel, type JutsuTrainingAccess } from "@/libs/jutsuTraining";
import { canGiveJutsuLevels } from "@/libs/jutsuTransfer";

/** One of the dialogs of the details, asked for from a menu. */
export type JutsuDetailsAction = "transfer" | "reskin" | "forget";

/**
 * The right-click entries of a jutsu, on its tile as in its slot. A dialog, such as that of a
 * transfer, opens over the details; which jutsu to replace is asked at the slots. It is
 * mounted only while its menu is open.
 */
export function JutsuMenuEntries({
  later,
  jutsu,
  userJutsu,
  lock,
  hasLoadout,
  isOpen,
  hotkey,
  loadout,
  training,
  access,
  trainingAccess,
  lesson,
  favorites,
  canChangePlace,
  onOpen,
  onArrange,
  onAskPlace,
  onSetKey,
  onAction,
}: JutsuMenuProps & { later: TileMenuLater }) {
  const { jutsuId } = userJutsu ?? { jutsuId: jutsu.id };
  const isBusy = loadout.isChanging;
  const offer = useJutsuTrainingOffer({
    jutsu,
    userJutsu,
    training,
    access,
    lesson,
    trainingAccess,
    isBusy,
  });
  // The menu of a window that only trains leaves out everything about the loadout.
  const equip =
    hasLoadout && userJutsu && getJutsuEquipState({ userJutsu, lock, loadout });
  const isEquippedHere = hasLoadout && !!userJutsu?.equipped;
  const isFavorite = !!favorites.favoriteJutsuIds?.includes(jutsuId);
  const level = userJutsu && getTrainedJutsuLevel(userJutsu, training.serverNow);
  const canReskin = !!userJutsu && !userJutsu.activeReskin && canReskinJutsu(jutsu);
  return (
    <>
      <ContextMenuLabel>
        {jutsu.name}
        {level !== undefined && (
          <span className="text-muted-foreground font-normal"> level {level}</span>
        )}
      </ContextMenuLabel>
      {!isOpen && (
        <ContextMenuItem
          onSelect={later((trigger) => {
            trigger?.focus();
            onOpen();
          })}
        >
          Show details
        </ContextMenuItem>
      )}
      {equip && (
        <ContextMenuItem
          disabled={!loadout.isReady || isBusy || equip.isBlocked}
          onSelect={
            equip.kind === "replace"
              ? later(() => onAskPlace())
              : later((trigger) => {
                  // From here it goes on with the jutsu to its new place.
                  trigger?.focus();
                  onArrange(equip.kind === "unequip" ? "remove" : "place");
                })
          }
        >
          {equip.kind === "replace" ? "Equip…" : equip.label}
          <Hint>{equip.detail}</Hint>
        </ContextMenuItem>
      )}
      {isEquippedHere && canChangePlace && (
        <ContextMenuItem disabled={isBusy} onSelect={later(() => onAskPlace())}>
          Change place…
        </ContextMenuItem>
      )}
      {isEquippedHere && (
        <ContextMenuItem
          onSelect={later((trigger) => {
            // The key dialog gives the focus back to where it stood.
            trigger?.focus();
            onSetKey();
          })}
        >
          {hotkey ? "Change battle key…" : "Set battle key…"}
          {hotkey && <Hint>{hotkey}</Hint>}
        </ContextMenuItem>
      )}
      {offer.isOffered && (
        <ContextMenuItem
          disabled={!offer.canStart}
          onSelect={later((trigger) => {
            // A learned jutsu leaves the list with its tile.
            trigger?.focus();
            void offer.start();
          })}
        >
          {offer.label}
          <Hint>
            {trainingAccess.deniedMessage
              ? "Not here"
              : offer.note
                ? "Queue not loaded"
                : offer.detail}
          </Hint>
        </ContextMenuItem>
      )}
      {canFavoriteJutsu(jutsu) && (
        <ContextMenuItem
          disabled={!favorites.favoriteJutsuIds || favorites.isSaving}
          onSelect={later((trigger) => {
            // The star can take the tile to another place in the list, or out of it.
            trigger?.focus();
            favorites.toggleFavorite(jutsuId);
          })}
        >
          {isFavorite ? "Remove favorite" : "Favorite"}
        </ContextMenuItem>
      )}
      {userJutsu && (
        <>
          <ContextMenuSeparator />
          {canGiveJutsuLevels(userJutsu) && (
            <ContextMenuItem
              disabled={isBusy}
              onSelect={later(() => onAction("transfer"))}
            >
              Transfer levels…
            </ContextMenuItem>
          )}
          {canReskin && (
            <ContextMenuItem
              disabled={isBusy}
              onSelect={later(() => onAction("reskin"))}
            >
              Reskin…
            </ContextMenuItem>
          )}
          <ContextMenuItem
            variant="destructive"
            disabled={isBusy}
            onSelect={later(() => onAction("forget"))}
          >
            Forget…
          </ContextMenuItem>
        </>
      )}
    </>
  );
}

/** What an entry does or why it cannot, in small at its end. */
function Hint({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-muted-foreground ml-auto pl-[14px] text-xs tabular-nums">
      {children}
    </span>
  );
}

/** The entries of a jutsu's menu, for a tile or slot to show around itself. */
export type JutsuMenu = (later: TileMenuLater) => React.ReactNode;

interface JutsuMenuProps {
  jutsu: Jutsu;
  /** The owned one; undefined while it is not learned. */
  userJutsu: UserJutsuWithRelations | undefined;
  lock: JutsuRequirementFailure | undefined;
  /** Whether it can be equipped here. */
  hasLoadout: boolean;
  /** Its details are shown already. */
  isOpen: boolean;
  /** Its battle key as shown. */
  hotkey: string | undefined;
  loadout: JutsuLoadoutControl;
  training: JutsuTraining;
  access: JutsuTrainingAccess | undefined;
  trainingAccess: JutsuTrainingPlace;
  lesson: JutsuLesson;
  favorites: Pick<
    ReturnType<typeof useFavoriteJutsu>,
    "favoriteJutsuIds" | "toggleFavorite" | "isSaving"
  >;
  /** There is another place to move to. */
  canChangePlace: boolean;
  onOpen: () => void;
  /** Equips it in a free place, or takes it out of the loadout. */
  onArrange: (type: "place" | "remove") => void;
  /** Asks at the slots which place it takes. */
  onAskPlace: () => void;
  onSetKey: () => void;
  onAction: (action: JutsuDetailsAction) => void;
}
