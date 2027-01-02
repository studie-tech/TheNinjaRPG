"use client";

import { useId } from "react";
import type { HomeType } from "@/drizzle/constants";
import type { HomeRoom, HomeRoomId } from "@/libs/homeProperty";
import { HOME_ART_PLANS } from "@/libs/homeRoomGeometry";
import { type HomeWalkRect, homeFigureScale } from "@/libs/homeWalk";

/** The rooms while decorating: each can be picked, and the open one shows its floor squares. */
export const HomeFloors = ({
  homeType,
  rooms,
  activeRoom,
  isDisabled,
  grounds,
  selectedId,
  isCarrying,
  onOpen,
}: {
  homeType: HomeType;
  rooms: HomeRoom[];
  activeRoom: HomeRoomId;
  isDisabled: boolean;
  /** The ground under each placed piece, in percent of the painting. */
  grounds: { id: string; rect: HomeWalkRect }[];
  selectedId: string | null;
  isCarrying: boolean;
  onOpen: (room: HomeRoomId, event: React.MouseEvent) => void;
}) => {
  // Keep SVG clip paths unique across rendered scene instances.
  const clipId = useId();
  const { size, aspectRatio } = HOME_ART_PLANS[homeType];
  const unit = size / 100;
  const step = GRID_STEP * homeFigureScale(homeType);
  return (
    <>
      {/* Full-art targets include measured wings outside the saved room frames. */}
      {rooms.map((room) => (
        <button
          key={room.id}
          type="button"
          data-home-room={room.id}
          aria-label={`Decorate ${room.name}`}
          aria-pressed={activeRoom === room.id}
          disabled={isDisabled}
          className="absolute cursor-grab focus-visible:bg-amber-200/20 active:cursor-grabbing"
          style={{
            left: room.isYard ? `${room.x}%` : 0,
            top: room.isYard ? `${room.y}%` : 0,
            width: `${room.isYard ? room.width : size}%`,
            height: `${room.isYard ? room.height : size}%`,
            clipPath: room.isYard ? undefined : `url(#${clipId}-${room.id})`,
          }}
          onClick={(event) => onOpen(room.id, event)}
        >
          {!room.isYard && (
            <svg aria-hidden className="absolute h-0 w-0">
              <defs>
                <clipPath id={`${clipId}-${room.id}`} clipPathUnits="objectBoundingBox">
                  {room.interior.map((polygon, index) => (
                    <polygon key={index} points={pointsOf(room, polygon, size)} />
                  ))}
                </clipPath>
              </defs>
            </svg>
          )}
        </button>
      ))}
      <svg
        aria-hidden
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="pointer-events-none absolute"
        style={{ width: `${size}%`, height: `${size}%`, zIndex: 1 }}
      >
        <defs>
          <pattern
            id={`${clipId}-grid`}
            width={step}
            height={step * aspectRatio * 0.8}
            patternUnits="userSpaceOnUse"
          >
            <path
              d={`M${step} 0H0V${step * 2}`}
              fill="none"
              stroke="#fff7d6"
              strokeOpacity={0.55}
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
          </pattern>
        </defs>
        {rooms
          .filter(({ id }) => id === activeRoom)
          .flatMap((room) =>
            [...room.interior, ...(room.isYard ? [room.outdoor] : [])].map(
              (polygon, index) => {
                const points = pointsOf(room, polygon, unit);
                return (
                  <g key={index}>
                    <polygon
                      points={points}
                      fill={`url(#${clipId}-grid)`}
                      opacity={isCarrying ? 1 : 0.45}
                    />
                    <polygon
                      points={points}
                      fill="#fde68a"
                      fillOpacity={0.08}
                      stroke="#fcd34d"
                      strokeWidth={2}
                      strokeDasharray="7 5"
                      vectorEffect="non-scaling-stroke"
                    />
                  </g>
                );
              },
            ),
          )}
        {grounds
          .filter(({ id }) => id === selectedId || isCarrying)
          .map(({ id, rect }) => (
            <rect
              key={id}
              {...rect}
              fill={id === selectedId ? "#fbbf24" : "#ef4444"}
              fillOpacity={id === selectedId ? 0.45 : 0.22}
            />
          ))}
      </svg>
    </>
  );
};

/** A room's contour as SVG points, divided from the property's coordinates into its own. */
const pointsOf = (room: HomeRoom, polygon: HomeRoom["outdoor"], unit: number) =>
  polygon
    .map(
      ({ x, y }) =>
        `${(room.x + (x * room.width) / 100) / unit},${(room.y + (y * room.height) / 100) / unit}`,
    )
    .join(" ");

/** Width of a floor square, in percent of the painting. */
const GRID_STEP = 1.6;
