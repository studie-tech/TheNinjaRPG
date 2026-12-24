"use client";

import { EyeOff, Pencil, Trash2 } from "lucide-react";
import type React from "react";
import { useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import Modal from "@/layout/Modal";
import { QueryError } from "@/layout/QueryError";
import { showMutationToast } from "@/libs/toast";

const INITIAL_REFERENCE_LIMIT = 5;

interface ItemDeleteControlProps {
  item: { id: string; name: string; hidden: boolean };
  /** Runs after a successful delete, e.g. to refresh the listing. */
  onDeleted?: () => unknown;
}

/** Render names of affected content, collapsing overflow behind an inline toggle. */
const ReferenceNames: React.FC<{
  entries: { id: string; name: string }[];
  disabled: boolean;
}> = ({ entries, disabled }) => {
  const [expanded, setExpanded] = useState(false);
  const hiddenCount = entries.length - INITIAL_REFERENCE_LIMIT;
  const visible =
    expanded || hiddenCount <= 0 ? entries : entries.slice(0, INITIAL_REFERENCE_LIMIT);
  return (
    <>
      {visible.map((entry) => entry.name).join(", ")}
      {hiddenCount > 0 && (
        <>
          {" ("}
          <button
            type="button"
            disabled={disabled}
            className="text-link font-medium underline underline-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
            onClick={() => setExpanded((open) => !open)}
          >
            {expanded ? "Show fewer" : `Show ${hiddenCount} more`}
          </button>
          {")"}
        </>
      )}
    </>
  );
};

/**
 * Mounted only while the dialog is open so closed list rows avoid query/mutation
 * observers and modal state resets automatically on close.
 */
const ItemDeleteDialog: React.FC<{
  item: ItemDeleteControlProps["item"];
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  setIsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  onDeleted?: () => unknown;
}> = ({ item, triggerRef, setIsOpen, onDeleted }) => {
  const [typedName, setTypedName] = useState("");
  const [inputBlurred, setInputBlurred] = useState(false);
  const impact = api.item.getDeleteImpact.useQuery(
    { id: item.id },
    { staleTime: 0, gcTime: 0, refetchOnWindowFocus: false },
  );
  const remove = api.item.delete.useMutation();

  const summary = impact.isError || impact.isFetching ? undefined : impact.data;
  const inUse = summary?.inUse ?? false;
  const trimmedItemName = item.name.trim();
  const trimmedTypedName = typedName.trim();
  const nameMatches = trimmedTypedName === trimmedItemName;
  const showMismatch =
    trimmedTypedName.length > 0 &&
    !nameMatches &&
    (!trimmedItemName.startsWith(trimmedTypedName) || inputBlurred);
  const canDelete = !!summary && (!inUse || nameMatches);
  const owners = summary?.ownerCount ?? 0;
  const learners = summary?.learnedRecipeCount ?? 0;
  const proceedLabel = !summary
    ? "Delete"
    : owners > 0 && learners === 0
      ? `Delete from ${owners} ${owners === 1 ? "player" : "players"}`
      : inUse
        ? "Delete anyway"
        : "Delete item";
  const inputId = `delete-item-name-${item.id}`;
  const hintId = `delete-item-hint-${item.id}`;
  const mismatchId = `delete-item-mismatch-${item.id}`;
  const editorLabel = item.hidden ? "Open editor" : "Open editor to hide";
  const EditorIcon = item.hidden ? Pencil : EyeOff;

  return (
    <Modal
      id={`delete-item-${item.id}`}
      title={`Delete ${item.name}?`}
      isOpen
      setIsOpen={setIsOpen}
      returnFocusRef={triggerRef}
      tone="destructive"
      proceed_label={proceedLabel}
      proceed_loading_label="Deleting"
      isLoading={remove.isPending}
      proceedDisabled={!canDelete}
      keepOpenOnAccept
      onAccept={(event) => {
        event.preventDefault();
        if (!canDelete || remove.isPending) return;
        remove.mutate(
          { id: item.id, force: inUse },
          {
            onSuccess: async (result) => {
              showMutationToast(result);
              if (!result.success) {
                await impact.refetch();
                return;
              }
              setIsOpen(false);
              await onDeleted?.();
            },
          },
        );
      }}
    >
      {impact.isError && !impact.isFetching ? (
        <QueryError
          layout="panel"
          message={`Could not check whether players or content still use ${item.name}. Please try again.`}
          retryLabel="Retry"
          onRetry={() => void impact.refetch()}
        />
      ) : !summary ? (
        <Loader explanation="Checking who still has this item" />
      ) : !inUse ? (
        <p>
          No player owns {item.name} and no AI wardrobe, quest or item references it.
          Delete it from the game? This cannot be undone.
        </p>
      ) : (
        <div className="@container flex flex-col gap-3">
          <ul className="list-disc space-y-1 pl-5">
            {owners > 0 && (
              <li>
                <b>
                  {owners} {owners === 1 ? "player owns" : "players own"} it
                </b>{" "}
                ({summary.quantity} in total). Deleting removes every copy; the list of
                players and quantities is saved to the action log.
              </li>
            )}
            {learners > 0 && (
              <li>
                <b>
                  {learners} {learners === 1 ? "player has" : "players have"} learned
                  its recipe.
                </b>{" "}
                Deleting this item removes the unlock permanently.
              </li>
            )}
            {summary.wardrobeAis.length > 0 && (
              <li>
                <b>
                  Used in {summary.wardrobeAis.length} AI{" "}
                  {summary.wardrobeAis.length === 1 ? "wardrobe" : "wardrobes"}.
                </b>{" "}
                Deleting this item removes it from the outfit of{" "}
                <ReferenceNames
                  entries={summary.wardrobeAis}
                  disabled={remove.isPending}
                />
                .
              </li>
            )}
            {summary.quests.length > 0 && (
              <li>
                <b>
                  Referenced by {summary.quests.length}{" "}
                  {summary.quests.length === 1 ? "quest" : "quests"}:
                </b>{" "}
                <ReferenceNames entries={summary.quests} disabled={remove.isPending} />.
                Those objectives or rewards would break.
              </li>
            )}
            {summary.items.length > 0 && (
              <li>
                <b>
                  Used in effects of {summary.items.length}{" "}
                  {summary.items.length === 1 ? "item" : "items"}:
                </b>{" "}
                <ReferenceNames entries={summary.items} disabled={remove.isPending} />.
                Those effects would give nothing.
              </li>
            )}
          </ul>
          <div className="grid gap-3 @xl:grid-cols-2">
            <div className="border-border flex flex-col gap-2 rounded-md border p-3">
              <p className="font-bold">
                {item.hidden
                  ? "Already hidden (recommended)"
                  : "Hide instead (recommended)"}
              </p>
              <p className="text-sm">
                {item.hidden
                  ? "This item is already hidden from players without deleting anyone's copy."
                  : "A hidden item leaves inventories, shops and rewards, but players keep their copies. Unhide it later to give them back."}
              </p>
              {remove.isPending ? (
                <Button type="button" disabled className="mt-auto w-full">
                  <EditorIcon className="mr-2 h-5 w-5 shrink-0" />
                  {editorLabel}
                </Button>
              ) : (
                <Button asChild className="mt-auto w-full">
                  <Link href={`/manual/item/edit/${item.id}`}>
                    <EditorIcon className="mr-2 h-5 w-5 shrink-0" />
                    {editorLabel}
                  </Link>
                </Button>
              )}
            </div>
            <div className="border-destructive flex flex-col gap-2 rounded-md border p-3">
              <label htmlFor={inputId} className="font-bold">
                Delete anyway
              </label>
              <p id={hintId} className="text-sm">
                Type <b>{item.name}</b> to confirm.
              </p>
              <div className="mt-auto flex flex-col gap-1">
                <Input
                  id={inputId}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  disabled={remove.isPending}
                  aria-invalid={showMismatch || undefined}
                  aria-describedby={showMismatch ? `${hintId} ${mismatchId}` : hintId}
                  value={typedName}
                  onChange={(event) => {
                    setTypedName(event.target.value);
                    setInputBlurred(false);
                  }}
                  onBlur={() => setInputBlurred(true)}
                />
                <div className="min-h-4">
                  {showMismatch && (
                    <p id={mismatchId} className="text-destructive text-xs">
                      Name does not match.
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
};

/**
 * Delete behind a check of who still depends on the item. A delete that would empty
 * players' inventories or affect other content offers hiding instead, and
 * goes ahead only once the item's name is typed out.
 */
export const ItemDeleteControl: React.FC<ItemDeleteControlProps> = ({
  item,
  onDeleted,
}) => {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-label={`Delete ${item.name}`}
        className="inline-flex items-center"
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setIsOpen(true);
        }}
      >
        <Trash2 className="hover:text-popover-foreground/50 h-6 w-6 hover:cursor-pointer" />
      </button>
      {isOpen && (
        <ItemDeleteDialog
          item={item}
          triggerRef={triggerRef}
          setIsOpen={setIsOpen}
          onDeleted={onDeleted}
        />
      )}
    </>
  );
};

export default ItemDeleteControl;
