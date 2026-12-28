"use client";

import { Minus, Plus } from "lucide-react";
import type { RefObject } from "react";
import { useEffect, useRef, useState } from "react";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { JutsuLoadout } from "@/drizzle/schema";
import { useLoadoutJutsusCacheUpdate } from "@/hooks/useJutsuCacheUpdate";
import { useJutsuLoadoutCacheUpdate } from "@/hooks/useJutsuLoadoutCacheUpdate";
import { useSingleFlight } from "@/hooks/useSingleFlight";
import ContentImage from "@/layout/ContentImage";
import {
  modalFooterClassName,
  modalScrollableBodyClassName,
  modalViewportClassName,
} from "@/layout/Modal";
import { exportJutsuLoadout } from "@/libs/loadout";
import { cn } from "@/libs/shadui";
import { fedJutsuLoadouts } from "@/utils/paypal";
import { useRequiredUserDataSelector } from "@/utils/UserContext";
import { LOADOUT_SHARE_MAX_LENGTH } from "@/validators/loadout";

/** Connect sharing controls to authenticated tRPC and refresh slots/equipment after import. */
export const JutsuLoadoutSharing = (props: SharingControls) => {
  const {
    data: user,
    prepareUserUpdate,
    refreshUser,
    updateUser,
  } = useRequiredUserDataSelector((u) => ({
    jutsuLoadout: u.jutsuLoadout,
    staffAccount: u.staffAccount,
    federalStatus: u.federalStatus,
  }));
  const utils = api.useUtils();
  const loadouts = api.jutsu.getLoadouts.useQuery(undefined, {
    enabled: !!user && fedJutsuLoadouts(user) > 0,
  });
  const { prepareLoadoutUpdate, updateLoadoutOrder } = useJutsuLoadoutCacheUpdate();
  const { prepareLoadoutJutsusUpdate, updateLoadoutJutsus } =
    useLoadoutJutsusCacheUpdate();
  /** Reconcile the active slot and its equipment, reporting whether the profile refreshed. */
  const refreshSelection = async () => {
    const [refreshed] = await Promise.all([
      refreshUser(),
      utils.jutsu.getLoadouts.invalidate(),
      utils.jutsu.getUserJutsus.invalidate(),
    ]);
    return refreshed;
  };
  const preview = api.jutsu.previewJutsuLoadout.useMutation();
  const replace = api.jutsu.importJutsuLoadout.useMutation({
    onMutate: (input) => ({
      user: prepareUserUpdate(),
      loadouts: prepareLoadoutUpdate(),
      jutsus: prepareLoadoutJutsusUpdate(),
      // Only reuse the destination and equipment confirmed by this token.
      preview:
        preview.data?.success && preview.data.preview.token === input.previewToken
          ? preview.data.preview
          : undefined,
    }),
    onSuccess: async (result, input, snapshot) => {
      if (!result.success) return;
      await Promise.all([
        updateUser(result, { revision: snapshot.user }),
        updateLoadoutOrder(
          input.loadoutId,
          snapshot.preview?.jutsuIds,
          snapshot.loadouts,
          snapshot.preview?.destination,
        ),
        updateLoadoutJutsus(
          result.userPatch?.jutsus?.map(({ jutsuId }) => jutsuId),
          snapshot.jutsus,
          snapshot.preview,
        ),
      ]);
    },
    onSettled: (result, error) => {
      if (!error && result?.success) return;
      // A lost response may follow a saved replacement, and a refusal means the loadouts
      // changed elsewhere. Do not hold the dialog for the reads.
      void refreshSelection();
    },
  });

  return props.mode ? (
    <JutsuLoadoutSharingDialog
      {...props}
      loadouts={loadouts.data ?? []}
      activeId={user?.jutsuLoadout ?? null}
      isLoading={
        loadouts.isPending || (props.mode === "copy" && loadouts.fetchStatus !== "idle")
      }
      loadError={loadouts.error?.message}
      onRefresh={refreshSelection}
      onPreview={(input) => preview.mutateAsync(input)}
      onReplace={(input) => replace.mutateAsync(input)}
    />
  ) : null;
};

