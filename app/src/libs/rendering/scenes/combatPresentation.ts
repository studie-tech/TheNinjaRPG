import { Container, Graphics, Text } from "pixi.js";
import type { ReturnedBattle } from "@/libs/combat/types";
import { getEffectiveCurPool } from "@/libs/combat/util";
import { NUMBER_FONT_FAMILY } from "@/libs/rendering/scenes/combatFeedback";
import type { CharacterAnimationName } from "@/validators/characterSprites";

const STRIKE_LABELS: Partial<Record<CharacterAnimationName, string>> = {
  slash: "Slash",
  thrust: "Thrust",
  spellcast: "Casting",
  shoot: "Ranged attack",
  punch: "Strike",
  throw: "Throw",
  crossbow: "Ranged attack",
};

/** Public cues only: a replay must not disclose an opponent's hidden action or loadout. */
export const combatPresentationEvents = (
  previous: ReturnedBattle,
  next: ReturnedBattle,
  performed?: CombatPresentationAction,
): CombatAnnouncement[] => {
  if (previous.id !== next.id) return [];
  return next.usersState.flatMap((user): CombatAnnouncement[] => {
    const before = previous.usersState.find((row) => row.userId === user.userId);
    if (!before || user.hidden) return [];
    if (
      !user.isSummon &&
      !user.risesAgain &&
      !user.fledBattle &&
      getEffectiveCurPool(before, "Health") > 0 &&
      getEffectiveCurPool(user, "Health") <= 0
    )
      return [
        { kind: "knockout", name: user.username, detail: "K.O.", side: user.direction },
      ];
    const cue = user.spriteAction;
    const detail = cue && STRIKE_LABELS[cue.animation];
    if (!cue || !detail || cue.id === before.spriteAction?.id) return [];
    // Only the recorded action belonging to this cue can describe it during windup.
    const action =
      performed?.actorId === user.userId && performed.cueId === cue.id
        ? performed
        : undefined;
    const context = [
      action?.type && `${action.type.charAt(0).toUpperCase()}${action.type.slice(1)}`,
      (action?.round ?? next.round) !== undefined &&
        `Round ${action?.round ?? next.round}`,
      action?.apCost !== undefined && `${action.apCost} AP`,
      action?.target && `Target ${action.target}`,
    ]
      .filter(Boolean)
      .join(" · ");
    return [
      {
        kind: "strike",
        name: user.username,
        detail: action?.name ?? detail,
        side: user.direction,
        ...(context ? { context } : {}),
      },
    ];
  });
};

/**
 * A screen-space attack ribbon and knockout punctuation. It stays clear of the field's
 * centre during attacks, fits long names on phones and never intercepts game input.
 */
