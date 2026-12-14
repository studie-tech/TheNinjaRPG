"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { FieldValues, Path, PathValue, UseFormReturn } from "react-hook-form";
import { useWatch } from "react-hook-form";
import {
  clearStoredPlayerDraft,
  type DraftValues,
  draftFingerprint,
  PLAYER_DRAFT_CLEARED_EVENT,
  playerDraftKey,
  readPlayerDraft,
  writePlayerDraft,
} from "@/libs/playerDrafts";
import {
  safeLocalStorageGetItem,
  safeLocalStorageRemoveItem,
  safeSessionStorageGetItem,
  safeSessionStorageRemoveItem,
} from "@/utils/storage";

/** Recover selected form fields in this tab and acknowledge only the exact submitted draft. */
export function usePlayerDraft<T extends FieldValues>({
  form,
  ownerId,
  scope,
  fields,
  legacyKey,
  validate,
  onClear,
}: {
  form: UseFormReturn<T>;
  ownerId?: string;
  scope: string | null;
  fields: readonly (keyof T & string)[];
  legacyKey?: string;
  validate?: (values: DraftValues) => boolean;
  /** Reset companion controls, retaining shared data when another surface has newer writing. */
  onClear?: (hasNewerDraft: boolean) => void;
}) {
  const validateSaved = useEffectEvent(
    (values: DraftValues) =>
      (!validate || validate(values)) &&
      Object.entries(values).every(([name, value]) => {
        const expected = defaults[name];
        return (
          expected == null ||
          (Array.isArray(expected)
            ? Array.isArray(value)
            : typeof value === typeof expected)
        );
      }),
  );
  const notifyClear = useEffectEvent(() => onClear?.(false));
  const key = ownerId && scope ? playerDraftKey(ownerId, scope) : null;
  const fieldKey = fields.join(",");
  const [defaults] = useState(() => pick(form.getValues(), fields));
  const [restored, setRestored] = useState(false);
  const [available, setAvailable] = useState(true);
  const previousKey = useRef<string | null>(null);
  const suppress = useRef(false);
  const receipt = useRef<string | null>(null);
  const active = useRef<string | null>(null);
  const watched = useWatch({ control: form.control, name: fields as Path<T>[] });
  useEffect(() => {
    const names = fieldKey.split(",");
    const previous = previousKey.current;
    previousKey.current = key;
    active.current = key;
    setRestored(false);
    if (previous && previous !== key)
      for (const name of names)
        form.setValue(name as Path<T>, defaults[name] as PathValue<T, Path<T>>);
    if (!key) return;
    let saved = readPlayerDraft(key, names);
    // Move existing forum writing into the same tab-scoped store before retiring its old key.
    if (!saved && legacyKey) {
      try {
        const raw = safeLocalStorageGetItem(legacyKey);
        if (raw) {
          const values = pick(JSON.parse(raw), names);
          if (writePlayerDraft(key, values, defaults)) {
            saved = readPlayerDraft(key, names);
            safeLocalStorageRemoveItem(legacyKey);
          }
        }
      } catch {
        /* Ignore malformed legacy drafts. */
      }
    }
    if (saved && !validateSaved(saved.values)) {
      safeSessionStorageRemoveItem(key);
      saved = null;
    }
    if (saved && legacyKey) safeLocalStorageRemoveItem(legacyKey);
    receipt.current = saved?.raw ?? null;
    if (saved) {
      for (const name of names)
        if (name in saved.values)
          form.setValue(name as Path<T>, saved.values[name] as PathValue<T, Path<T>>, {
            shouldDirty: true,
          });
      setRestored(true);
    }
    if (!saved && !writePlayerDraft(key, pick(form.getValues(), names), defaults))
      setAvailable(false);
    const unsubscribe = form.subscribe({
      formState: { values: true },
      callback: ({ values }) => {
        if (active.current !== key || suppress.current) return;
        const saved = writePlayerDraft(key, pick(values, names), defaults);
        // Unsaved writing must not acknowledge the older version still in storage.
        receipt.current = saved ? safeSessionStorageGetItem(key) : null;
        if (!saved)
          queueMicrotask(() => {
            if (active.current === key) setAvailable(false);
          });
      },
    });
    const onStoredClear = (event: Event) => {
      const sent = (event as CustomEvent<{ key: string; raw: string }>).detail;
      if (sent.key !== key || sent.raw !== receipt.current || active.current !== key)
        return;
      resetDraftFields(form, defaults, names, suppress);
      receipt.current = null;
      setRestored(false);
      notifyClear();
    };
    window.addEventListener(PLAYER_DRAFT_CLEARED_EVENT, onStoredClear);
    return () => {
      window.removeEventListener(PLAYER_DRAFT_CLEARED_EVENT, onStoredClear);
      unsubscribe();
      if (active.current === key) active.current = null;
    };
  }, [key, fieldKey, form, defaults, legacyKey]);
  const prepare = (values?: Partial<T>, submittedScope = scope) => {
    const snapshotKey =
      ownerId && submittedScope ? playerDraftKey(ownerId, submittedScope) : null;
    const expected = pick(values ?? form.getValues(), fields);
    const stored = snapshotKey ? readPlayerDraft(snapshotKey, fields) : null;
    return {
      key: snapshotKey,
      legacyKey,
      expected,
      raw:
        stored &&
        draftFingerprint(pick(stored.values, fields)) === draftFingerprint(expected)
          ? stored.raw
          : null,
    };
  };
  /** Reset this editor without removing recovery data shared with another surface. */
  const resetFields = () => {
    resetDraftFields(form, defaults, fields, suppress);
    receipt.current = null;
    setRestored(false);
  };
  const complete = (snapshot: ReturnType<typeof prepare>) => {
    const current = snapshot.key ? safeSessionStorageGetItem(snapshot.key) : null;
    const unchanged =
      snapshot.raw === null || current === snapshot.raw || current === null;
    const canReset =
      active.current === snapshot.key &&
      unchanged &&
      draftFingerprint(pick(form.getValues(), fields)) ===
        draftFingerprint(snapshot.expected);
    clearStoredPlayerDraft(snapshot);
    if (snapshot.legacyKey && snapshot.raw && current === snapshot.raw)
      safeLocalStorageRemoveItem(snapshot.legacyKey);
    if (!canReset) return false;
    resetFields();
    onClear?.(current !== null && current !== snapshot.raw);
    return true;
  };
  const discard = () => {
    const snapshot = prepare();
    const current = snapshot.key ? safeSessionStorageGetItem(snapshot.key) : null;
    clearStoredPlayerDraft(snapshot);
    resetFields();
    if (legacyKey) safeLocalStorageRemoveItem(legacyKey);
    onClear?.(current !== null && current !== snapshot.raw);
  };
  return {
    prepare,
    complete,
    discard,
    resetFields,
    restored,
    available,
    hasDraft:
      !!key &&
      draftFingerprint(
        Object.fromEntries(fields.map((name, index) => [name, watched[index]])),
      ) !== draftFingerprint(defaults),
  };
}

const pick = (values: DraftValues, fields: readonly string[]) =>
  Object.fromEntries(fields.map((field) => [field, values[field]]));

/** Reset only this surface without publishing intermediate or blank values over another draft. */
const resetDraftFields = <T extends FieldValues>(
  form: UseFormReturn<T>,
  defaults: DraftValues,
  fields: readonly string[],
  suppress: { current: boolean },
) => {
  suppress.current = true;
  try {
    for (const name of fields)
      form.setValue(name as Path<T>, defaults[name] as PathValue<T, Path<T>>);
  } finally {
    suppress.current = false;
  }
};