/**
 * Manage export, editable previews and explicit replacement of one existing loadout. Copying
 * previews another loadout of the player as soon as it is chosen and replaces the active one.
 */
export const JutsuLoadoutSharingDialog = (props: SharingProps) => {
  const { mode, onClose, returnFocusRef } = props;
  const [loadoutId, setLoadoutId] = useState("");
  const [text, setText] = useState("");
  const [sourceId, setSourceId] = useState("");
  const [preview, setPreview] = useState<
    (ImportPreview & { input: ImportInput }) | null
  >(null);
  const [error, setError] = useState("");
  const [copyMessage, setCopyMessage] = useState("");
  const importFlight = useSingleFlight<ImportAction>();
  const refreshFlight = useSingleFlight();
  const isPending = importFlight.isPending;
  const sourceRef = useRef<HTMLButtonElement>(null);
  const refreshRef = useRef<HTMLButtonElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const isCopy = mode === "copy";
  // Copying replaces the active loadout only, which a lapsed allowance can leave unlisted.
  const fallbackId = isCopy && props.activeId ? undefined : props.loadouts[0]?.id;
  const selectedId =
    loadoutId ||
    props.loadouts.find((entry) => entry.id === props.activeId)?.id ||
    fallbackId ||
    "";
  const selected = props.loadouts.find((entry) => entry.id === selectedId);
  const sources = props.loadouts.filter((entry) => entry.id !== selectedId);
  const hasSource = sources.some((entry) => entry.jutsuIds.length > 0);
  const canCopy = !!selected && hasSource && !props.loadError;
  const copyPending = isPending || refreshFlight.isPending || props.isLoading;
  const actionDisabled = isCopy ? copyPending || !canCopy : isPending;
  // Radix cannot return focus to a disabled trigger when the options close.
  useEffect(() => {
    if (isCopy && !copyPending) {
      (canCopy ? sourceRef : refreshRef).current?.focus({ preventScroll: true });
    }
  }, [isCopy, copyPending, canCopy]);

  const activeId = preview ? preview.activeId : props.activeId;
  const exportText =
    mode === "export" && selected ? exportJutsuLoadout(selected.jutsuIds) : "";
  const getLabel = (entry: SharingProps["loadouts"][number]) =>
    entry.name || `Loadout ${props.loadouts.indexOf(entry) + 1}`;

  /** Require another preview; a copied loadout is chosen again to request it. */
  const rejectDraft = (message: string) => {
    setError(message);
    setPreview(null);
    setSourceId("");
  };

  // Refreshes can change the active destination or source even while the preview is in flight.
  if (preview) {
    if (selected?.id !== preview.input.loadoutId) {
      rejectDraft(
        isCopy
          ? "Your active loadout has changed."
          : "Choose another destination loadout.",
      );
    } else if (isCopy) {
      const source = props.loadouts.find((entry) => entry.id === sourceId);
      if (!source || exportJutsuLoadout(source.jutsuIds) !== preview.input.text) {
        rejectDraft("The loadout you chose to copy has changed.");
      }
    }
  }

  /**
   * Preview the draft or confirm its server fingerprint. Keep dismissal blocked
   * through cache refresh; a rejected replacement must be previewed again.
   */
  const runImportAction = (action: ImportAction, copyId?: string) =>
    importFlight.run(action, async () => {
      if (!selected || actionDisabled) return;
      setError("");
      try {
        if (action === "replace") {
          if (!preview) return;
          const result = await props.onReplace({
            ...preview.input,
            previewToken: preview.token,
          });
          if (!result.success) return rejectDraft(result.message);
          return onClose();
        }

        setPreview(null);
        let importText = text;
        if (isCopy) {
          const source = sources.find((entry) => entry.id === copyId);
          if (!source) return rejectDraft("The loadout is no longer available.");
          setSourceId(source.id);
          importText = exportJutsuLoadout(source.jutsuIds);
        } else {
          // Keep the default import destination pinned if the profile refreshes.
          setLoadoutId(selectedId);
        }
        const input = { loadoutId: selectedId, text: importText };
        const result = await props.onPreview(input);
        if (!result.success) return rejectDraft(result.message);
        // Copy targets the active slot even when the profile has no ID yet.
        const inactiveCopy = isCopy && result.preview.activeId !== selectedId;
        if (inactiveCopy || result.preview.activeId !== props.activeId) {
          void props.onRefresh();
        }
        if (inactiveCopy) return rejectDraft("Your active loadout has changed.");
        setPreview({ ...result.preview, input });
      } catch (cause) {
        rejectDraft(
          cause instanceof Error
            ? cause.message
            : "Unable to import. Please try again.",
        );
      }
    });

  /** Fall back to selecting the intact payload when clipboard access is unavailable. */
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(exportText);
      setCopyMessage("Copied");
    } catch {
      textareaRef.current?.focus();
      textareaRef.current?.select();
      setCopyMessage("Clipboard unavailable. Select the text and copy it manually.");
    }
  };

  return (
    <Dialog
      open={mode !== null}
      onOpenChange={(isOpen) => {
        if (!isOpen && !importFlight.current()) onClose();
      }}
    >
      <DialogContent
        className={modalViewportClassName}
        closeDisabled={isPending}
        onCloseAutoFocus={(event) => {
          // The menu item unmounts on selection; restore focus to the menu button.
          if (returnFocusRef.current?.isConnected) {
            event.preventDefault();
            returnFocusRef.current.focus();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>
            {isCopy
              ? "Copy from another loadout"
              : mode === "export"
                ? "Export jutsu loadout"
                : "Import jutsu loadout"}
          </DialogTitle>
          <DialogDescription className="wrap-anywhere">
            {isCopy
              ? `Replace the jutsu saved in ${selected ? getLabel(selected) : "your active loadout"} and equip the result immediately. Its name, battle hotkeys and AI rules stay the same.`
              : mode === "export"
                ? "Share this text to copy one ordinary jutsu loadout in order."
                : "Only jutsu you own and can equip will be saved. Your destination name is kept."}
          </DialogDescription>
        </DialogHeader>
        <div className={modalScrollableBodyClassName}>
          {props.isLoading && <p role="status">Loading loadouts…</p>}
          {props.loadError && <p role="alert">{props.loadError}</p>}
          {isCopy ? (
            <>
              <Label htmlFor="copy-loadout">Copy from</Label>
              <Select
                value={sourceId}
                disabled={actionDisabled}
                onValueChange={(id) => void runImportAction("preview", id)}
              >
                <SelectTrigger id="copy-loadout" ref={sourceRef}>
                  <SelectValue placeholder="Select loadout" />
                </SelectTrigger>
                <SelectContent>
                  {sources.map((entry) => (
                    <SelectItem
                      key={entry.id}
                      value={entry.id}
                      disabled={!entry.jutsuIds.length}
                    >
                      {getLabel(entry)} ({entry.jutsuIds.length || "empty"})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {!props.isLoading && !canCopy && (
                <div className="flex flex-wrap items-center gap-2">
                  {selected && !hasSource && <p>No other loadout contains jutsu.</p>}
                  <Button
                    ref={refreshRef}
                    variant="outline"
                    size="sm"
                    disabled={copyPending}
                    onClick={() =>
                      void refreshFlight.run(true, async () => {
                        setError("");
                        if (!(await props.onRefresh())) {
                          setError(
                            "Could not refresh the active loadout. Please try again.",
                          );
                        }
                      })
                    }
                  >
                    {refreshFlight.isPending ? "Refreshing…" : "Refresh loadouts"}
                  </Button>
                </div>
              )}
              {props.loadouts.length > 0 && !selected && (
                <p role="alert">
                  Your active loadout is no longer available. Close this and select
                  another loadout on the jutsu page first.
                </p>
              )}
            </>
          ) : (
            <>
              <Label htmlFor="sharing-loadout">
                {mode === "export" ? "Loadout" : "Destination loadout"}
              </Label>
              <Select
                value={selectedId}
                disabled={isPending || !props.loadouts.length}
                onValueChange={(id) => {
                  setLoadoutId(id);
                  setPreview(null);
                  setError("");
                  setCopyMessage("");
                }}
              >
                <SelectTrigger id="sharing-loadout">
                  <SelectValue placeholder="Select loadout" />
                </SelectTrigger>
                <SelectContent>
                  {props.loadouts.map((entry) => (
                    <SelectItem key={entry.id} value={entry.id}>
                      {getLabel(entry)}
                      {entry.id === activeId ? " (active)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Label htmlFor="sharing-text">Loadout text</Label>
              <Textarea
                id="sharing-text"
                ref={textareaRef}
                rows={5}
                readOnly={mode === "export"}
                disabled={isPending}
                maxLength={LOADOUT_SHARE_MAX_LENGTH}
                value={mode === "export" ? exportText : text}
                onFocus={(event) => {
                  if (mode === "export") event.currentTarget.select();
                }}
                onChange={(event) => {
                  setText(event.target.value);
                  setPreview(null);
                  setError("");
                }}
              />
            </>
          )}
          {mode === "export" && (
            <>
              <Button disabled={!selected} onClick={() => void copy()}>
                Copy
              </Button>
              {copyMessage && <p role="status">{copyMessage}</p>}
            </>
          )}
          {mode !== "export" && (
            <p role="status" aria-label="Preview">
              {preview ? summarizeChange(preview) : isPending ? "Checking jutsu…" : ""}
              {!isCopy &&
                preview &&
                preview.jutsuIds.length > 0 &&
                (selectedId === activeId
                  ? " These jutsu will be equipped immediately."
                  : " Your equipped jutsu will stay the same.")}
            </p>
          )}
          {mode !== "export" && preview && <LoadoutComparison change={preview} />}
          {error && (
            <p role="alert" className="text-destructive">
              {error}
              {isCopy && canCopy && (
                <span className="block">Choose the loadout again.</span>
              )}
            </p>
          )}
        </div>
        <DialogFooter className={modalFooterClassName}>
          <Button variant="outline" disabled={isPending} onClick={onClose}>
            Cancel
          </Button>
          {mode !== "export" && (
            <>
              {!isCopy && (
                <Button
                  disabled={isPending || !text.trim() || !selected}
                  onClick={() => void runImportAction("preview")}
                >
                  {importFlight.pending === "preview" ? "Please wait…" : "Preview"}
                </Button>
              )}
              <Button
                variant="destructive"
                loading={importFlight.pending === "replace"}
                disabled={actionDisabled || !preview?.jutsuIds.length}
                onClick={() => void runImportAction("replace")}
              >
                Replace loadout
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/** Show the destination before and after its replacement, with the jutsu that are left out. */
const LoadoutComparison = ({ change }: { change: ImportPreview }) => {
  const names = new Map(change.entries.map((entry) => [entry.jutsuId, entry.name]));
  const owned = new Map(change.owned.map((entry) => [entry.jutsuId, entry]));
  const rejected = change.entries.filter((entry) => !entry.accepted);
  const before = change.destination.jutsuIds;
  const sides = [
    { title: "Before", ids: before, others: change.jutsuIds, mark: "Removed" },
    { title: "After", ids: change.jutsuIds, others: before, mark: "Added" },
  ] as const;
  return (
    <div className="space-y-3 pt-2">
      {change.jutsuIds.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2">
          {sides.map(({ title, ids, others, mark }) => (
            <section key={title} aria-label={title} className="rounded-md border p-2">
              <h3 className="mb-2 font-semibold">
                {title} ({ids.length})
              </h3>
              {ids.length === 0 && <p className="text-muted-foreground">Empty</p>}
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(44px,1fr))] gap-2 md:grid-cols-[repeat(auto-fill,minmax(64px,1fr))]">
                {ids.map((id) => {
                  const isChanged = !others.includes(id);
                  const isRemoved = mark === "Removed";
                  const Icon = isRemoved ? Minus : Plus;
                  const jutsu = owned.get(id);
                  return (
                    <li key={id} className="relative text-center text-xs">
                      <div
                        className={cn(
                          "rounded-xl",
                          isChanged && "ring-2",
                          isChanged && (isRemoved ? "ring-red-600" : "ring-green-600"),
                        )}
                      >
                        <div className={cn(isChanged && isRemoved && "opacity-60")}>
                          {jutsu ? (
                            <ContentImage image={jutsu.image} alt="" className="" />
                          ) : (
                            <div className="bg-muted aspect-square rounded-xl" />
                          )}
                        </div>
                      </div>
                      {isChanged && (
                        <span
                          title={mark}
                          className={cn(
                            "absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full text-white",
                            isRemoved ? "bg-red-600" : "bg-green-600",
                          )}
                        >
                          <Icon className="h-4 w-4" aria-hidden />
                          <span className="sr-only">{mark}</span>
                        </span>
                      )}
                      <p className="mt-1 leading-tight break-words">
                        {jutsu?.name ?? names.get(id) ?? "Unavailable jutsu"}
                      </p>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
      {rejected.length > 0 && (
        <section aria-label="Left out">
          <h3 className="font-semibold">Left out ({rejected.length})</h3>
          <ul className="list-inside list-disc text-sm">
            {rejected.map((entry) => (
              <li key={entry.jutsuId}>
                <span className="font-semibold">
                  {owned.get(entry.jutsuId)?.name ?? entry.name}
                </span>
                : {entry.message}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};

/** Count what a replacement changes, or say that only the order or nothing does. */
const summarizeChange = ({ destination, jutsuIds, entries }: ImportPreview) => {
  const before = destination.jutsuIds;
  if (!jutsuIds.length) return "No usable jutsu. The destination will stay unchanged.";
  const added = jutsuIds.filter((id) => !before.includes(id)).length;
  const removed = before.filter((id) => !jutsuIds.includes(id)).length;
  const leftOut = entries.filter((entry) => !entry.accepted).length;
  const change =
    added || removed
      ? `${added} added, ${removed} removed.`
      : jutsuIds.every((id, index) => id === before[index])
        ? "This loadout already has these jutsu."
        : "Same jutsu in a new order.";
  return leftOut ? `${change} ${leftOut} left out.` : change;
};

export type JutsuLoadoutSharingMode = "export" | "import" | "copy";
type ImportAction = "preview" | "replace";
type ImportPreview = Extract<
  RouterOutputs["jutsu"]["previewJutsuLoadout"],
  { success: true }
>["preview"];
/** Destination ID plus untrusted share text, pasted or taken from the copied loadout. */
type ImportInput = { loadoutId: string; text: string };
/** Preview is read-only; successful replacement is followed by an awaited cache refresh. */
type SharingControls = {
  mode: JutsuLoadoutSharingMode | null;
  onClose: () => void;
  returnFocusRef: RefObject<HTMLElement | null>;
};

type SharingProps = SharingControls & {
  loadouts: Pick<JutsuLoadout, "id" | "name" | "jutsuIds">[];
  activeId: string | null;
  loadError?: string;
  isLoading?: boolean;
  onRefresh: () => Promise<boolean>;
  onPreview: (
    input: ImportInput,
  ) => Promise<
    { success: true; preview: ImportPreview } | { success: false; message: string }
  >;
  onReplace: (
    input: ImportInput & { previewToken: string },
  ) => Promise<{ success: boolean; message: string }>;
};
