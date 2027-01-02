"use client";

import { createContext, type ReactNode } from "react";
import AvatarImage from "@/layout/Avatar";
import { calculatePercent } from "@/utils/math";

/** Only the world host supplies a profile. Standalone games have no account session. */
export const MinigamePlayerContext = createContext<ArenaPlayer | null>(null);

/** Sector portrait and name with the resources of the active encounter. */
export function ArenaStatus({
  player,
  level: levelOverride,
  extra,
  children,
}: {
  player: ArenaPlayer;
  level?: number;
  extra?: ReactNode;
  children: ReactNode;
}) {
  const level = levelOverride ?? player.level;
  return (
    <span className="arena-status">
      <span className="player-status-avatar">
        <AvatarImage
          href={player.avatar}
          alt=""
          size={48}
          className="player-status-portrait"
        />
        <span className="player-status-level" title={`Level ${level}`}>
          <span className="sr-only">Level </span>
          {level}
        </span>
      </span>
      <span className="arena-vitals">
        <span className="player-status-identity">
          <span className="player-status-name" title={player.username}>
            {player.username}
          </span>
          {extra}
        </span>
        {children}
      </span>
    </span>
  );
}

/** Use the sector's thin tracks without running profile regeneration during play. */
export function ArenaMeter({
  label,
  value,
  max,
  color,
  readout,
}: {
  label: string;
  value: number;
  max: number;
  color: string;
  readout?: string;
}) {
  const amount = readout ?? `${Math.round(value)} / ${max}`;
  return (
    <span
      className="arena-meter"
      role="progressbar"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuetext={amount}
      title={`${label}: ${amount}`}
    >
      <span className="player-status-meter-track">
        <span className={color} style={{ width: `${calculatePercent(value, max)}%` }} />
      </span>
      {readout && <span className="arena-readout">{readout}</span>}
    </span>
  );
}

type ArenaPlayer = { username: string; avatar: string | null; level: number };
