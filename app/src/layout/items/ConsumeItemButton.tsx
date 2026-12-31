"use client";

import { Cookie, PackageOpen } from "lucide-react";
import type { ReactElement } from "react";
import { api } from "@/app/_trpc/client";
import { Button, type ButtonProps } from "@/components/ui/button";
import type { Item } from "@/drizzle/schema";
import { useSingleFlight } from "@/hooks/useSingleFlight";
import Confirm from "@/layout/Confirm";
import { formatQuestEntryCost } from "@/libs/questRun";

/** Inventory and travel both offer item grants. Only a quest can spend additional stacks. */
export function ConsumeItemButton(props: ConsumeItemButtonProps) {
  const grant = props.item.effects.find((effect) => effect.type === "noncombatquest");
  if (grant)
    return <QuestEntry key={grant.questId} {...props} questId={grant.questId} />;
  if (props.item.effects.some((effect) => effect.type === "rollbloodline")) {
    return <BloodlineRoll key={props.item.name} {...props} />;
  }
  return consumeTrigger(props, () => props.onConsume());
}

function consumeTrigger(
  { renderButton, variant, disabled, isPack }: ConsumeItemButtonProps,
  onClick: () => void,
  checksCost = false,
) {
  if (renderButton) return renderButton(onClick, checksCost);
  const Icon = isPack ? PackageOpen : Cookie;
  return (
    <Button variant={variant} disabled={disabled} onClick={onClick}>
      <Icon className="mr-2 h-5 w-5" aria-hidden />
      {checksCost ? "Check entry cost" : isPack ? "Open pack" : "Consume"}
    </Button>
  );
}

function BloodlineRoll(props: ConsumeItemButtonProps) {
  const { item, disabled, onConsume } = props;
  // A second activation can arrive before the item mutation reports pending.
  const { claim, release } = useSingleFlight();
  return (
    <Confirm
      title={`Use ${item.name}?`}
      proceed_label="Use and roll"
      disabled={disabled}
      confirmDisabled={disabled}
      onAccept={() => {
        if (!disabled && claim()) onConsume();
      }}
      triggerAsChild
      guardsSecondPress
      button={consumeTrigger(props, () => release())}
    >
      <BloodlineWarning item={item} />
    </Confirm>
  );
}

export function BloodlineWarning({ item }: Pick<ConsumeItemButtonProps, "item">) {
  const rolls = item.effects.filter((effect) => effect.type === "rollbloodline");
  if (!rolls.length) return null;
  const guaranteed = rolls.some((roll) => roll.power === 100);
  return (
    <>
      <p>
        {rolls
          .map(({ rank, power }) =>
            power === 100
              ? `Guaranteed random ${rank}-rank bloodline.`
              : `${power}% chance of a random ${rank}-rank bloodline.`,
          )
          .join(" ")}
      </p>
      <p className="font-semibold">
        {rolls.length === 1
          ? "A successful roll replaces your current bloodline."
          : "The last successful roll replaces your current bloodline."}
      </p>
      <p>
        {guaranteed
          ? "You’ll use one item."
          : rolls.length === 1
            ? "You’ll use one item even if the roll fails."
            : "You’ll use one item even if all rolls fail."}
      </p>
    </>
  );
}

function QuestEntry(props: ConsumeItemButtonProps & { questId: string }) {
  const { item, disabled, questId, onConsume } = props;
  const { data, isFetching, isError, refetch } = api.quests.specialEntry.useQuery(
    { id: questId },
    { enabled: false, retry: false },
  );
  const checkCost = () => void refetch();
  const ready = !isFetching && !isError && data;
  return (
    <Confirm
      title={ready ? `Start ${ready.name}?` : "Quest entry"}
      className="text-xl leading-snug sm:text-lg"
      proceed_label="Spend and start"
      disabled={disabled}
      confirmDisabled={disabled || !ready}
      onAccept={() => {
        if (ready) onConsume(ready.revision);
      }}
      triggerAsChild
      guardsSecondPress
      button={consumeTrigger(props, checkCost, true)}
    >
      {isFetching ? (
        <p role="status">Checking entry cost…</p>
      ) : ready ? (
        <>
          <p>You’ll spend these items as soon as you start.</p>
          <ul className="font-semibold">
            {[{ name: item.name, quantity: 1 }, ...ready.extra].map((charge) => (
              <li key={charge.name}>{formatQuestEntryCost([charge])}</li>
            ))}
          </ul>
          <BloodlineWarning item={item} />
          <p>Leaving or losing the quest won’t return these items.</p>
          {ready.isolated && (
            <p>Outside activities are blocked until you finish or abandon this run.</p>
          )}
        </>
      ) : (
        <div>
          <p role="alert">
            {isError ? "Could not check the cost." : "This quest is unavailable."} No
            items were spent.
          </p>
          <Button variant="outline" onClick={checkCost}>
            Check again
          </Button>
        </div>
      )}
    </Confirm>
  );
}

interface ConsumeItemButtonProps {
  item: Pick<Item, "name" | "effects">;
  isPack?: boolean;
  disabled: boolean;
  variant?: ButtonProps["variant"];
  /** Use the host’s action layout while sharing the confirmation and quote logic. */
  renderButton?: (onClick: () => void, checksCost: boolean) => ReactElement;
  onConsume: (revision?: string) => void;
}
