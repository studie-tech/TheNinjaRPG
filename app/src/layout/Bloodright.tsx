"use client";

import { useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import {
  COST_SKILL_RESET,
  MAX_BLOODRIGHT_OPTIONS,
  SKILL_TREE_RESET_FREE,
} from "@/drizzle/constants";
import { useBloodrightMutations } from "@/hooks/bloodright";
import { BloodrightChanges } from "@/layout/BloodrightChanges";
import { BloodrightPicture } from "@/layout/BloodrightPicture";
import Confirm from "@/layout/Confirm";
import Image from "@/layout/Image";
import Loader from "@/layout/Loader";
import Modal from "@/layout/Modal";
import NavTabs from "@/layout/NavTabs";
import { QueryError } from "@/layout/QueryError";
import { isBloodrightCurrent } from "@/libs/bloodrightEffects";
import { freeResetNote } from "@/libs/skillReset";
import { groupBy } from "@/utils/grouping";
import { isStaffMember } from "@/utils/permissions";
import { safeLocalStorageSetItem } from "@/utils/storage";
import { useRequiredUserDataSelector, useUserDataSelector } from "@/utils/UserContext";

/** Shares option purchases, refunds and feedback across the picture and list views. */
export const Bloodright = () => {
  const { data: user } = useRequiredUserDataSelector((u) => ({
    seichiSilver: u.seichiSilver,
    bloodline: u.bloodline,
  }));
  const { data, isPending, isError, refetch } = api.bloodright.get.useQuery();
  const { purchase, refund } = useBloodrightMutations();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [view, setView] = useState<string | null>(null);
  const isMutating = purchase.isPending || refund.isPending;
  if (isPending || !user) return <Loader explanation="Loading Bloodright" />;
  if (isError)
    return (
      <QueryError message="Unable to load Bloodright." onRetry={() => void refetch()} />
    );
  const options = data?.options ?? [];
  const purchased = data?.purchased ?? [];
  const selected = options.find((option) => option.id === selectedId);
  const isOwned = purchased.some((entry) => entry.optionId === selectedId);
  const current =
    !!selected?.jutsu && isBloodrightCurrent(selected.changes, selected.jutsu.effects);
  const jutsuGroups = view === "List" ? [...groupBy(options, "jutsuId").values()] : [];
  const activateOption = (optionId: string) => {
    refund.reset();
    purchase.mutate({ optionId });
  };
  const refundOption = (optionId: string) => {
    purchase.reset();
    refund.mutate({ optionId });
  };
  const result = purchase.data ?? refund.data;
  const error = result && !result.success && (
    <p role="alert" className="text-destructive">
      {result.message}
    </p>
  );
  const summary = (
    <>
      <p>
        {purchased.length} / {MAX_BLOODRIGHT_OPTIONS} active options ·{" "}
        {data?.spent.toLocaleString()} Seichi Silver invested ·{" "}
        {user.seichiSilver.toLocaleString()} available
      </p>
      <p className="text-muted-foreground text-sm">
        Each option improves only its named jutsu and its evolutions and reskins. Flat
        increases apply first, then percentage increases add together. Bloodright is
        disabled in ranked combat. Changing bloodlines refunds all invested Silver.
      </p>
    </>
  );
  const list = (
    <>
      {user.bloodline && (
        <div className="bg-card flex items-center gap-4 rounded-lg border p-3 wrap-anywhere">
          <Image
            src={user.bloodline.image}
            alt={user.bloodline.name}
            width={64}
            height={64}
            className="h-16 w-16 rounded-full object-cover"
          />
          <div>
            <p className="text-muted-foreground text-xs uppercase">Bloodright</p>
            <h3 className="text-lg font-bold">{user.bloodline.name}</h3>
            <p>Rank {user.bloodline.rank}</p>
          </div>
        </div>
      )}
      {summary}
      {!options.length && (
        <p>No Bloodright options are available for this bloodline.</p>
      )}
      {jutsuGroups.map((group) => {
        const jutsu = group.find((option) => option.jutsu)?.jutsu;
        if (!jutsu) return null;
        return (
          <section
            key={jutsu.id}
            className="space-y-3 rounded-lg border p-4 wrap-anywhere"
          >
            <div className="flex items-center gap-3">
              <Image
                src={jutsu.image}
                alt={jutsu.name}
                width={48}
                height={48}
                className="h-12 w-12 rounded object-cover"
              />
              <h4 className="font-bold">{jutsu.name}</h4>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {group.map((option) => {
                const isCurrent = isBloodrightCurrent(option.changes, jutsu.effects);
                return (
                  <button
                    type="button"
                    key={option.id}
                    disabled={isMutating}
                    className="bg-card enabled:hover:bg-accent space-y-2 rounded-md border p-3 text-left disabled:cursor-not-allowed disabled:opacity-50"
                    onClick={() => {
                      purchase.reset();
                      refund.reset();
                      setSelectedId(option.id);
                      setIsOpen(true);
                    }}
                  >
                    <div className="flex justify-between gap-2">
                      <b>{option.name}</b>
                      {purchased.some((entry) => entry.optionId === option.id) && (
                        <span className="text-primary">
                          {isCurrent ? "Active" : "Owned"}
                        </span>
                      )}
                    </div>
                    <p className="text-sm">{option.description}</p>
                    <p className="text-muted-foreground text-sm">
                      {option.seichiSilverCost.toLocaleString()} Seichi Silver
                    </p>
                    {isCurrent ? (
                      <BloodrightChanges
                        changes={option.changes}
                        effects={jutsu.effects}
                      />
                    ) : (
                      <p className="text-destructive text-sm">
                        Awaiting a content update
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
    </>
  );
  const viewKey = "bloodrightView";
  return (
    <div className="space-y-4">
      {options.length ? (
        <Tabs
          className="flex flex-col gap-2"
          value={view ?? ""}
          onValueChange={(value) => {
            safeLocalStorageSetItem(viewKey, value);
            setView(value);
          }}
        >
          <NavTabs
            accessibleTabs
            id={viewKey}
            label="Bloodright view"
            current={view}
            options={["Picture", "List"]}
            onChange={setView}
          />
          {/* Keep the tabs first for keyboard navigation. The picture fills the ContentBox padding. */}
          <TabsContent value="Picture" className="order-first -mx-3 -mt-3 w-auto">
            {user.bloodline && (
              <BloodrightPicture
                bloodline={user.bloodline}
                options={options}
                activeIds={purchased.map(({ optionId }) => optionId)}
                silver={user.seichiSilver}
                isMutating={isMutating}
                onActivate={activateOption}
                onRefund={refundOption}
              />
            )}
          </TabsContent>
          {view === "Picture" && summary}
          <TabsContent value="List" className="mt-0 space-y-4">
            {list}
          </TabsContent>
        </Tabs>
      ) : (
        list
      )}
      {selected && (
        <Modal
          title={selected.name}
          isOpen={isOpen}
          setIsOpen={setIsOpen}
          isLoading={isMutating}
          className="max-w-2xl wrap-anywhere"
        >
          <p className="font-bold">{selected.jutsu?.name}</p>
          <p>{selected.description}</p>
          {current && selected.jutsu ? (
            <BloodrightChanges
              changes={selected.changes}
              effects={selected.jutsu.effects}
            />
          ) : (
            <p className="text-destructive text-sm">Awaiting a content update</p>
          )}
          <p>
            {selected.seichiSilverCost.toLocaleString()} Seichi Silver
            {isOwned && (current ? " · Active" : " · Owned")}
          </p>
          {isOwned ? (
            <Confirm
              disabled={isMutating}
              confirmDisabled={isMutating}
              title="Refund Bloodright option"
              button={
                <Button variant="outline" disabled={isMutating}>
                  Refund option
                </Button>
              }
              onAccept={() => refundOption(selected.id)}
            >
              Remove this option and refund its original Seichi Silver cost?
            </Confirm>
          ) : (
            <Button
              disabled={
                isMutating ||
                !current ||
                user.seichiSilver < selected.seichiSilverCost ||
                purchased.length >= MAX_BLOODRIGHT_OPTIONS
              }
              onClick={() => activateOption(selected.id)}
            >
              {current ? "Activate option" : "Awaiting content update"}
            </Button>
          )}
          {error}
        </Modal>
      )}
      {purchased
        .filter((entry) => !options.some((option) => option.id === entry.optionId))
        .map((entry) => (
          <Confirm
            key={entry.optionId}
            disabled={isMutating}
            confirmDisabled={isMutating}
            title="Refund unavailable option"
            button={
              <Button variant="outline" disabled={isMutating}>
                Refund unavailable option ({entry.cost} Silver)
              </Button>
            }
            onAccept={() => refundOption(entry.optionId)}
          >
            Refund this option at its original purchase cost?
          </Confirm>
        ))}
      {(!selected || !isOpen) && error}
    </div>
  );
};

export const ResetBloodright = () => {
  const { data: user } = useUserDataSelector((u) => ({ staffAccount: u.staffAccount }));
  const { reset } = useBloodrightMutations();
  const { data: info, isError, refetch } = api.skillTree.getResetInfo.useQuery();
  return (
    <div className="space-y-4 p-4">
      <p>
        Reset all Bloodright options and refund all invested Seichi Silver. Bloodright
        and Skills share the monthly reset allowance: {SKILL_TREE_RESET_FREE.NORMAL}{" "}
        free reset, or {SKILL_TREE_RESET_FREE.GOLD} with Gold Federal. After that,
        resets cost {COST_SKILL_RESET} reputation points.
      </p>
      <Confirm
        disabled={!info || reset.isPending}
        confirmDisabled={!info || reset.isPending}
        title="Reset Bloodright"
        button={
          <Button disabled={!info || reset.isPending}>
            {info?.isFree
              ? `Reset Bloodright (${freeResetNote(
                  !!user && isStaffMember(user),
                  info.freeResetsRemaining,
                )})`
              : `Reset Bloodright for ${COST_SKILL_RESET} Reps`}
          </Button>
        }
        onAccept={() => reset.mutate()}
      >
        Remove all Bloodright options and refund your Seichi Silver
        {info?.isFree ? " for free" : ` for ${COST_SKILL_RESET} reputation points`}?
      </Confirm>
      {isError && (
        <QueryError
          message="Unable to load your reset allowance."
          retryVariant="outline"
          onRetry={() => void refetch()}
        />
      )}
      {reset.data && !reset.data.success && (
        <p role="alert" className="text-destructive">
          {reset.data.message}
        </p>
      )}
    </div>
  );
};
