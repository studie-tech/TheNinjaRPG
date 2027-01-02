"use client";

import {
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { DialogueVoice } from "@/layout/DialogueVoice";
import { SpeechBubble } from "@/layout/map/SpeechBubble";
import { reserveToastSpace } from "@/layout/tutorial/Spotlight";
import { MeetingDialog, TravelSurfaceContext } from "@/layout/VillageMeeting";
import {
  type AnchoredBox,
  anchoredRect,
  type MapAnchor,
  type MapAnchorPoint,
  type MapAnchors,
} from "@/libs/mapAnchors";
import {
  type MapSpeechLine,
  placeSpeech,
  type SpeechObstacle,
  type SpeechPlacement,
  type SpeechRect,
  type SpeechSide,
  speakerRect,
} from "@/libs/mapSpeech";
import { dialogueText } from "@/utils/nodeText";

/** Marks one of the map's own panels, which speech bubbles keep clear of. */
export const MAP_HUD_ATTRIBUTE = "data-map-hud";

/** The waypoint names the destination. Keep Lemu’s reason readable above the
 * movement controls without requiring a response or taking focus from the walk. */
export function WalkingCaption({
  lessonId,
  line,
}: {
  lessonId: string;
  line: ReactNode;
}) {
  const text = dialogueText(line);
  if (!text) return null;
  return (
    <p
      ref={reserveToastSpace}
      role="status"
      data-map-hud="subtitle"
      className="pointer-events-none absolute top-[calc(var(--sector-header-height)+4rem)] left-1/2 z-10 w-max max-w-[min(90%,34rem)] -translate-x-1/2 rounded-lg bg-slate-950/85 px-4 py-2 text-center text-base text-white shadow-lg min-[1001px]:top-20"
    >
      <DialogueVoice layer="lesson" lessonId={lessonId} line={text} delayMs={300} />
      <strong className="mr-2 text-[#ffd28c]">Lemu</strong> {text}
    </p>
  );
}

/**
 * Everything characters on a map are saying, as bubbles that follow them. Bubbles stay whole
 * on the map and clear of its panels (elements with `data-map-hud` in the same
 * `data-map-root`), of the things in `avoid`, and of each other. Put it inside the map's
 * positioned container.
 */
export const MapSpeech = ({
  anchors,
  lines,
  avoid = NOTHING,
  subtitles = false,
  onPlaced,
}: {
  /** Keep dialogue readable when speakers run out of frame during a cinematic. */
  subtitles?: boolean;
  anchors: MapAnchors;
  lines: readonly MapSpeechLine[];
  /** Characters and tiles a bubble should leave in view, with any box marked over them. */
  avoid?: readonly SpeechAvoid[];
  /** Runs after a bubble moves, for anything outside that measures the controls in it. */
  onPlaced?: () => void;
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const avoided = useRef(new Map<string, SpeechRect>());
  const placed = useRef(new Map<string, SpeechRect>());
  const [replacers] = useState(() => new Map<string, () => void>());
  const layerId = useId();
  const avoidKey = subtitles || !lines.length ? undefined : JSON.stringify(avoid);
  useEffect(() => {
    if (!avoidKey) return;
    const rects = avoided.current;
    const cleanups = (JSON.parse(avoidKey) as SpeechAvoid[]).map((subject, index) => {
      const id = `${layerId}avoid${index}`;
      const stop = anchors.follow(id, subject.anchor, (point) => {
        if (point) {
          const rect = subject.box
            ? anchoredRect(point, subject.box)
            : speakerRect(point);
          // A quest's walk tile and the image above it are both tap targets.
          const top =
            subject.anchor.kind === "objective" && subject.box?.isOnTile
              ? Math.min(rect.top, point.top)
              : rect.top;
          rects.set(id, {
            ...rect,
            top,
            height: rect.height + (rect.top - top) + (subject.clearanceBelow ?? 0),
          });
        } else rects.delete(id);
        // A bubble at rest makes way for what comes to stand under it.
        for (const placeAgain of replacers.values()) placeAgain();
      });
      return () => {
        stop();
        rects.delete(id);
      };
    });
    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  }, [anchors, avoidKey, layerId, replacers]);

  /** What a line's bubble should not cover, in the layer's own pixels. */
  const obstaclesFor = (lineId: string): SpeechObstacle[] => {
    const layer = ref.current;
    const origin = layer?.getBoundingClientRect();
    const onLayer = (element: Element): SpeechRect => {
      const rect = element.getBoundingClientRect();
      return {
        left: rect.left - (origin?.left ?? 0),
        top: rect.top - (origin?.top ?? 0),
        width: rect.width,
        height: rect.height,
      };
    };
    const panels =
      // The world status, menu and dock are siblings of the sector viewport.
      (
        layer?.closest(".sector-game-map") ??
        layer?.closest("[data-map-root]") ??
        layer?.parentElement
      )?.querySelectorAll<HTMLElement>(`[${MAP_HUD_ATTRIBUTE}]`) ?? [];
    // The Activity dock floats over the map on a short screen and would hide the words.
    const dock = document.querySelector("[data-activity-dock]");
    return [
      ...Array.from(
        panels,
        (panel): SpeechObstacle => ({
          ...onLayer(panel),
          kind: panel.closest("[data-map-root]") ? "panel" : "hud",
        }),
      ),
      ...(dock ? [{ ...onLayer(dock), kind: "speech" as const }] : []),
      ...[...avoided.current.values()].map((rect) => ({
        ...rect,
        kind: "subject" as const,
      })),
      ...[...placed.current].flatMap(([id, rect]) =>
        id === lineId ? [] : [{ ...rect, kind: "speech" as const }],
      ),
    ];
  };

  return (
    <div
      ref={ref}
      data-map-speech=""
      // Over the map's panels, which a bubble without room elsewhere covers.
      className="pointer-events-none absolute inset-0 z-[25] overflow-hidden"
    >
      {lines.map((line) => (
        <DialogueVoice
          key={line.id}
          line={line.text}
          layer={line.isAnimalCall ? "call" : "scene"}
          sequence={line.voiceSequence}
        />
      ))}
      {subtitles ? (
        <div
          aria-live="polite"
          className="absolute inset-x-4 bottom-12 flex flex-col items-center gap-1"
        >
          {lines.map((line) => (
            <p
              key={line.id}
              className="rounded-md bg-slate-950/85 px-4 py-2 text-center font-medium text-base text-white shadow-lg sm:text-lg"
            >
              {line.speaker && (
                <strong className="mr-2 text-[#ffd28c]">{line.speaker}</strong>
              )}
              {line.text}
            </p>
          ))}
        </div>
      ) : (
        lines.map((line) => (
          <SpokenLine
            key={line.id}
            line={line}
            anchors={anchors}
            followId={`${layerId}${line.id}`}
            obstaclesFor={obstaclesFor}
            replacers={replacers}
            onPlaced={(rect) => {
              if (rect) placed.current.set(line.id, rect);
              else placed.current.delete(line.id);
              onPlaced?.();
            }}
          />
        ))
      )}
    </div>
  );
};

/** One line's bubble, which takes the side of its speaker with the most room. */
const SpokenLine = ({
  line,
  anchors,
  followId,
  obstaclesFor,
  replacers,
  onPlaced,
}: {
  line: MapSpeechLine;
  anchors: MapAnchors;
  followId: string;
  obstaclesFor: (lineId: string) => SpeechObstacle[];
  /** Where the bubble leaves its way to be placed again when its obstacles move. */
  replacers: Map<string, () => void>;
  onPlaced: (rect: SpeechRect | null) => void;
}) => {
  const ref = useRef<HTMLDivElement>(null);
  // Where the bubble and its tail go is written to the element in the frame that moves it.
  const [isPlaced, setPlaced] = useState(false);
  const sideRef = useRef<SpeechSide>(undefined);
  const callbacks = useRef({ obstaclesFor, onPlaced });
  useEffect(() => {
    callbacks.current = { obstaclesFor, onPlaced };
  });
  const anchorKey = JSON.stringify(line.anchor);
  const lineId = line.id;
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let last: MapAnchorPoint | null = null;
    const write = ({ side, left, top, tail }: SpeechPlacement) => {
      element.dataset.speechSide = side;
      element.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
      element.style.setProperty("--speech-tail", `${Math.round(tail)}px`);
    };
    const place = (point: MapAnchorPoint | null) => {
      last = point;
      element.style.visibility = point ? "" : "hidden";
      if (!point) {
        callbacks.current.onPlaced(null);
        return;
      }
      const size = { width: element.offsetWidth, height: element.offsetHeight };
      const placement = placeSpeech({
        point,
        size,
        obstacles: callbacks.current.obstaclesFor(lineId),
        previous: sideRef.current,
      });
      write(placement);
      sideRef.current = placement.side;
      setPlaced(true);
      callbacks.current.onPlaced({ left: placement.left, top: placement.top, ...size });
    };
    place(null);
    const stop = anchors.follow(followId, JSON.parse(anchorKey) as MapAnchor, place);
    // A line whose words change, or a wider map, gives the bubble another size.
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(() => place(last));
    observer?.observe(element);
    replacers.set(lineId, () => place(last));
    return () => {
      stop();
      replacers.delete(lineId);
      observer?.disconnect();
      callbacks.current.onPlaced(null);
    };
  }, [anchors, anchorKey, followId, lineId, replacers]);
  return (
    <div
      ref={ref}
      role="status"
      data-map-speech-line={line.id}
      className="group/speech absolute top-0 left-0 max-w-[min(22rem,75%)]"
      style={{ visibility: "hidden" }}
    >
      {/* The pop plays on the inner box, since the outer one is moved with its speaker. */}
      <div
        className={
          isPlaced ? "animate-speech-pop motion-reduce:animate-none" : undefined
        }
      >
        <SpeechBubble speaker={line.speaker} tone={line.tone} footer={line.footer}>
          {line.text}
        </SpeechBubble>
      </div>
    </div>
  );
};

