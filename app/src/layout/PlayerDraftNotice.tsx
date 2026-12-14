import { Button } from "@/components/ui/button";

/** Keep local recovery and its limits visible beside the player's writing. */
export function PlayerDraftNotice({
  draft,
  disabled = false,
}: {
  draft: {
    restored: boolean;
    available: boolean;
    hasDraft: boolean;
    discard: () => void;
  };
  disabled?: boolean;
}) {
  if (!draft.hasDraft && draft.available) return null;
  return (
    <div className="text-muted-foreground flex flex-wrap items-center gap-2 text-sm">
      <span role="status">
        {!draft.available
          ? "Draft recovery is unavailable in this tab. Keep a copy of your writing before leaving."
          : draft.restored
            ? "Draft restored from this tab."
            : "Draft kept in this tab."}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={disabled}
        onClick={draft.discard}
      >
        Discard draft
      </Button>
    </div>
  );
}
