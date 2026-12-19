import { FlaskConical, Scissors, Star } from "lucide-react";
import { startTransition, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import {
  BLOODLINE_COST,
  REMOVAL_COST,
  ROLL_CHANCE_PERCENTAGE,
} from "@/drizzle/constants";
import type { Bloodline } from "@/drizzle/schema";
import BloodFiltering, { getFilter, useFiltering } from "@/layout/BloodlineFiltering";
import { ActionSelector } from "@/layout/CombatActions";
import Confirm from "@/layout/Confirm";
import ContentBox from "@/layout/ContentBox";
import ItemWithEffects from "@/layout/ItemWithEffects";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import NavTabs from "@/layout/NavTabs";
import { RepPurchaseConfirmModal } from "@/layout/RepPurchaseConfirmModal";
import { showMutationToast } from "@/libs/toast";
import type { UserWithRelations } from "@/routers/profile";
import { useRequiredUserDataSelector, useRequiredUserInfo } from "@/utils/UserContext";

/**
 * Show Current bloodline & let user remove it
 */
interface PurchaseBloodlineProps {
  initialBreak?: boolean;
}

/**
 * Let user purchase a new bloodline
 */
export const PurchaseBloodline: React.FC<PurchaseBloodlineProps> = (props) => {
  const utils = api.useUtils();
  // State
  const {
    data: userData,
    prepareUserUpdate,
    updateUser,
  } = useRequiredUserDataSelector(selectBloodlineBuyer);
  const [bloodline, setBloodline] = useState<Bloodline | undefined>(undefined);
  const [isOpen, setIsOpen] = useState<boolean>(false);

  const [compare, setCompare] = useState(false);
  const access = api.bloodline.compareAccess.useQuery(undefined, {
    enabled: compare,
    staleTime: 0,
  });
  const info = access.data;
  // Two-level filtering
  const state = useFiltering("A");

  // Fetch data
  const { data: bloodlines, isFetching } = api.bloodline.getAll.useInfiniteQuery(
    { ...getFilter(state), limit: 500 },
    {
      getNextPageParam: (lastPage) => lastPage.nextCursor,
      placeholderData: (previousData) => previousData,
    },
  );
  const allBloodlines = bloodlines?.pages
    .flatMap((page) => page.data)
    .filter((b) => !b.villageId || b.villageId === userData?.villageId);

  // Mutations
  const { mutate: purchase, isPending: isPurchasing } =
    api.bloodline.purchaseBloodline.useMutation({
      onMutate: prepareUserUpdate,
      onSuccess: async (data, _variables, revision) => {
        showMutationToast(data, { hideSuccess: true });
        if (data.success)
          await Promise.all([
            updateUser(data, { revision }),
            utils.bloodright.get.invalidate(),
          ]);
      },
      // A rejection can mean the bloodline or battle status changed since the profile loaded.
      onSettled: (data, error) => {
        setIsOpen(false);
        if (error || !data?.success)
          return updateUser(undefined, { revision: undefined });
      },
    });

  // Derived calculations
  const rank = state.rank === "None" ? "D" : state.rank;
  const cost = BLOODLINE_COST[rank];
  const canAfford = userData?.reputationPoints && userData.reputationPoints >= cost;

  return (
    <ContentBox
      id="tutorial-bloodline-purchase"
      title="Bloodline"
      subtitle="Purchase special abilities"
      initialBreak={props.initialBreak}
      topRightContent={
        <div className="flex flex-row gap-2">
          <NavTabs
            current={state.rank}
            options={["D", "C", "B", "A"]}
            setValue={state.setRank}
            className="min-w-[32px] text-center"
          />
          <BloodFiltering state={state} limitRanks={["D", "C", "B", "A"]} />
        </div>
      }
    >
      {userData && (
        <div className="pb-2">
          <p className="pb-2">
            {rank}-rank bloodline costs <b>{cost} reputation points</b>. You have{" "}
            <span className={`${!canAfford ? "text-red-500" : ""} font-bold`}>
              {userData.reputationPoints} points.{" "}
            </span>
          </p>
          <details
            className="mb-2 open:rounded-md open:border open:bg-popover open:p-3"
            onToggle={(e) => setCompare(e.currentTarget.open)}
          >
            <summary className="text-primary cursor-pointer font-semibold">
              How do I get a bloodline?
            </summary>
            {access.isError ? (
              <Button onClick={() => void access.refetch()}>Retry comparison</Button>
            ) : access.isFetching ? (
              <Loader explanation="Checking eligibility" />
            ) : info ? (
              <div className="mt-2 space-y-2 text-sm">
                <p>
                  <b>Choose your bloodline · {cost + info.removal} points</b>
                  <br />
                  Choose an available {rank}-rank bloodline below. You get exactly the
                  one you select.
                  {userData.bloodlineId &&
                    ` Removing your current bloodline first costs ${info.removal} points.`}
                </p>
                {info.rolls.some((r) => r.rank === rank) ? (
                  <div className="space-y-2 border-t pt-2">
                    <p>
                      <b>Try a random bloodline</b>
                      <br />
                      Use an item instead of choosing. This is called a “roll” because
                      the game picks a result at random.
                    </p>
                    {info.rolls
                      .filter((r) => r.rank === rank)
                      .map((r) => (
                        <div key={r.name}>
                          <b>
                            {r.name} · {r.price} points · Level {r.level}+
                          </b>
                          {r.pool.length ? (
                            <>
                              <p>
                                {r.chance === 100
                                  ? `You always get a ${rank}-rank bloodline.`
                                  : `${r.chance}% chance to get a ${rank}-rank bloodline. Otherwise you get none.`}{" "}
                                Each of the {r.pool.length} possible bloodlines has a{" "}
                                {Number((r.chance / r.pool.length).toPrecision(3))}%
                                chance.
                              </p>
                              <details>
                                <summary className="text-primary cursor-pointer font-semibold">
                                  See {r.pool.length} possible results
                                </summary>
                                <p>{r.pool.join(", ")}</p>
                                <p>
                                  Your village and past rolls affect this list.
                                  Bloodlines you’ve rolled least often come up first.
                                </p>
                              </details>
                            </>
                          ) : (
                            <p>No bloodlines are available to you for this roll.</p>
                          )}
                        </div>
                      ))}
                  </div>
                ) : (
                  <p>
                    No random bloodline items for this rank are on sale for reputation
                    points.
                  </p>
                )}
                {info.owned.length > 0 && (
                  <details className="border-t pt-2">
                    <summary className="text-primary cursor-pointer font-semibold">
                      Switch to a bloodline you own · {info.swap} points
                    </summary>
                    {info.cooldown && <p>Available in {info.cooldown}.</p>}
                    <p>{info.owned.join(", ")}</p>
                  </details>
                )}
                <p className="border-t pt-2">
                  An optional skill reset costs {info.reset} points. Earn reputation
                  points by voting or claiming activity rewards.
                </p>
              </div>
            ) : (
              <p>Comparison unavailable.</p>
            )}
          </details>
          {!canAfford && (
            <Link href="/points">
              <Button className="w-full" decoration="gold" animation="pulse">
                <Star className="mr-2 h-6 w-6" />
                Purchase Reputation Points
              </Button>
            </Link>
          )}
        </div>
      )}

      {!isFetching && (
        <ActionSelector
          items={allBloodlines}
          selectedId={bloodline?.id}
          showBgColor={false}
          showLabels={true}
          gridClassNameOverwrite="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-7"
          onClick={(id) => {
            // Restyles every tile and mounts the modal; kept off the tap's next paint.
            startTransition(() => {
              if (id === bloodline?.id) {
                setBloodline(undefined);
                setIsOpen(false);
              } else {
                setBloodline(allBloodlines?.find((b) => b.id === id));
                setIsOpen(true);
              }
            });
          }}
        />
      )}
      {isFetching && <Loader explanation="Loading bloodlines" />}
      {isOpen && userData && bloodline && (
        <RepPurchaseConfirmModal
          item={bloodline}
          cost={cost}
          reputationPoints={userData.reputationPoints}
          verb="Buy"
          isPending={isPurchasing}
          pendingLabel={`Purchasing ${bloodline.name}`}
          isOpen={isOpen}
          setIsOpen={setIsOpen}
          onBuy={(item) => purchase({ bloodlineId: item.id })}
        />
      )}
    </ContentBox>
  );
};

/**
 * Show Current bloodline & let user remove it
 */
interface CurrentBloodlineProps {
  bloodlineId: string;
  initialBreak?: boolean;
}

export const CurrentBloodline: React.FC<CurrentBloodlineProps> = (props) => {
  const utils = api.useUtils();
  // Get current bloodline
  const {
    data: userData,
    prepareUserUpdate,
    updateUser,
  } = useRequiredUserDataSelector(selectBloodlineBuyer);
  const { data, isFetching } = api.bloodline.get.useQuery(
    { id: props.bloodlineId },
    {},
  );

  // Mutations
  const { mutate: remove, isPending: isRemoving } =
    api.bloodline.removeBloodline.useMutation({
      onMutate: prepareUserUpdate,
      // A rejection can mean the bloodline or battle status changed since the profile loaded.
      onSettled: (data, error) => {
        if (error || !data?.success)
          return updateUser(undefined, { revision: undefined });
      },
      onSuccess: async (data, _variables, revision) => {
        showMutationToast(data, { hideSuccess: true });
        if (data.success) {
          await Promise.all([
            updateUser(data, { revision }),
            utils.bloodright.get.invalidate(),
          ]);
        }
      },
    });

  // Can afford removing
  const canAfford =
    userData?.reputationPoints && userData.reputationPoints >= REMOVAL_COST;

  return (
    <ContentBox
      title="Bloodline"
      subtitle="Genetic Details"
      initialBreak={props.initialBreak}
    >
      {(isFetching || isRemoving) && <Loader explanation="Loading bloodline" />}
      {!isFetching && data && userData && (
        <>
          <ItemWithEffects item={data} key={data.id} />
          <Confirm
            title="Bloodline Removal"
            proceed_label={
              canAfford
                ? `Remove for ${REMOVAL_COST} reps`
                : `Need ${REMOVAL_COST - userData.reputationPoints} more reps`
            }
            isValid={!isFetching}
            button={
              <Button id="check" className="w-full">
                <Scissors className="mr-2 h-6 w-6" />
                Remove Bloodline
              </Button>
            }
            onAccept={(e) => {
              e.preventDefault();
              if (canAfford) remove();
            }}
          >
            <p>
              Confirm using <b>{REMOVAL_COST} reputation points</b> to have the doctors
              at the hospital remove your bloodline.
            </p>
          </Confirm>
        </>
      )}
    </ContentBox>
  );
};

/**
 * Component for rolling a new bloodline
 */
interface RollBloodlineProps {
  refetch: () => void;
  initialBreak?: boolean;
}
export const RollBloodline: React.FC<RollBloodlineProps> = (props) => {
  const utils = api.useUtils();
  const { prepareUserUpdate, updateUser } = useRequiredUserInfo();
  // State
  const { mutate: roll, isPending: isRolling } = api.bloodline.roll.useMutation({
    onMutate: prepareUserUpdate,
    onSettled: (_data, error) => {
      if (error) return updateUser(undefined, { revision: undefined });
    },
    onSuccess: async (data, _variables, revision) => {
      props.refetch();
      showMutationToast({ ...data, title: "Bloodline Roll" });
      if (data.success || data.actionNotice) {
        await Promise.all([
          updateUser(data, { revision }),
          data.success ? utils.bloodright.get.invalidate() : undefined,
        ]);
      }
    },
  });

  return (
    <div className="p-3">
      {isRolling && <Loader explanation="Rolling bloodline" />}
      <Confirm
        title="Confirm Roll - Check Genetics"
        proceed_label="Roll"
        isValid={!isRolling}
        button={
          <Button id="check" className="w-full">
            <FlaskConical className="mr-2 h-6 w-6" />
            Talk with Bloodline Experts
          </Button>
        }
        onAccept={(e) => {
          e.preventDefault();
          roll();
        }}
      >
        <p>
          You are about to get your genetics checked to see if you have a bloodline.
          Statistically, the chances for the different ranks of bloodlines are:
        </p>
        <ul className="pt-3 pl-5">
          <li>S-Ranked: {ROLL_CHANCE_PERCENTAGE.S * 100}%</li>
          <li>A-Ranked: {ROLL_CHANCE_PERCENTAGE.A * 100}%</li>
          <li>B-Ranked: {ROLL_CHANCE_PERCENTAGE.B * 100}%</li>
          <li>C-Ranked: {ROLL_CHANCE_PERCENTAGE.C * 100}%</li>
        </ul>
        <p className="pt-3">
          <b>NOTE:</b> If you have an existing bloodline it will be replaced in the
          event a bloodline would be rewarded, if no bloodline would be rewarded your
          previous bloodline will not be removed.
        </p>
      </Confirm>
    </div>
  );
};

/** Subscribe bloodline purchase controls to village and point-balance changes. */
const selectBloodlineBuyer = (user: NonNullable<UserWithRelations>) => ({
  bloodlineId: user.bloodlineId,
  villageId: user.villageId,
  reputationPoints: user.reputationPoints,
});
