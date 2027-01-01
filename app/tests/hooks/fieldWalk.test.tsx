import { afterEach, expect, it, vi } from "bun:test";
import { cleanup, renderHook } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import { useFieldWalk } from "@/hooks/useFieldWalk";
import { getActiveObjectives } from "@/libs/quest";
import { type FieldRouteFor, fieldRoute } from "@/libs/quest/fieldJourney";
import type { SectorUser } from "@/libs/sector-map/world-types";
import { trackerQuest, trackerUser } from "../setup/quest";
import { sectorMap } from "../setup/sectorMap";
import { mockUserContextValue } from "../setup/userContext";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it.each([true, false])(
  "only joins the available NPC at a shared snapped pickup after passing it (%s)",
  (present) => {
    const map = sectorMap(8, 8);
    const journey = {
      label: "Reach the gate",
      via: { sector: 1, longitude: 7, latitude: 1, label: "Meet the scouts" },
    };
    const objective = {
      id: "scouts",
      task: "dialog",
      overworldPlacementId: "gate",
      journey,
    };
    const user = trackerUser(
      [
        trackerQuest("watch", [
          {
            ...objective,
            overworldPlacementId: "absent",
            journey: { ...journey, via: { ...journey.via, longitude: 8, latitude: 2 } },
          },
        ]),
        trackerQuest("bridge", [objective]),
      ],
      ["watch", "bridge"].map((id) => ({
        id,
        goals: [{ id: objective.id, done: false }],
      })),
      { longitude: 7, latitude: 1 },
    );
    mockUserContextValue({ data: user });
    Object.assign(vi.spyOn(client, "api" as never), {
      useUtils: () => ({
        profile: { getUser: { getData: () => ({ userData: user }) } },
      }),
    });
    const goals = getActiveObjectives(user, "map");
    const npc = {
      isNpc: true,
      npcPlacementId: "gate",
      sector: 1,
      longitude: 4,
      latitude: 6,
    } as SectorUser;
    const resolve: FieldRouteFor = (at, pending) =>
      fieldRoute(
        at,
        goals,
        user.userQuests,
        user.questData ?? [],
        [],
        undefined,
        pending,
      );
    const withNpc =
      (npcPlacementId: string): FieldRouteFor =>
      (at) =>
        fieldRoute(at, goals, user.userQuests, user.questData ?? [], [
          { ...npc, npcPlacementId },
        ]);
    const arrived = withNpc("gate");
    const key = `journey:${arrived(map)?.key}`;
    const absent = withNpc("absent")(map);
    expect(absent?.pickup).toEqual({ x: user.longitude, y: user.latitude });
    const absentKey = `journey:${absent?.key}`;
    sessionStorage.removeItem(key);
    sessionStorage.removeItem(absentKey);
    try {
      const view = renderHook(
        (loaded: boolean) =>
          useFieldWalk(loaded && present ? arrived : resolve, map, loaded, [], vi.fn()),
        { initialProps: false },
      );
      expect(view.result.current.walk).toBeUndefined();
      user.latitude = 4;
      view.rerender(false);
      expect(sessionStorage.getItem(key)).toBeNull();
      expect(sessionStorage.getItem(absentKey)).toBeNull();
      view.rerender(true);
      expect(sessionStorage.getItem(absentKey)).toBeNull();
      expect(sessionStorage.getItem(key)).toBe(present ? "1" : null);
      expect(view.result.current.walk?.label).toBe(present ? journey.label : undefined);
    } finally {
      sessionStorage.removeItem(key);
      sessionStorage.removeItem(absentKey);
    }
  },
);
