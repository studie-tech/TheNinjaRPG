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
    return cue && detail && cue.id !== before.spriteAction?.id
      ? [{ kind: "strike", name: user.username, detail, side: user.direction }]
      : [];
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
      fontFamily: NUMBER_FONT_FAMILY,
      fontSize: 26,
      fontStyle: "italic",
      fill: 0xffffff,
    },
  });
  const detail = new Text({
    text: "",
    style: {
      fontFamily: "Arial, sans-serif",
      fontSize: 13,
      fontWeight: "bold",
      fill: 0xffd36b,
    },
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
  container.addChild(plate, title, detail, knockout);
  let active: { event: CombatAnnouncement; at: number; life: number } | undefined;
  let fittedWidth = 0;

  return {
    container,
    show: (events: CombatAnnouncement[], now: number) => {
      const event = events.find((entry) => entry.kind === "knockout") ?? events[0];
      if (
        !event ||
        (active?.event.kind === "knockout" &&
          event.kind !== "knockout" &&
          now < active.at + active.life)
      )
        return;
      active = { event, at: now, life: event.kind === "knockout" ? 1400 : 900 };
      title.text = event.name;
      detail.text = event.kind === "knockout" ? "Defeated" : event.detail;
      fittedWidth = 0;
    },
    animate: (now: number, reducedMotion: boolean, width: number, height: number) => {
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
      const unit = Math.max(0.75, width / 650);
      const ribbonWidth = width * (isKnockout ? 0.74 : 0.6);
      const ribbonHeight = 56 * unit;
      const left = isKnockout ? (width - ribbonWidth) / 2 : 12 * unit;
      const top = isKnockout ? height * 0.59 : 12 * unit;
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
      const available = (ribbonWidth - 40 * unit) / unit;
      if (fittedWidth !== available) {
        fittedWidth = available;
        title.scale.set(1);
        title.text = active.event.name;
        if (title.width > available) {
          let start = 0;
          let end = active.event.name.length;
          while (start < end) {
            const middle = Math.ceil((start + end) / 2);
            title.text = `${active.event.name.slice(0, middle)}…`;
            if (title.width <= available) start = middle;
            else end = middle - 1;
          }
          title.text = `${active.event.name.slice(0, start)}…`;
        }
      }
      title.scale.set(unit);
      detail.scale.set(Math.max(unit, 11 / 13));
      title.position.set(left + 15 * unit + slide, top + 5 * unit);
      detail.position.set(left + 16 * unit + slide, top + 35 * unit);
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

type CombatAnnouncement = {
  kind: "strike" | "knockout";
  name: string;
  detail: string;
  side: "left" | "right";
};
