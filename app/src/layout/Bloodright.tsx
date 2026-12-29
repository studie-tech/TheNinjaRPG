"use client";

import { X } from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import {
  COST_SKILL_RESET,
  MAX_BLOODRIGHT_OPTIONS,
  SKILL_TREE_RESET_FREE,
} from "@/drizzle/constants";
import { useBloodrightMutations } from "@/hooks/bloodright";
import {
  BloodrightPicture,
  type BloodrightPlayerOption,
} from "@/layout/BloodrightPicture";
import Confirm from "@/layout/Confirm";
import Image from "@/layout/Image";
import Loader from "@/layout/Loader";
import NavTabs from "@/layout/NavTabs";
import { QueryError } from "@/layout/QueryError";
import { bloodrightGains, isBloodrightCurrent } from "@/libs/bloodrightEffects";
import { freeResetNote } from "@/libs/skillReset";
import { isStaffMember } from "@/utils/permissions";
import { useRequiredUserDataSelector, useUserDataSelector } from "@/utils/UserContext";

export const Bloodright = () => {
  const { data: user } = useRequiredUserDataSelector((u) => ({
    seichiSilver: u.seichiSilver,
    bloodline: u.bloodline,
  }));
  const { data, isPending, isError, refetch } = api.bloodright.get.useQuery();
  const { purchase, refund } = useBloodrightMutations();
  const [view, setView] = useState<string | null>(null);
  const [selected, setSelected] = useState<{ id: string; isKeyboard: boolean } | null>(
    null,
  );
  const isMutating = purchase.isPending || refund.isPending;
  if (isPending || !user) return <Loader explanation="Loading Bloodright" />;
  if (isError)
    return (
      <QueryError message="Unable to load Bloodright." onRetry={() => void refetch()} />
    );
  const options = data?.options ?? [];
  const purchased = data?.purchased ?? [];
  const activeIds = purchased.map(({ optionId }) => optionId);
  const shownOption = options.find((option) => option.id === selected?.id);
  const jutsus = [
    ...new Map(
      options.flatMap((option) =>
        option.jutsu ? [[option.jutsu.id, option.jutsu] as const] : [],
      ),
    ).values(),
  ];
  const select = (id: string, isKeyboard: boolean) => {
    purchase.reset();
    refund.reset();
    setSelected({ id, isKeyboard });
  };
  const close = () => {
    const id = selected?.id;
    setSelected(null);
    // Focus returns to the option the panel described.
    if (id)
      document
        .querySelector<HTMLElement>(`[data-bloodright-option="${CSS.escape(id)}"]`)
        ?.focus({ preventScroll: true });
  };
  const errors = (
    <>
      {[purchase.data, refund.data].map((result, index) =>
        result && !result.success ? (
          <p key={index} role="alert" className="text-destructive">
            {result.message}
          </p>
        ) : null,
      )}
    </>
  );
  return (
    <div className="space-y-4">
      {user.bloodline && (
        <div className="flex flex-wrap items-center justify-between gap-x-4">
          <div>
            <h3 className="text-lg leading-tight font-bold">{user.bloodline.name}</h3>
            <p className="text-muted-foreground text-sm">Rank {user.bloodline.rank}</p>
          </div>
          {!!options.length && (
            <NavTabs
              id="bloodrightView"
              label="Bloodright view"
              current={view}
              options={BLOODRIGHT_VIEWS}
              itemId={(option) => `bloodright-view-${option.toLowerCase()}`}
              setValue={setView}
            />
          )}
        </div>
      )}
      <p aria-live="polite">
        <b>
          {purchased.length} / {MAX_BLOODRIGHT_OPTIONS} active
        </b>{" "}
        · {data?.spent.toLocaleString()} Seichi Silver invested ·{" "}
        {user.seichiSilver.toLocaleString()} available
      </p>
      {!options.length && (
        <p>No Bloodright options are available for this bloodline.</p>
      )}
      {!!options.length && user.bloodline && view === "Picture" && (
        <BloodrightPicture
          bloodline={user.bloodline}
          options={options}
          activeIds={activeIds}
          selectedId={selected?.id ?? null}
          onSelect={select}
        />
      )}
      {(view === "List" || !user.bloodline) &&
        jutsus.map((jutsu) => (
          <section key={jutsu.id} className="space-y-3 rounded-lg border p-4">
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
              {options
                .filter((option) => option.jutsuId === jutsu.id)
                .map((option) => (
                  <button
                    type="button"
                    key={option.id}
                    aria-pressed={selected?.id === option.id}
                    data-bloodright-option={option.id}
                    className="bg-card hover:bg-accent aria-pressed:ring-foreground scroll-mb-[230px] space-y-1 rounded-md border p-3 text-left aria-pressed:ring-2"
                    onClick={(event) => {
                      event.currentTarget.scrollIntoView({ block: "nearest" });
                      select(option.id, event.detail === 0);
                    }}
                  >
                    <div className="flex justify-between gap-2">
                      <b>{option.name}</b>
                      {activeIds.includes(option.id) && (
                        <span className="text-primary">Active</span>
                      )}
                    </div>
                    <Gains option={option} />
                    <p className="text-muted-foreground text-sm">
                      {option.description}
                    </p>
                    <p className="text-muted-foreground text-sm">
                      {option.seichiSilverCost.toLocaleString()} Seichi Silver
                    </p>
                    {!isBloodrightCurrent(option.changes, jutsu.effects) && (
                      <p className="text-destructive text-sm">
                        Awaiting a content update
                      </p>
                    )}
                  </button>
                ))}
            </div>
          </section>
        ))}
      {shownOption && (
        <OptionPanel
          key={shownOption.id}
          option={shownOption}
          isOwned={activeIds.includes(shownOption.id)}
          isFull={purchased.length >= MAX_BLOODRIGHT_OPTIONS}
          isMutating={isMutating}
          silver={user.seichiSilver}
          takesFocus={!!selected?.isKeyboard}
          onActivate={() => purchase.mutate({ optionId: shownOption.id })}
          onRefund={() => refund.mutate({ optionId: shownOption.id })}
          onClose={close}
        >
          {errors}
        </OptionPanel>
      )}
      <p className="text-muted-foreground text-sm">
        Each option improves only its named jutsu and its evolutions and reskins. Flat
        increases apply first, then percentage increases add together. Bloodright is
        disabled in ranked combat. Changing bloodlines refunds all invested Silver.
      </p>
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
            onAccept={() => refund.mutate({ optionId: entry.optionId })}
          >
            Refund this option at its original purchase cost?
          </Confirm>
        ))}
      {!shownOption && errors}
    </div>
  );
};

