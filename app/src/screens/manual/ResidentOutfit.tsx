import { useMemo, useState } from "react";
import { api } from "@/app/_trpc/client";
import { resolveNpcOutfit } from "@/libs/rendering/world3d/actorAppearance";
import { isFirstPartyMediaUrl } from "@/utils/image";

/** Store the portrait selected for a map post or an individual quest reader. */
export function ResidentOutfit({
  portrait,
  allowPortrait,
  onChange,
  field,
  control,
}: {
  portrait?: string;
  allowPortrait?: boolean;
  onChange?: (portrait?: string) => void;
  field: string;
  control?: string;
}) {
  const [enabled, enable] = useState(!!portrait);
  const [selected, select] = useState(portrait ?? "");
  const ais = api.profile.getAllAiNames.useQuery(undefined, { enabled });
  const outfits = useMemo(() => {
    if (!enabled || !ais.data) return [];
    // Only the exact portrait is saved. Every AI sharing it belongs on the same option.
    const names = new Map<string, string[]>();
    for (const { username, avatar } of ais.data) {
      if (
        !avatar ||
        (!resolveNpcOutfit({ avatar }) &&
          !(allowPortrait && isFirstPartyMediaUrl(avatar)))
      )
        continue;
      names.set(avatar, [...(names.get(avatar) ?? []), username]);
    }
    return [...names]
      .map(([value, users]) => ({
        value,
        label:
          users.sort().join(", ") +
          (allowPortrait && !resolveNpcOutfit({ avatar: value })
            ? " (portrait only)"
            : ""),
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [enabled, ais.data, allowPortrait]);
  return (
    <>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => {
            enable(e.target.checked);
            onChange?.(e.target.checked && selected ? selected : undefined);
          }}
        />
        {allowPortrait ? "Use AI outfit or portrait" : "Use AI outfit"}
      </label>
      {enabled && (
        <>
          <label>
            {allowPortrait ? "AI outfit or portrait" : "AI outfit"}
            <select
              className={field}
              name="npcPortrait"
              value={selected}
              onChange={(e) => {
                select(e.target.value);
                onChange?.(e.target.value || undefined);
              }}
              required
            >
              <option value="">
                {ais.isPending ? "Loading outfits…" : "Choose AI"}
              </option>
              {selected && !outfits.some((o) => o.value === selected) && (
                <option value={selected}>
                  {resolveNpcOutfit({ avatar: selected })
                    ? "Saved outfit"
                    : allowPortrait && isFirstPartyMediaUrl(selected)
                      ? "Saved portrait"
                      : "Unavailable outfit (using custom appearance)"}
                </option>
              )}
              {outfits.map(({ label, value }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {ais.isError && (
            <p role="alert">
              Could not load AI outfits.{" "}
              <button
                type="button"
                className={control}
                onClick={() => void ais.refetch()}
              >
                Retry
              </button>
            </p>
          )}
          {!onChange && (
            <p className="text-xs text-slate-300">
              The settings below apply only if the AI outfit is unavailable.
            </p>
          )}
        </>
      )}
    </>
  );
}
