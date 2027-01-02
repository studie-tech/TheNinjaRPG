"use client";

import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  PROFESSION_TASK_PAYOUT_PERCENT,
  PROFESSION_TASK_ROLL_LIMIT,
} from "@/drizzle/constants";
import { useProfessionTask } from "@/hooks/useSupplyRequest";
import Confirm from "@/layout/Confirm";
import ContentBox from "@/layout/ContentBox";
import Countdown from "@/layout/Countdown";
import Image from "@/layout/Image";
import Loader from "@/layout/Loader";
import { capitalizeFirstLetter } from "@/utils/string";
import { useRequiredUserInfo } from "@/utils/UserContext";

/** Review the day's profession target and confirm the exact item and reward totals. */
export const ProfessionTask = ({ navigation }: { navigation: React.ReactNode }) => {
  const { request, result, isSubmitting, submit, roll, isRolling, money } =
    useProfessionTask();
  const { timeDiff } = useRequiredUserInfo();
  const data = request.data;
  const task = data?.task;
  const owned = data?.owned ?? 0;
  const busy = isSubmitting || isRolling || request.isFetching || request.isError;
  const ready = !!task && owned >= task.quantity && !busy;
  const cost = task?.rollCost;
  const canRoll = cost != null && money != null && money >= cost && !busy;
  const terms = task && {
    taskDay: task.day,
    itemId: task.itemId,
    occupation: task.occupation,
    quantity: task.quantity,
    auctionMaxPrice: task.auctionMaxPrice,
    experience: task.experience,
    rolls: task.rolls,
  };
  const offerKey = JSON.stringify(terms);
  return (
    <ContentBox
      title="Tasks"
      subtitle="Daily profession task"
      defaultBackHref="/profile"
      topRightContent={navigation}
    >
      {request.isPending && <Loader explanation="Loading task" />}
      {request.isError && (
        <div role="alert">
          <p>Could not load your task. {request.error.message}</p>
          <Button onClick={() => void request.refetch()}>Try again</Button>
        </div>
      )}
      {data && (
        <div className="space-y-3">
          <p>
            Complete one task per day across all professions. Reset in{" "}
            <Countdown
              targetDate={data.nextResetAt}
              timeDiff={timeDiff}
              onFinish={() => void request.refetch()}
            />
            .
          </p>
          {task ? (
            <div className="bg-card space-y-4 rounded-lg border p-4">
              <div className="flex items-center gap-3">
                {task.image && (
                  <Image
                    src={task.image}
                    alt={task.name}
                    width={64}
                    height={64}
                    className="rounded-md"
                  />
                )}
                <div>
                  <p className="text-muted-foreground text-sm">
                    {capitalizeFirstLetter(task.occupation)} · {task.rank}
                  </p>
                  <h3 className="text-lg font-semibold">
                    Turn in {task.quantity} × {task.name}
                  </h3>
                  <p className="text-muted-foreground">
                    {task.occupation === "CRAFTING"
                      ? "Craft this item in the Occupation tab."
                      : task.occupation === "HUNTER"
                        ? `Hunting contract · ${task.source}`
                        : `Gathering quest · ${task.source}`}
                  </p>
                </div>
              </div>
              <div className="space-y-1">
                <p className="font-medium">
                  {owned.toLocaleString()} / {task.quantity} carried
                </p>
                <Progress value={Math.min(100, (100 * owned) / task.quantity)} />
                <p className="text-muted-foreground text-sm">
                  Only finished, unequipped and unmodified items in your inventory
                  count.
                </p>
              </div>
              <div className="bg-muted rounded-md p-3">
                <p className="font-semibold">
                  {task.experience.toLocaleString()} {task.occupation.toLowerCase()} EXP
                  · {task.ryo.toLocaleString()} Ryo · {task.silver} Seichi Silver
                </p>
                <p className="text-muted-foreground text-sm">
                  Earn {PROFESSION_TASK_PAYOUT_PERCENT}% of the base EXP for obtaining
                  these items and {PROFESSION_TASK_PAYOUT_PERCENT}% of their maximum
                  auction value.
                </p>
              </div>
              <div className="flex flex-wrap gap-2" key={offerKey}>
                <Confirm
                  title="Complete daily task?"
                  button={<Button disabled={!ready}>Turn in items</Button>}
                  disabled={!ready}
                  isLoading={isSubmitting}
                  tone="destructive"
                  proceed_label="Turn in items"
                  onAccept={() => {
                    if (ready && terms) submit(terms);
                  }}
                >
                  Permanently exchange {task.quantity} × {task.name} for{" "}
                  {task.experience.toLocaleString()} {task.occupation.toLowerCase()}{" "}
                  EXP, {task.ryo.toLocaleString()} Ryo and {task.silver} Seichi Silver?
                  This completes your task for today.
                </Confirm>
                <Confirm
                  title="Roll a new mission?"
                  button={
                    <Button variant="outline" disabled={!canRoll}>
                      Roll Mission
                    </Button>
                  }
                  disabled={!canRoll}
                  isLoading={isRolling}
                  confirmDisabled={!canRoll}
                  proceed_label="Roll Mission"
                  onAccept={() => {
                    if (canRoll && terms) roll({ ...terms, rollCost: cost });
                  }}
                >
                  Spend {cost?.toLocaleString()} Ryo to replace the mission for{" "}
                  {task.name}? This uses one of your daily rolls.
                </Confirm>
              </div>
              <p className="text-muted-foreground text-sm">
                {task.rolls >= PROFESSION_TASK_ROLL_LIMIT ? (
                  "You have used all of today's rolls."
                ) : cost == null ? (
                  "No other mission is available at your rank."
                ) : (
                  <>
                    Next roll costs {cost.toLocaleString()} Ryo.{" "}
                    {PROFESSION_TASK_ROLL_LIMIT - task.rolls} of{" "}
                    {PROFESSION_TASK_ROLL_LIMIT} rolls left today across all
                    professions.
                    {money != null && money < cost && " You do not have enough Ryo."}
                  </>
                )}
              </p>
            </div>
          ) : (
            <p className="rounded-md border p-3">
              {data.blocked ??
                "No task is available for your current profession and rank. You can try another occupation."}
            </p>
          )}
        </div>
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
