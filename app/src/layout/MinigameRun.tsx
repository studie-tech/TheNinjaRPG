"use client";

import { useSetAtom } from "jotai";
import { DoorOpen } from "lucide-react";
import { useContext, useLayoutEffect } from "react";
import { WorldStageContext } from "@/hooks/useWorldStage";
import { MinigamePlayerContext } from "@/layout/ArenaStatus";
import ContentBox, { type ContentBoxProps } from "@/layout/ContentBox";
import { embeddedMinigameAtom } from "@/libs/activityDock";
import { useUserDataSelector } from "@/utils/UserContext";

/** Keep the game heading for screen readers and the guarded exit within reach during play. */
export function MinigameRun({
  title,
  subtitle,
  onBack,
  backDisabled,
  children,
}: Pick<
  ContentBoxProps,
  "title" | "subtitle" | "onBack" | "backDisabled" | "children"
>) {
  const world = useContext(WorldStageContext);
  const setEmbedded = useSetAtom(embeddedMinigameAtom);
  useLayoutEffect(() => {
    if (world) return;
    setEmbedded(true);
    return () => setEmbedded(false);
  }, [setEmbedded, world]);
  const { data: player } = useUserDataSelector(({ username, avatar, level }) => ({
    username,
    avatar,
    level,
  }));
  const label = `Leave ${title}`;
  return (
    <ContentBox
      className="minigame-run"
      title={title}
      subtitle={subtitle}
      padding={false}
      hideTitle={!!world}
      defaultBackHref={world ? undefined : "/minigames"}
      onBack={onBack}
      headerStartContent={
        world && (
          <button
            type="button"
            className="scene-exit grid place-items-center disabled:cursor-wait disabled:opacity-60"
            data-content-box-back
            title={label}
            aria-label={label}
            disabled={backDisabled}
            aria-busy={backDisabled}
            onClick={onBack}
          >
            <DoorOpen aria-hidden />
          </button>
        )
      }
    >
      <MinigamePlayerContext value={world && player ? player : null}>
        {children}
      </MinigamePlayerContext>
    </ContentBox>
  );
}
