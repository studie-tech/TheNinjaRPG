import type { SpriteAnimation } from "@/drizzle/schema";

/** Use catalogue IDs, so inventory instances and jutsu reskins keep the same assignment. */
export const spriteActionKey = (action: { type: string; id: string }) =>
  action.type === "basic" && action.id === "move"
    ? "move"
    : `${action.type}:${action.id}`;

/** Snapshot only rendering data, never editor or author fields, into the battle. */
export const snapshotSpriteAnimations = (
  bindings: { actionKey: string; animation: SpriteAnimation | null }[] = [],
): CharacterAnimations =>
  Object.fromEntries(
    bindings.flatMap(({ actionKey, animation }) => {
      if (!animation) return [];
      const { id, name, url, smallUrl, columns, rows, frameCount, fps, facing } =
        animation;
      return [
        [
          actionKey,
          { id, name, url, smallUrl, columns, rows, frameCount, fps, facing },
        ],
      ];
    }),
  );

/** Rendering metadata copied into a battle; excludes author and editor-only fields. */
export type CharacterAnimation = Pick<
  SpriteAnimation,
  | "id"
  | "name"
  | "url"
  | "smallUrl"
  | "columns"
  | "rows"
  | "frameCount"
  | "fps"
  | "facing"
>;
/** Frozen sheets indexed by catalogue action key, with optional idle/move defaults. */
export type CharacterAnimations = Record<string, CharacterAnimation>;
/** A unique delivery ID distinguishes repeated uses of the same action and sheet. */
export type SpriteAnimationEvent = { id: string; actionKey: string };
