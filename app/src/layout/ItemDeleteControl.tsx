"use client";

import { EyeOff, Trash2 } from "lucide-react";
import type React from "react";
import { useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import Modal from "@/layout/Modal";
import { showMutationToast } from "@/libs/toast";

interface ItemDeleteControlProps {
  item: { id: string; name: string };
  /** Runs after a successful delete, e.g. to refresh the listing. */
  onDeleted?: () => unknown;
}

/**
 * Delete behind a check of who still depends on the item. A delete that would empty
 * players' inventories or leave quest and chest rewards pointing at nothing offers
 * hiding instead, and goes ahead only once the item's name is typed out.
 */
export const ItemDeleteControl: React.FC<ItemDeleteControlProps> = ({
  item,
  onDeleted,
}) => {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [typedName, setTypedName] = useState("");
  const impact = api.item.getDeleteImpact.useQuery(
    { id: item.id },
    { enabled: isOpen, staleTime: 0, gcTime: 0, refetchOnWindowFocus: false },
  );
  const remove = api.item.delete.useMutation();

  const summary = impact.isError || impact.isFetching ? undefined : impact.data;
  const inUse = summary?.inUse ?? false;
  const nameMatches = typedName.trim() === item.name;
  const canDelete = !!summary && (!inUse || nameMatches);
  const owners = summary?.ownerCount ?? 0;
  const proceedLabel = !summary
    ? "Delete"
    : owners > 0
      ? `Delete from ${owners} ${owners === 1 ? "player" : "players"}`
      : inUse
        ? "Delete anyway"
        : "Delete item";

  const setOpen: React.Dispatch<React.SetStateAction<boolean>> = (next) => {
    setIsOpen(next);
    setTypedName("");
  };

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
          setOpen(true);
        }}
      >
        <Trash2 className="hover:text-popover-foreground/50 h-6 w-6 hover:cursor-pointer" />
      </button>
      {isOpen && (
        <Modal
          id={`delete-item-${item.id}`}
          title={`Delete ${item.name}?`}
          isOpen
          setIsOpen={setOpen}
          returnFocusRef={triggerRef}
          tone="destructive"
          proceed_label={proceedLabel}
          proceed_loading_label="Deleting"
          isLoading={remove.isPending}
          proceedDisabled={!canDelete}
          keepOpenOnAccept
          onAccept={(event) => {
            event.preventDefault();
            if (!canDelete) return;
            remove.mutate(
              { id: item.id, force: inUse },
              {
                onSuccess: async (result) => {
                  showMutationToast(result);
                  if (!result.success) {
                    await impact.refetch();
                    return;
                  }
                  setOpen(false);
                  await onDeleted?.();
                },
              },
            );
          }}
        >
          {impact.isError && !impact.isFetching ? (
            <div className="flex flex-col gap-3">
              <p role="alert">
                Could not check whether players or content still use {item.name}. Please
                try again.
              </p>
              <div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void impact.refetch()}
                >
                  Retry
                </Button>
              </div>
            </div>
          ) : !summary ? (
            <Loader explanation="Checking who still has this item" />
          ) : !inUse ? (
            <p>
              No player owns {item.name} and no quest or item rewards it. Delete it from
              the game? This cannot be undone.
            </p>
          ) : (
            <div className="@container flex flex-col gap-3">
              <ul className="list-disc space-y-1 pl-5">
                {owners > 0 && (
                  <li>
                    <b>
                      {owners} {owners === 1 ? "player owns" : "players own"} it
                    </b>{" "}
                    ({summary.quantity} in total). Deleting removes every copy; the list
                    of players and quantities is saved to the action log.
                  </li>
                )}
                {summary.quests.length > 0 && (
                  <li>
                    <b>
                      Rewarded by {summary.quests.length === 1 ? "quest" : "quests"}:
                    </b>{" "}
                    {summary.quests.map((quest) => quest.name).join(", ")}. Those
                    rewards would give nothing.
                  </li>
                )}
                {summary.items.length > 0 && (
                  <li>
                    <b>Used in effects of:</b>{" "}
                    {summary.items.map((entry) => entry.name).join(", ")}. Those effects
                    would give nothing.
                  </li>
                )}
              </ul>
              <div className="grid gap-3 @md:grid-cols-2">
                <div className="border-border flex flex-col gap-2 rounded-md border p-3">
                  <p className="font-bold">Hide instead (recommended)</p>
                  <p className="text-sm">
                    A hidden item leaves inventories, shops and rewards, but players
                    keep their copies. Unhide it later to give them back.
                  </p>
                  <Link href={`/manual/item/edit/${item.id}`} className="mt-auto">
                    <Button type="button" className="w-full">
                      <EyeOff className="mr-2 h-5 w-5" />
                      Open editor to hide
                    </Button>
                  </Link>
                </div>
                <div className="border-destructive flex flex-col gap-2 rounded-md border p-3">
                  <label htmlFor={`delete-item-name-${item.id}`} className="font-bold">
                    Delete anyway
                  </label>
                  <p className="text-sm">
                    Type <b>{item.name}</b> to confirm.
                  </p>
                  <Input
                    id={`delete-item-name-${item.id}`}
                    className="mt-auto"
                    autoComplete="off"
                    value={typedName}
                    onChange={(event) => setTypedName(event.target.value)}
                  />
                </div>
              </div>
            </div>
          )}
        </Modal>
      )}
    </>
  );
};

export default ItemDeleteControl;
