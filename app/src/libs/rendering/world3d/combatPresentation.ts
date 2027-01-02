import { NUMBER_FONT_FAMILY } from "@/libs/rendering/combatFeedbackStyle";
import {
  type CombatAnnouncement,
  STRIKE_ANNOUNCEMENT_LIFE_MS,
} from "@/libs/rendering/combatPresentation";

/** Camera-independent public action ribbons share the battle clock without another renderer or texture upload. */
export const createWorldCombatPresentation = (overlay: HTMLElement) => {
  const ribbon = document.createElement("div"),
    title = document.createElement("div"),
    detail = document.createElement("div"),
    context = document.createElement("div"),
    knockout = document.createElement("div");
  ribbon.dataset.combatAnnouncement = "";
  ribbon.style.cssText =
    "position:absolute;display:none;box-sizing:border-box;padding:8px 15px 10px;color:#fff4dc;background:#101825e6;border-top:2px solid;border-left:4px solid;overflow:hidden;font-family:Arial,sans-serif;pointer-events:none";
  title.style.cssText =
    "font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap";
  detail.style.cssText =
    "font-weight:900;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow-wrap:anywhere";
  context.style.cssText =
    "margin-top:6px;color:#cbd5e1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap";
  knockout.style.cssText =
    "position:absolute;display:none;left:50%;top:43%;color:#fff4dc;font-weight:900;font-style:italic;white-space:nowrap;text-shadow:4px 5px #0008;-webkit-text-stroke:2px #101825;pointer-events:none";
  knockout.style.fontFamily = NUMBER_FONT_FAMILY;
  knockout.textContent = "K.O.";
  ribbon.append(title, detail, context);
  overlay.append(ribbon, knockout);
  let active: { event: CombatAnnouncement; at: number; life: number } | undefined;
  let measuredWidth = 0,
    measuredHeight = 0,
    singleLine = false,
    lowerPlacement = false;
  const clear = () => {
    active = undefined;
    ribbon.style.display = knockout.style.display = "none";
  };
  return {
    show: (events: CombatAnnouncement[], now: number) => {
      const knockouts = events.filter((event) => event.kind === "knockout"),
        first = knockouts[0],
        event =
          first && knockouts.length > 1
            ? {
                ...first,
                name: knockouts.map((entry) => entry.name).join(" & "),
                detail: `${knockouts.length} fighters defeated`,
              }
            : (first ?? events[0]);
      if (
        !event ||
        (active?.event.kind === "knockout" &&
          event.kind !== "knockout" &&
          now < active.at + active.life)
      )
        return false;
      active = {
        event,
        at: now,
        life: event.kind === "knockout" ? 1400 : STRIKE_ANNOUNCEMENT_LIFE_MS,
      };
      measuredWidth = 0;
      lowerPlacement = false;
      title.textContent = event.name;
      detail.textContent =
        event.kind === "knockout" && event.detail === "K.O."
          ? "Defeated"
          : event.detail;
      context.textContent = event.context ?? "";
      return true;
    },
    /** Sample pause, seek and reduced motion explicitly; no CSS timer can outlive the replay. */
    animate: (
      now: number,
      reducedMotion: boolean,
      width: number,
      height: number,
      topInset = 0,
      occupied: readonly { top: number; bottom: number }[] = [],
      bottomInset = 12,
    ) => {
      if (!active || now >= active.at + active.life) {
        clear();
        return;
      }
      const isKnockout = active.event.kind === "knockout",
        unit = Math.max(0.85, Math.min(1.35, width / 650)),
        age = Math.max(0, now - active.at),
        entrance = reducedMotion ? 1 : Math.min(1, age / 150),
        fade = reducedMotion ? 1 : Math.min(1, (active.life - age) / 180),
        ribbonWidth = isKnockout
          ? width * 0.74
          : Math.min(width - 24 * unit, 440 * unit);
      // A wide grid can leave less than 200 pixels for the entire fight on a phone.
      const short = height - topInset - bottomInset < 225;
      if (singleLine !== short || !measuredWidth) {
        singleLine = short;
        measuredWidth = 0;
        ribbon.style.padding = short ? "3px 10px 4px" : "8px 15px 10px";
        detail.style.display = short ? "none" : "-webkit-box";
        if (!isKnockout)
          title.textContent = short
            ? `${active.event.detail} · ${active.event.name}`
            : active.event.name;
      }
      ribbon.style.display = "block";
      ribbon.style.width = `${ribbonWidth}px`;
      ribbon.style.left = `${isKnockout ? (width - ribbonWidth) / 2 : 12 * unit}px`;
      ribbon.style.borderColor = active.event.side === "left" ? "#59bdff" : "#ff6375";
      ribbon.style.opacity = String(fade);
      ribbon.style.transform = `translateX(${reducedMotion || isKnockout ? 0 : (1 - entrance) ** 3 * -width * 0.12}px)`;
      title.style.fontSize = short ? "13px" : `${(isKnockout ? 22 : 13) * unit}px`;
      detail.style.fontSize = `${(isKnockout ? 13 : 20) * unit}px`;
      detail.style.lineHeight = `${(isKnockout ? 16 : 23) * unit}px`;
      context.style.fontSize = `${11 * Math.max(1, unit)}px`;
      context.style.display = isKnockout || short ? "none" : "block";
      if (measuredWidth !== ribbonWidth) {
        measuredWidth = ribbonWidth;
        // Text layout is measured once per announcement or resize, never on every animation frame.
        measuredHeight = ribbon.offsetHeight;
      }
      const top = Math.max(12 * unit, topInset);
      const bottom = height - bottomInset - measuredHeight;
      const slot = placeCombatAnnouncement(
        occupied,
        top,
        Math.max(top, bottom),
        measuredHeight,
        lowerPlacement,
      );
      lowerPlacement = slot.lower;
      // Both the central K.O. and its nameplate need room between the controls.
      const nameplateTop = height * 0.59;
      const knockoutTop = height * 0.43 - 36 * unit;
      const compact =
        isKnockout &&
        (short ||
          knockoutTop < top ||
          nameplateTop > bottom ||
          announcementOverlap(occupied, nameplateTop, measuredHeight) > 0 ||
          announcementOverlap(occupied, knockoutTop, 72 * unit) > 0);
      if (isKnockout) {
        const label = compact ? `K.O. · ${active.event.name}` : active.event.name;
        if (title.textContent !== label) title.textContent = label;
      }
      ribbon.style.top = `${isKnockout && !compact ? nameplateTop : slot.y}px`;
      knockout.style.display = isKnockout && !compact ? "block" : "none";
      knockout.style.fontSize = `${64 * unit}px`;
      knockout.style.opacity = String(fade);
      knockout.style.transform = `translate(-50%,-50%) scale(${reducedMotion ? 1 : 1 + 0.35 * (1 - entrance) ** 2})`;
    },
    clear,
    isFinishing: () => active?.event.kind === "knockout",
    isPlaying: () => !!active,
    dispose: () => {
      clear();
      ribbon.remove();
      knockout.remove();
    },
  };
};

type OccupiedBands = readonly { top: number; bottom: number }[];

const announcementOverlap = (occupied: OccupiedBands, y: number, height: number) =>
  occupied.reduce(
    (total, actor) =>
      total + Math.max(0, Math.min(y + height, actor.bottom) - Math.max(y, actor.top)),
    0,
  );

/** Prefer the last clear edge as the camera moves, then try gaps between projected fighters. */
export const placeCombatAnnouncement = (
  occupied: OccupiedBands,
  top: number,
  bottom: number,
  height: number,
  preferLower: boolean,
) => {
  const high = announcementOverlap(occupied, top, height);
  const low = announcementOverlap(occupied, bottom, height);
  const lower = high === low ? preferLower : low < high;
  if (high && low) {
    for (const actor of occupied) {
      if (
        actor.bottom >= top &&
        actor.bottom <= bottom &&
        !announcementOverlap(occupied, actor.bottom, height)
      )
        return { y: actor.bottom, lower };
    }
  }
  return { y: lower ? bottom : top, lower };
};