export const createCombatPresentation = () => {
  const container = new Container({ label: "combat-presentation", eventMode: "none" });
  container.visible = false;
  const plate = new Graphics();
  const title = new Text({
    text: "",
    style: {
      fontFamily: "Arial, sans-serif",
      fontSize: 13,
      fontWeight: "bold",
      fill: 0xd5e1ed,
    },
  });
  const detail = new Text({
    text: "",
    style: {
      fontFamily: "Arial, sans-serif",
      fontSize: 20,
      fontWeight: "bold",
      fill: 0xffffff,
      wordWrap: true,
      breakWords: true,
      lineHeight: 23,
    },
  });
  const context = new Text({
    text: "",
    style: { fontFamily: "Arial, sans-serif", fontSize: 11, fill: 0xc3cfdd },
  });
  const knockout = new Text({
    text: "K.O.",
    style: {
      fontFamily: NUMBER_FONT_FAMILY,
      fontSize: 90,
      fontStyle: "italic",
      fill: 0xfff4dc,
      stroke: { color: 0x101825, width: 8, join: "round" },
      dropShadow: { color: 0x000000, alpha: 0.5, blur: 0, distance: 5 },
    },
  });
  knockout.anchor.set(0.5);
  container.addChild(plate, title, detail, knockout, context);
  let active: { event: CombatAnnouncement; at: number; life: number } | undefined;
  let fittedWidth = 0;

  return {
    container,
    show: (events: CombatAnnouncement[], now: number) => {
      const knockouts = events.filter((entry) => entry.kind === "knockout");
      const first = knockouts[0];
      const event =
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
        return;
      active = { event, at: now, life: event.kind === "knockout" ? 1400 : 1800 };
      title.text = event.name;
      detail.text = announcementDetail(event);
      context.text = event.context ?? "";
      title.style.fontSize = event.kind === "knockout" ? 22 : 13;
      detail.style.fontSize = event.kind === "knockout" ? 13 : 20;
      detail.style.lineHeight = event.kind === "knockout" ? 16 : 23;
      fittedWidth = 0;
    },
    animate: (
      now: number,
      reducedMotion: boolean,
      width: number,
      height: number,
      topInset = 0,
    ) => {
      const age = active ? now - active.at : Infinity;
      if (!active || age >= active.life) {
        active = undefined;
        container.visible = false;
        return;
      }
      container.visible = true;
      const isKnockout = active.event.kind === "knockout";
      const accent = active.event.side === "left" ? 0x59bdff : 0xff6375;
      // Phone ribbons retain readable type instead of shrinking every label with the field.
      const unit = Math.max(0.85, Math.min(1.35, width / 650));
      const ribbonWidth = isKnockout
        ? width * 0.74
        : Math.min(width - 24 * unit, 440 * unit);
      const available = (ribbonWidth - 40 * unit) / unit;
      if (fittedWidth !== available) {
        fittedWidth = available;
        title.scale.set(1);
        detail.scale.set(1);
        context.scale.set(1);
        title.text = fitText(title, active.event.name, available);
        detail.style.wordWrapWidth = available;
        detail.text = fitText(
          detail,
          announcementDetail(active.event),
          available,
          isKnockout ? 20 : 46,
        );
        context.text = fitText(
          context,
          active.event.context ?? "",
          (ribbonWidth - 40 * unit) / Math.max(unit, 1),
        );
      }
      const detailHeight = detail.height / detail.scale.y;
      const contextTop = 26 + Math.min(46, detailHeight) + 6;
      const ribbonHeight = (isKnockout ? 56 : contextTop + 20) * unit;
      const left = isKnockout ? (width - ribbonWidth) / 2 : 12 * unit;
      const top = isKnockout ? height * 0.59 : Math.max(12 * unit, topInset);
      const entrance = reducedMotion ? 1 : Math.min(1, age / 150);
      const fade = reducedMotion ? 1 : Math.min(1, (active.life - age) / 180);
      const slide =
        reducedMotion || isKnockout ? 0 : (1 - entrance) ** 3 * -width * 0.12;
      container.alpha = fade;
      plate
        .clear()
        .poly([
          left + slide,
          top,
          left + ribbonWidth + slide,
          top,
          left + ribbonWidth - 16 * unit + slide,
          top + ribbonHeight,
          left + slide,
          top + ribbonHeight,
        ])
        .fill({ color: 0x101825, alpha: 0.9 })
        .moveTo(left + slide, top)
        .lineTo(left + ribbonWidth + slide, top)
        .stroke({ color: accent, width: 2 * unit });
      plate.rect(left + slide, top, 4 * unit, ribbonHeight).fill(accent);
      title.scale.set(unit);
      detail.scale.set(unit);
      context.scale.set(Math.max(unit, 1));
      title.position.set(left + 15 * unit + slide, top + 8 * unit);
      detail.position.set(
        left + 15 * unit + slide,
        top + (isKnockout ? 35 : 26) * unit,
      );
      context.position.set(left + 15 * unit + slide, top + contextTop * unit);
      context.visible = !isKnockout;
      knockout.visible = isKnockout;
      if (isKnockout) {
        knockout.scale.set(unit * (reducedMotion ? 1 : 1 + 0.35 * (1 - entrance) ** 2));
        knockout.position.set(
          width / 2,
          Math.min(height * 0.43, top - knockout.height / 2 - 8 * unit),
        );
      }
    },
    clear: () => {
      active = undefined;
      container.visible = false;
    },
    isFinishing: () => active?.event.kind === "knockout",
    isPlaying: () => !!active,
    dispose: () => {
      if (!container.destroyed) container.destroy({ children: true });
    },
  };
};

const announcementDetail = (event: CombatAnnouncement) =>
  event.kind === "knockout" && event.detail === "K.O." ? "Defeated" : event.detail;

/** Ellipsize within the measured line or two-line box without shrinking readable type. */
const fitText = (text: Text, value: string, width: number, height = Infinity) => {
  text.text = value;
  if (text.width <= width && text.height <= height) return value;
  let start = 0;
  let end = value.length;
  while (start < end) {
    const middle = Math.ceil((start + end) / 2);
    text.text = `${value.slice(0, middle).trimEnd()}…`;
    if (text.width <= width && text.height <= height) start = middle;
    else end = middle - 1;
  }
  return `${value.slice(0, start).trimEnd()}…`;
};

/** Public action metadata is paired with its actor and cue, never a selected loadout action. */
export type CombatPresentationAction = {
  actorId: string;
  cueId: string;
  name: string;
  round: number;
  type?: string;
  apCost?: number;
  target?: string;
};

type CombatAnnouncement = {
  kind: "strike" | "knockout";
  name: string;
  detail: string;
  context?: string;
  side: "left" | "right";
};
