"use client";

import { CircleFadingArrowUp } from "lucide-react";
import { JUTSU_LEVEL_CAP } from "@/drizzle/constants";
import type { Jutsu, UserJutsuWithRelations } from "@/drizzle/schema";
import type { JutsuActions } from "@/hooks/useJutsuActions";
import Confirm from "@/layout/Confirm";
import { CardActionButton } from "@/layout/items/CardAction";
import {
  EVOLUTION_STAT_FIELDS,
  meetsEvolutionStatRequirements,
} from "@/libs/evolution";
import { getJutsuMaxLevel } from "@/libs/jutsuProgression";
import { jutsuRequirementWarning } from "@/libs/jutsuRequirements";
import { showUserRank } from "@/libs/profile";
import type { UserWithRelations } from "@/routers/profile";

/** Turns the opened jutsu into one of its evolutions, with what that asks for. */
export function JutsuEvolveDialog({
  userJutsu,
  level,
  evolution,
  userData,
  evolve,
  isDisabled,
}: {
  userJutsu: UserJutsuWithRelations;
  /** The level reached, without one still in training. */
  level: number;
  evolution: Jutsu;
  userData: NonNullable<UserWithRelations>;
  evolve: JutsuActions["evolve"];
  isDisabled: boolean;
}) {
  // Evolution ignores the weapon and skill use gates, like evolveJutsu.
  const warning =
    jutsuRequirementWarning(evolution, userData, undefined, undefined, true) ||
    (meetsEvolutionStatRequirements(evolution, userData)
      ? ""
      : "You do not meet the stat requirements for this evolution.");
  const neededLevel = getJutsuMaxLevel(userJutsu.jutsu);
  const canEvolve = level >= neededLevel && !warning;
  return (
    <Confirm
      title={`Evolve to ${evolution.name}`}
      confirmDisabled={!canEvolve}
      triggerLabel={`Evolve to ${evolution.name}`}
      triggerAsChild
      disabled={isDisabled}
      button={
        <CardActionButton
          icon={CircleFadingArrowUp}
          label="Evolve"
          hoverText={`Evolve to ${evolution.name}`}
          // For the mouse alone: the focus comes back here after the question, when what
          // came of it is told just above.
          onFocus={(event) => event.preventDefault()}
        />
      }
      isLoading={evolve.isPending}
      onAccept={(event) => {
        event.preventDefault();
        if (!canEvolve) return;
        evolve.mutate({ userJutsuId: userJutsu.id, evolutionJutsuId: evolution.id });
      }}
    >
      <p>
        Evolve <b>{userJutsu.jutsu.name}</b> into <b>{evolution.name}</b>?
      </p>
      <p className="text-muted-foreground mt-2 text-sm">
        This will replace your current jutsu. The evolved jutsu starts at level 1, can
        be trained to level {JUTSU_LEVEL_CAP} in the Training Grounds, and reaches level{" "}
        {getJutsuMaxLevel(evolution)} through combat.
      </p>
      {level < neededLevel && (
        <p className="text-destructive text-sm">
          Required Jutsu Level: <b>{neededLevel}</b> (current: {level})
        </p>
      )}
      {evolution.requiredRank && (
        <p className="text-sm">
          Required Rank:{" "}
          <b>
            {showUserRank({
              rank: evolution.requiredRank,
              isOutlaw: userData.isOutlaw,
            })}
          </b>
        </p>
      )}
      {evolution.requiredLevel > 1 && (
        <p className="text-sm">
          Required Level: <b>{evolution.requiredLevel}</b>
        </p>
      )}
      {EVOLUTION_STAT_FIELDS.filter(({ id }) => evolution[id] != null).map(
        ({ id, label }) => (
          <p key={id} className="text-sm">
            Required {label}: <b>{evolution[id]?.toLocaleString("en-US")}</b>
          </p>
        ),
      )}
      {warning && <p className="text-destructive text-sm">{warning}</p>}
    </Confirm>
  );
}
