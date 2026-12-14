import type { UserRole } from "@/drizzle/constants";
import { ACTION_LOG_RELATED_MSG_MAX_LENGTH } from "@/drizzle/constants";
import { isStaffRole } from "@/utils/permissions";

/**
 * Clamp free text to fit the `ActionLog.relatedText` varchar(191) column.
 *
 * MySQL counts varchar length in characters (code points), so this truncates by
 * code point rather than UTF-16 unit; a plain `.slice()` can cut an emoji in
 * half and leave a lone surrogate that the database rejects.
 */
export const clampActionLogText = (
  text: string,
  maxLength: number = ACTION_LOG_RELATED_MSG_MAX_LENGTH,
): string => {
  if (text.length <= maxLength) return text;
  const chars = Array.from(text);
  if (chars.length <= maxLength) return text;
  return chars.slice(0, maxLength).join("");
};

/**
 * Hide a staff actor's identity from a content-log entry shown to viewers who may not see
 * who made a change. Besides the author columns the router masks, entries can name their
 * actor in `relatedMsg` or `changes` (usernames, or ids such as a guide's
 * `updatedByUserId`) and show the actor's avatar as `relatedImage`. Entries about the
 * actor's own character (`relatedId` is the actor) and entries by players are returned
 * unchanged, since the subject is already public there.
 */
export const redactStaffActor = <T extends RedactableLogEntry>(
  entry: T,
  actor: ActionLogActor | null | undefined,
): T => {
  if (!actor || !isStaffRole(actor.role) || entry.relatedId === actor.userId) {
    return entry;
  }
  const redact = (text: string) =>
    [actor.userId, actor.username]
      .filter((value) => value.length > 0)
      .reduce(
        (result, value) =>
          result.replace(
            new RegExp(
              `(?<![${ACTION_LOG_ACTOR_CHARACTERS}])${escapeRegExp(value)}(?![${ACTION_LOG_ACTOR_CHARACTERS}])`,
              "g",
            ),
            REDACTED_ACTOR,
          ),
        text,
      );
  const actorImages = [actor.avatar, actor.avatarLight].filter(Boolean);
  return {
    ...entry,
    changes: entry.changes.map(redact),
    relatedMsg: entry.relatedMsg === null ? null : redact(entry.relatedMsg),
    relatedImage:
      entry.relatedImage && actorImages.includes(entry.relatedImage)
        ? null
        : entry.relatedImage,
  };
};

/** ASCII token characters shared by response redaction and public log-search SQL. */
export const ACTION_LOG_ACTOR_CHARACTERS = "A-Za-z0-9_-";

/** Label that replaces a hidden staff identity in content logs. */
export const REDACTED_ACTOR = "staff";

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

type RedactableLogEntry = {
  changes: string[];
  relatedId: string | null;
  relatedMsg: string | null;
  relatedImage: string | null;
};

export type ActionLogActor = {
  userId: string;
  username: string;
  role: UserRole;
  avatar: string | null;
  avatarLight: string | null;
};
