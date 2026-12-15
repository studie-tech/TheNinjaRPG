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
  const editVersion = useRef(0);
  // Keep the last owned saved version when a newer edit cannot be persisted.
  const savedReceipt = useRef<string | null>(null);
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
    savedReceipt.current = receipt.current;
    setAvailable(true);
    if (saved) {
      for (const name of names)
        if (name in saved.values)
          form.setValue(name as Path<T>, saved.values[name] as PathValue<T, Path<T>>, {
            shouldDirty: true,
          });
      setRestored(true);
    }
    if (!saved) {
      const available = writePlayerDraft(key, pick(form.getValues(), names), defaults);
      if (available) {
        receipt.current = safeSessionStorageGetItem(key);
        savedReceipt.current = receipt.current;
      }
      setAvailable(available);
    }
    let fingerprint = draftFingerprint(pick(form.getValues(), names));
    let savedEditVersion = editVersion.current;
    const unsubscribe = form.subscribe({
      formState: { values: true },
      callback: ({ values }) => {
        if (active.current !== key) return;
        const nextFingerprint = draftFingerprint(pick(values, names));
        // Local edits retain their identity even when storage cannot issue a receipt.
        if (nextFingerprint !== fingerprint) editVersion.current++;
        fingerprint = nextFingerprint;
        if (suppress.current) return;
        // Failed edits keep needing a fresh receipt, including when their text returns to a saved value.
        const saved = writePlayerDraft(
          key,
          pick(values, names),
          defaults,
          editVersion.current !== savedEditVersion,
        );
        // Unsaved writing must not acknowledge the older version still in storage.
        receipt.current = saved ? safeSessionStorageGetItem(key) : null;
        if (saved) {
          savedReceipt.current = receipt.current;
          savedEditVersion = editVersion.current;
        }
        queueMicrotask(() => {
          if (active.current === key) setAvailable(saved);
        });
      },
    });
    const onStoredClear = (event: Event) => {
      const sent = (event as CustomEvent<{ key: string }>).detail;
      // The clear guards the current stored version, so other saved copies are older.
      // Unsaved writing has no receipt and must remain in its own editor.
      if (sent.key !== key || !receipt.current || active.current !== key) return;
      resetDraftFields(form, defaults, names, suppress);
      receipt.current = null;
      savedReceipt.current = null;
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
  /** Capture local editor identity separately from the stored version safe to remove. */
  const prepare = (values?: Partial<T>, submittedScope = scope) => {
    const snapshotKey =
      ownerId && submittedScope ? playerDraftKey(ownerId, submittedScope) : null;
    const expected = pick(values ?? form.getValues(), fields);
    const stored = snapshotKey ? readPlayerDraft(snapshotKey, fields) : null;
    const raw =
      stored &&
      draftFingerprint(pick(stored.values, fields)) === draftFingerprint(expected)
        ? stored.raw
        : null;
    return {
      key: snapshotKey,
      legacyKey,
      expected,
      editVersion: editVersion.current,
      receipt: active.current === snapshotKey ? receipt.current : null,
      // Failed writes retain this surface's saved version, never another surface's newer one.
      clearRaw:
        raw ??
        (stored && active.current === snapshotKey && stored.raw === savedReceipt.current
          ? stored.raw
          : null),
    };
  };
  /** Reset this editor without removing recovery data shared with another surface. */
  const resetFields = () => {
    resetDraftFields(form, defaults, fields, suppress);
    receipt.current = null;
    savedReceipt.current = null;
    setRestored(false);
  };
  /** Acknowledge a submission without resetting newer writing or deleting another surface's draft. */
  const complete = (snapshot: ReturnType<typeof prepare>) => {
    const current = snapshot.key ? safeSessionStorageGetItem(snapshot.key) : null;
    const canReset =
      active.current === snapshot.key &&
      editVersion.current === snapshot.editVersion &&
      // Another surface's newer saved draft does not prevent clearing this unchanged editor.
      receipt.current === snapshot.receipt &&
      draftFingerprint(pick(form.getValues(), fields)) ===
        draftFingerprint(snapshot.expected);
    clearStoredPlayerDraft({ ...snapshot, raw: snapshot.clearRaw });
    if (snapshot.legacyKey && snapshot.clearRaw && current === snapshot.clearRaw)
      safeLocalStorageRemoveItem(snapshot.legacyKey);
    if (!canReset) return false;
    resetFields();
    onClear?.(current !== null && current !== snapshot.clearRaw);
    return true;
  };
  /** Clear this saved draft; compound controls can suppress their secondary broadcast. */
  const discard = ({ broadcast = true }: { broadcast?: boolean } = {}) => {
    const snapshot = prepare();
    const current = snapshot.key ? safeSessionStorageGetItem(snapshot.key) : null;
    clearStoredPlayerDraft({ ...snapshot, raw: snapshot.clearRaw }, broadcast);
    resetFields();
    if (legacyKey) safeLocalStorageRemoveItem(legacyKey);
    onClear?.(current !== null && current !== snapshot.clearRaw);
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
