"use client";

import { Cookie, PackageOpen } from "lucide-react";
import { api } from "@/app/_trpc/client";
import { Button, type ButtonProps } from "@/components/ui/button";
import type { Item } from "@/drizzle/schema";
import Confirm from "@/layout/Confirm";
import { formatQuestEntryCost } from "@/libs/questRun";

/** Inventory and travel both offer item grants. Only a quest can spend additional stacks. */
export function ConsumeItemButton(props: ConsumeItemButtonProps) {
  const grant = props.item.effects.find((effect) => effect.type === "noncombatquest");
  if (grant)
    return <QuestEntry key={grant.questId} {...props} questId={grant.questId} />;
  return (
    <Button
      variant={props.variant}
      disabled={props.disabled}
      onClick={() => props.onConsume()}
    >
      {props.isPack ? (
        <>
          <PackageOpen className="mr-2 h-5 w-5" aria-hidden />
          Open pack
        </>
      ) : (
        <>
          <Cookie className="mr-2 h-5 w-5" />
          Consume
        </>
      )}
    </Button>
  );
}

function QuestEntry({
  item,
  disabled,
  variant,
  questId,
  onConsume,
}: ConsumeItemButtonProps & { questId: string }) {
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
      button={
        <Button variant={variant} disabled={disabled} onClick={checkCost}>
          <Cookie className="mr-2 h-5 w-5" aria-hidden />
          Check entry cost
        </Button>
      }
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
  onConsume: (revision?: string) => void;
}
