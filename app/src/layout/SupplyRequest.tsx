"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { NumberInput, validateNumberInputs } from "@/components/ui/number-input";
import {
  SUPPLY_REQUEST_BUNDLE_SIZE,
  SUPPLY_REQUEST_DAILY_LIMIT,
  SUPPLY_REQUEST_EXPERIENCE,
  SUPPLY_REQUEST_PAYOUT_PERCENT,
} from "@/drizzle/constants";
import { useSupplyRequest } from "@/hooks/useSupplyRequest";
import Confirm from "@/layout/Confirm";
import ContentBox from "@/layout/ContentBox";
import Countdown from "@/layout/Countdown";
import Image from "@/layout/Image";
import Loader from "@/layout/Loader";
import { getSupplyRequestReward } from "@/libs/supplyRequest";
import { useRequiredUserInfo } from "@/utils/UserContext";

/** Submit a single carried stack for profession rewards. */
export const SupplyRequest = ({ navigation }: { navigation?: React.ReactNode }) => {
  const { request, result, isSubmitting, submit } = useSupplyRequest();
  const { timeDiff } = useRequiredUserInfo();
  const inputsRef = useRef<HTMLDivElement>(null);
  const [selectedId, setSelectedId] = useState("");
  const [quantity, setQuantity] = useState(SUPPLY_REQUEST_BUNDLE_SIZE);
  const data = request.data;
  const selected = data?.stacks.find((stack) => stack.id === selectedId);
  const reward = selected
    ? getSupplyRequestReward(selected.auctionMaxPrice, quantity)
    : undefined;
  const valid =
    !!selected &&
    quantity >= SUPPLY_REQUEST_BUNDLE_SIZE &&
    quantity <= selected.quantity &&
    quantity % SUPPLY_REQUEST_BUNDLE_SIZE === 0;
  const profession = data?.occupation?.toLowerCase() ?? "profession";
  const stackRule = `Only carried stacks of ${SUPPLY_REQUEST_BUNDLE_SIZE} or more show here (not stored at home, equipped or listed at auction).`;

  return (
    <ContentBox
      title="Supply Request"
      subtitle="Daily profession supplies"
      defaultBackHref="/profile"
      topRightContent={navigation}
    >
      <p className="mb-3">
        Submit one stack matching your active profession in complete bundles of{" "}
        {SUPPLY_REQUEST_BUNDLE_SIZE} items. Earn {SUPPLY_REQUEST_PAYOUT_PERCENT}% of its
        auction maximum in Ryo and {SUPPLY_REQUEST_EXPERIENCE.toLocaleString()}{" "}
        profession EXP per bundle. All professions share the daily limit.
      </p>
      {request.isPending && <Loader explanation="Loading supplies" />}
      {request.isError && (
        <div role="alert">
          <p>Could not load supplies. {request.error.message}</p>
          <Button onClick={() => void request.refetch()}>Try again</Button>
        </div>
      )}
      {data && (
        <>
          <p className="mb-3">
            <strong>
              {data.remaining} of {SUPPLY_REQUEST_DAILY_LIMIT} requests left
            </strong>{" "}
            · {data.occupation ?? "No profession"} · Reset in{" "}
            <Countdown
              targetDate={data.nextResetAt}
              timeDiff={timeDiff}
              onFinish={() => void request.refetch()}
            />
            .
          </p>
          {data.blocked && <p className="rounded-md border p-3">{data.blocked}</p>}
          {!data.blocked && (
            <>
              {data.stacks.length === 0 && (
                <p className="rounded-md border p-3">
                  No eligible supplies. {stackRule} Stacks must match your profession,
                  have an auction maximum price and be plain copies (not upgraded,
                  imbued or still being crafted).
                </p>
              )}
              {data.stacks.length > 0 && (
                <div className="space-y-3" ref={inputsRef}>
                  <label className="block" htmlFor="supply-stack">
                    Supply stack
                  </label>
                  <select
                    id="supply-stack"
                    aria-describedby="supply-stack-hint"
                    className="bg-background w-full rounded-md border p-2"
                    value={selectedId}
                    disabled={isSubmitting}
                    onChange={(event) => {
                      setSelectedId(event.target.value);
                      setQuantity(SUPPLY_REQUEST_BUNDLE_SIZE);
                    }}
                  >
                    <option value="">Choose one stack</option>
                    {data.stacks.map((stack) => (
                      <option key={stack.id} value={stack.id}>
                        {`${stack.name}${stack.retired ? " (retired)" : ""} — ${stack.quantity.toLocaleString()} carried`}
                      </option>
                    ))}
                  </select>
                  <p id="supply-stack-hint" className="text-muted-foreground text-sm">
                    {stackRule}
                  </p>
                  {selected && (
                    <>
                      <div className="flex items-center gap-3">
                        {selected.image && (
                          <Image
                            src={selected.image}
                            alt={selected.name}
                            width={64}
                            height={64}
                            className="rounded-md"
                          />
                        )}
                        <div>
                          <p className="font-bold">
                            {selected.name}
                            {selected.retired ? " (retired)" : ""}
                          </p>
                          {selected.retired && (
                            <p className="text-muted-foreground text-sm">
                              No longer obtainable, but you can still hand it in.
                            </p>
                          )}
                          <p>
                            Auction maximum: {selected.auctionMaxPrice.toLocaleString()}{" "}
                            Ryo per item
                          </p>
                        </div>
                      </div>
                      <label className="block" htmlFor="supply-quantity">
                        Quantity (multiples of {SUPPLY_REQUEST_BUNDLE_SIZE})
                      </label>
                      <div className="flex gap-2">
                        <NumberInput
                          id="supply-quantity"
                          inputMode="numeric"
                          min={SUPPLY_REQUEST_BUNDLE_SIZE}
                          max={selected.quantity}
                          step={SUPPLY_REQUEST_BUNDLE_SIZE}
                          value={quantity}
                          disabled={isSubmitting}
                          onValueChange={setQuantity}
                        />
                        <Button
                          variant="outline"
                          disabled={isSubmitting}
                          onClick={() =>
                            setQuantity(
                              Math.floor(
                                selected.quantity / SUPPLY_REQUEST_BUNDLE_SIZE,
                              ) * SUPPLY_REQUEST_BUNDLE_SIZE,
                            )
                          }
                        >
                          Max
                        </Button>
                      </div>
                      {!valid && (
                        <p role="alert">
                          Choose complete bundles up to{" "}
                          {Math.floor(selected.quantity / SUPPLY_REQUEST_BUNDLE_SIZE) *
                            SUPPLY_REQUEST_BUNDLE_SIZE}{" "}
                          items.
                        </p>
                      )}
                      {valid && reward && (
                        <p>
                          You receive <strong>{reward.ryo.toLocaleString()} Ryo</strong>{" "}
                          and{" "}
                          <strong>
                            {reward.experience.toLocaleString()} {profession} EXP
                          </strong>
                          . {selected.quantity - quantity} items remain.
                        </p>
                      )}
                      <Confirm
                        title="Submit supplies?"
                        button={
                          <Button disabled={!valid || isSubmitting}>
                            Submit supplies
                          </Button>
                        }
                        disabled={!valid || isSubmitting}
                        isLoading={isSubmitting}
                        tone="destructive"
                        proceed_label="Submit supplies"
                        onAccept={() => {
                          if (
                            valid &&
                            data.occupation &&
                            validateNumberInputs(inputsRef.current)
                          )
                            submit({
                              userItemId: selected.id,
                              quantity,
                              expectedQuantity: selected.quantity,
                              expectedUpdatedAt: selected.updatedAt,
                              occupation: data.occupation,
                              auctionMaxPrice: selected.auctionMaxPrice,
                            });
                        }}
                      >
                        {valid && reward
                          ? `Permanently exchange ${quantity.toLocaleString()}x ${selected.name} for ${reward.ryo.toLocaleString()} Ryo and ${reward.experience.toLocaleString()} ${profession} EXP? This uses one of your remaining requests.`
                          : "Review your supplies before submitting."}
                      </Confirm>
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </>
      )}
      {result && (
        <p
          role={result.success ? "status" : "alert"}
          className="mt-3 rounded-md border p-3"
        >
          {result.message}
        </p>
      )}
    </ContentBox>
  );
};
