import { nanoid } from "nanoid";
import {
  safeSessionStorageGetItem,
  safeSessionStorageRemoveItem,
  safeSessionStorageSetItem,
} from "@/utils/storage";

export const PLAYER_DRAFT_CLEARED_EVENT = "player-draft-cleared";
const PREFIX = "player-draft:v1:";
const SESSION_KEY = "player-draft:session";
const MAX_AGE = 24 * 60 * 60 * 1000;
const MAX_LENGTH = 100_000;
export type DraftValues = Record<string, unknown>;

/** Scope recoverable writing to one player and exact form destination in this tab. */
export const playerDraftKey = (owner: string, scope: string) =>
  `${PREFIX}${JSON.stringify([owner, scope])}`;

/** Compare selected fields without treating harmless surrounding whitespace as new writing. */
export const draftFingerprint = (values: DraftValues) =>
  JSON.stringify(
    Object.fromEntries(
      Object.entries(values).map(([key, value]) => [
        key,
        typeof value === "string" ? value.trim() || null : (value ?? null),
      ]),
    ),
  );

/** Reject corrupt, oversized, expired or unexpected stored fields before restoring a draft. */
export const readPlayerDraft = (key: string, fields: readonly string[]) => {
  const raw = safeSessionStorageGetItem(key);
  if (!raw) return null;
  try {
    if (raw.length > MAX_LENGTH) throw new Error("Oversized draft");
    const record = JSON.parse(raw);
    if (
      record.version !== 1 ||
      typeof record.id !== "string" ||
      !Number.isFinite(record.updatedAt) ||
      record.updatedAt > Date.now() ||
      Date.now() - record.updatedAt > MAX_AGE ||
      !record.values ||
      typeof record.values !== "object" ||
      Array.isArray(record.values)
    )
      throw new Error("Invalid draft");
    for (const [field, value] of Object.entries(record.values)) {
      if (
        !fields.includes(field) ||
        !(
          value == null ||
          typeof value === "string" ||
          typeof value === "boolean" ||
          (typeof value === "number" && Number.isFinite(value)) ||
          (Array.isArray(value) &&
            value.length <= 100 &&
            value.every(
              (v) =>
                typeof v === "string" ||
                // Structured companion fields are checked by the form's recovery validator.
                (v && typeof v === "object" && !Array.isArray(v)),
            ))
        )
      )
        throw new Error("Invalid draft field");
    }
    return { raw, values: record.values as DraftValues };
  } catch {
    safeSessionStorageRemoveItem(key);
    return null;
  }
};

/** Persist selected writing synchronously; unchanged fields keep their receipt for send cleanup. */
export const writePlayerDraft = (
  key: string,
  values: DraftValues,
  defaults: DraftValues,
) => {
  if (draftFingerprint(values) === draftFingerprint(defaults))
    return safeSessionStorageRemoveItem(key);
  const previous = readPlayerDraft(key, Object.keys(values));
  if (
    previous &&
    draftFingerprint({ ...defaults, ...previous.values }) === draftFingerprint(values)
  )
    return true;
  const raw = JSON.stringify({
    version: 1,
    id: nanoid(),
    updatedAt: Date.now(),
    values,
  });
  return raw.length <= MAX_LENGTH && safeSessionStorageSetItem(key, raw);
};

/** Clear local writing on a confirmed session switch or sign-out, including legacy forum drafts. */
export const syncPlayerDraftSession = (sessionId: string | null) => {
  const previous = safeSessionStorageGetItem(SESSION_KEY);
  if (sessionId === null || (previous !== null && previous !== sessionId)) {
    try {
      const storage = window.sessionStorage;
      for (const key of Object.keys(storage))
        if (key.startsWith(PREFIX)) safeSessionStorageRemoveItem(key);
      for (const key of Object.keys(window.localStorage))
        if (key.startsWith("forum-draft:")) window.localStorage.removeItem(key);
    } catch {
      /* Storage restrictions must not prevent switching accounts. */
    }
  }
  safeSessionStorageSetItem(SESSION_KEY, sessionId ?? "");
};

/** Capture the retained version matching a submitted payload, for callbacks that outlive the form. */
export const captureStoredPlayerDraft = (
  key: string | null,
  values: DraftValues,
  fields: readonly string[],
) => {
  const stored = key ? readPlayerDraft(key, fields) : null;
  const expected = Object.fromEntries(fields.map((field) => [field, values[field]]));
  return {
    key,
    raw:
      stored &&
      draftFingerprint({ ...expected, ...stored.values }) === draftFingerprint(expected)
        ? stored.raw
        : null,
  };
};
/**
 * Remove only the captured stored version, preserving newer writing. Compound forms can
 * suppress companion broadcasts so their primary writing receipt controls shared resets.
 */
export const clearStoredPlayerDraft = (
  snapshot: { key: string | null; raw: string | null },
  broadcast = true,
) => {
  if (
    snapshot.key &&
    snapshot.raw &&
    safeSessionStorageGetItem(snapshot.key) === snapshot.raw
  ) {
    safeSessionStorageRemoveItem(snapshot.key);
    if (broadcast && typeof window !== "undefined")
      window.dispatchEvent(
        new window.CustomEvent(PLAYER_DRAFT_CLEARED_EVENT, { detail: snapshot }),
      );
  }
};