/**
 * The chosen option with its one action. It stays above the page's bottom edge, clear of
 * the mobile navigation, so the picture lights up in view when the option is activated.
 */
const OptionPanel: React.FC<{
  option: BloodrightPlayerOption;
  isOwned: boolean;
  isFull: boolean;
  isMutating: boolean;
  silver: number;
  takesFocus: boolean;
  onActivate: () => void;
  onRefund: () => void;
  onClose: () => void;
  children: React.ReactNode;
}> = (props) => {
  const { option, isOwned, isFull, isMutating, silver, takesFocus } = props;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (takesFocus) heading.current?.focus({ preventScroll: true });
  }, [takesFocus]);
  const cost = option.seichiSilverCost;
  const isCurrent =
    !!option.jutsu && isBloodrightCurrent(option.changes, option.jutsu.effects);
  const obstacle = isOwned
    ? null
    : !isCurrent
      ? "Awaiting a content update"
      : isFull
        ? `All ${MAX_BLOODRIGHT_OPTIONS} are active. Refund one to make room.`
        : silver < cost
          ? `This costs ${cost.toLocaleString()} Seichi Silver and you have ${silver.toLocaleString()}.`
          : null;
  return (
    <section
      aria-label={option.name}
      className="bg-popover border-primary sticky bottom-[min(var(--game-bottom-nav-h,0px),calc(4.75rem+env(safe-area-inset-bottom)))] z-20 space-y-1 rounded-lg border-t-4 p-4 shadow-2xl"
      onKeyDown={(event) => {
        // Escape inside the refund confirmation closes that dialog alone.
        if (
          event.key === "Escape" &&
          event.currentTarget.contains(event.target as Node)
        )
          props.onClose();
      }}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h4 ref={heading} tabIndex={-1} className="text-lg font-bold outline-hidden">
            {option.name}
          </h4>
          <p className="text-sm">{option.jutsu?.name}</p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Close"
          className="-mt-2 -mr-2 h-11 w-11"
          onClick={props.onClose}
        >
          <X className="h-5 w-5" />
        </Button>
      </div>
      <Gains option={option} />
      <p className="text-muted-foreground text-sm italic">{option.description}</p>
      {props.children}
      <div className="flex items-center justify-between gap-3 pt-2">
        <p className={obstacle ? "text-destructive text-sm" : "text-sm"}>
          {obstacle ?? (isOwned ? "Active" : `${cost.toLocaleString()} Seichi Silver`)}
        </p>
        {isOwned ? (
          <Confirm
            disabled={isMutating}
            confirmDisabled={isMutating}
            title="Refund Bloodright option"
            button={
              <Button variant="outline" className="min-h-11" loading={isMutating}>
                Refund
              </Button>
            }
            onAccept={props.onRefund}
          >
            Remove this option and refund its original Seichi Silver cost?
          </Confirm>
        ) : (
          <Button
            className="min-h-11"
            disabled={!!obstacle}
            loading={isMutating}
            onClick={props.onActivate}
          >
            Activate
          </Button>
        )}
      </div>
    </section>
  );
};

/** What an option adds, such as "Afterburn +5%". */
const Gains: React.FC<{ option: BloodrightPlayerOption }> = ({ option }) => (
  <ul>
    {bloodrightGains(option.changes).map(({ label, amount }, index) => (
      <li key={index} className="font-semibold">
        {label} <span className="text-teal-700 dark:text-teal-300">{amount}</span>
      </li>
    ))}
  </ul>
);

const BLOODRIGHT_VIEWS = ["Picture", "List"] as const;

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