/** Something a bubble leaves in view: an anchor, and the box a lesson marks over it. */
export type SpeechAvoid = {
  anchor: MapAnchor;
  box?: AnchoredBox;
  /** Space for guidance or a control extending beneath the target, in CSS pixels. */
  clearanceBelow?: number;
};

const NOTHING: readonly SpeechAvoid[] = [];

/** A live speaker and their replies share the same safe area in missions and lessons. */
export function ConversationPanel({
  label,
  title,
  name,
  voiceSequence,
  line,
  turn,
  details,
  replies,
  onClose,
}: {
  onClose?: () => void;
  turn?: string;
  label: string;
  title: ReactNode;
  name: ReactNode;
  voiceSequence?: string;
  line: ReactNode;
  details?: ReactNode;
  replies: ReactNode;
}) {
  const surface = useContext(TravelSurfaceContext);
  // Radix mounts portal content after its parent. Return the surface before detaching the slot.
  const borrowSurface = useCallback(
    (slot: HTMLDivElement | null) => {
      const home = surface?.parentElement;
      if (!surface || !home || !slot) return;
      slot.append(surface);
      return () => {
        home.append(surface);
      };
    },
    [surface],
  );
  const panel = useRef<HTMLDivElement>(null);
  const turnKey = turn ?? (typeof line === "string" ? line : undefined);
  // Reveal the next line without remounting the focused reply or scrolling the map.
  useLayoutEffect(() => {
    if (panel.current) panel.current.scrollTop = 0;
  }, [turnKey]);
  const panelContent = (
    <section
      data-map-hud=""
      data-mission-scene=""
      aria-label={label}
      className="absolute inset-0 z-30 flex flex-col justify-end bg-linear-to-t from-[#030811]/95 via-[#040812]/10 to-transparent text-amber-50"
    >
      <div
        ref={panel}
        className="mx-auto grid max-h-[60%] w-full max-w-[940px] items-end gap-3 overflow-y-auto px-5 pb-7 sm:grid-cols-[1.4fr_1fr] sm:gap-10 sm:px-10 sm:pb-12"
      >
        {/* A tall reply list can push a short greeting below the two-column viewport. */}
        <div
          aria-live="polite"
          className="text-shadow-black text-shadow-lg sm:sticky sm:bottom-0"
        >
          <p className="text-[11px] font-bold tracking-[.12em] text-amber-200 uppercase sm:tracking-[.2em]">
            {title}
          </p>
          <h2 className="my-1 font-serif text-3xl font-bold text-white">{name}</h2>
          <DialogueVoice line={line} sequence={voiceSequence} />
          <p className="text-[clamp(15px,1.4vw,19px)] leading-snug font-medium">
            {line}
          </p>
          {details}
        </div>
        <div className="flex min-w-0 flex-col gap-2 text-[16px] font-semibold">
          {replies}
        </div>
      </div>
    </section>
  );
  if (!surface || !onClose) return panelContent;
  return (
    <MeetingDialog title={label} onClose={onClose}>
      <div
        data-travel-viewport=""
        className="conversation-surface h-full"
        ref={borrowSurface}
      />
      {panelContent}
    </MeetingDialog>
  );
}

/** The Travel page can leave the map’s mission prompt and replies below the fold. */
export function revealConversation(control: HTMLElement | null) {
  control?.scrollIntoView({ block: "nearest" });
}
