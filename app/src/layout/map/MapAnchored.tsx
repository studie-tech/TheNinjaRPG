"use client";

import { useEffect, useId, useLayoutEffect, useRef } from "react";
import {
  type AnchoredBox,
  anchoredRect,
  buildingEntrance,
  isOnCanvas,
  type MapAnchor,
  type MapAnchors,
} from "@/libs/mapAnchors";
import { cn } from "@/libs/shadui";

/**
 * A box kept over something on the map, `box` tiles in size and standing on its ground: a
 * glow on a tile, a lesson's target over a marker. Off the map it is not shown at all, so
 * whatever measures it finds nothing. Follows its anchor without rendering; put it inside
 * the map's positioned container.
 */
export const MapAnchored = ({
  anchors,
  anchor,
  box,
  id,
  className,
  shape,
  pin,
  onPlaced,
  children,
}: {
  anchors: MapAnchors;
  anchor: MapAnchor | null;
  box: AnchoredBox | "entrance";
  id?: string;
  className?: string;
  /** Marks the box as a map hex, so a tutorial spotlight on it rings the hex. */
  shape?: "hex";
  /**
   * A map pin standing on the hex, in tiles from its tip: a ring around the hex passes behind
   * it. A figure keeps its width down to its foot, where a pin narrows to a point.
   */
  pin?: { width: number; height: number; isFigure?: boolean };
  /** Runs after each move, for anything outside that measures the box. */
  onPlaced?: () => void;
  children?: React.ReactNode;
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const followId = useId();
  const onPlacedRef = useRef(onPlaced);
  useLayoutEffect(() => {
    onPlacedRef.current = onPlaced;
  });
  const anchorKey = anchor ? JSON.stringify(anchor) : "";
  const pinWidth = pin?.width;
  const pinHeight = pin?.height;
  const isFigure = !!pin?.isFigure;
  const entrance = box === "entrance";
  const { width, height, isOnTile } = entrance ? { width: 0, height: 0 } : box;
  useEffect(() => {
    const element = ref.current;
    const place = (point: Parameters<Parameters<MapAnchors["follow"]>[2]>[0]) => {
      if (!element) return;
      if (entrance) {
        const door = point && buildingEntrance(point);
        element.style.display = door ? "" : "none";
        if (!door) return;
        element.style.transform = `translate3d(${door.x}px, ${door.y}px, 0) translate(-50%, -50%)`;
        element.style.setProperty("--building-action-size", `${door.size}px`);
        element.style.setProperty("--building-touch-size", `${door.touch}px`);
        return;
      }
      const shown = !!point && isOnCanvas(point);
      element.style.display = shown ? "" : "none";
      if (shown) {
        const rect = anchoredRect(point, { width, height, isOnTile });
        element.style.left = `${rect.left}px`;
        element.style.top = `${rect.top}px`;
        element.style.width = `${rect.width}px`;
        element.style.height = `${rect.height}px`;
        // Tracks use the projected bounds. Only tutorial hexes need each corner as text.
        if (
          shape === "hex" &&
          isOnTile &&
          point.polygon &&
          rect.width > 0 &&
          rect.height > 0
        )
          element.dataset.spotlightPolygon = point.polygon
            .map(
              ({ x, y }) =>
                `${((x - rect.left) / rect.width).toFixed(4)},${((y - rect.top) / rect.height).toFixed(4)}`,
            )
            .join(" ");
        else delete element.dataset.spotlightPolygon;
        if (pinWidth && pinHeight) {
          const width = point.tile * pinWidth;
          const height = point.tile * pinHeight;
          element.dataset.spotlightPin = [
            (point.x - width / 2 - rect.left) / rect.width,
            (point.foot - height - rect.top) / rect.height,
            width / rect.width,
            height / rect.height,
          ]
            .map((share) => share.toFixed(3))
            .concat(isFigure ? ["figure"] : [])
            .join(",");
        } else delete element.dataset.spotlightPin;
      }
      onPlacedRef.current?.();
    };
    place(null);
    if (!anchorKey) return;
    return anchors.follow(followId, JSON.parse(anchorKey) as MapAnchor, place);
  }, [
    anchors,
    anchorKey,
    followId,
    entrance,
    width,
    height,
    isOnTile,
    shape,
    pinWidth,
    pinHeight,
    isFigure,
  ]);
  return (
    <div
      ref={ref}
      id={id}
      data-spotlight-shape={shape}
      data-map-hud={entrance ? "" : undefined}
      aria-hidden={children && !entrance ? "true" : undefined}
      className={cn("pointer-events-none absolute", className)}
      style={{ display: "none" }}
    >
      {children}
    </div>
  );
};
