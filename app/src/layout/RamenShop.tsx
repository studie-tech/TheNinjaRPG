"use client";

import { useState } from "react";
import { api } from "@/app/_trpc/client";
import {
  IMG_RAMEN_LARGE,
  IMG_RAMEN_MEDIUM,
  IMG_RAMEN_SMALL,
  IMG_RAMEN_WELCOME,
} from "@/drizzle/constants";
import { useTutorialStep } from "@/hooks/tutorial";
import { useSectorVillage } from "@/hooks/useSectorVillage";
import BanInfo from "@/layout/BanInfo";
import ContentBox from "@/layout/ContentBox";
import Image from "@/layout/Image";
import Loader from "@/layout/Loader";
import { PageBanner, usePageArt } from "@/layout/PageArt";
import { showMutationToast } from "@/libs/toast";
import type { UserWithRelations } from "@/routers/profile";
import type { RamenOption } from "@/utils/ramen";
import { calcRamenPrice, getRamenHealPercentage } from "@/utils/ramen";
import { useAwake } from "@/utils/routing";
import { formatAmount } from "@/utils/string";
import { useRequiredUserData } from "@/utils/UserContext";
import type { BoostStructure } from "@/utils/village";
import { isWorldWarRival } from "@/utils/village";

interface RamenShopProps {
  initialBreak?: boolean;
  defaultBackHref?: string;
  /** Replaces the default subtitle where the shop sits inside another feature. */
  subtitle?: string;
  showImage?: boolean;
}

const RamenShop: React.FC<RamenShopProps> = (props) => {
  return (
    <ContentBox
      title="Ramen Shop"
      subtitle={props.subtitle ?? "Healthy food to regain chakra & stamina"}
      defaultBackHref={props.defaultBackHref}
      padding={false}
      initialBreak={props.initialBreak}
    >
      <RamenMenu showImage={props.showImage} />
    </ContentBox>
  );
};

export default RamenShop;

/** Food menu of the ramen shop, optionally under its welcome banner. */
export const RamenMenu = ({ showImage }: RamenMenuProps) => {
  const { data: userData, prepareUserUpdate, updateUser } = useRequiredUserData();
  const { sectorVillage, isLoading } = useSectorVillage(userData);
  const { completeTutorialAction } = useTutorialStep();
  const [purchaseError, setPurchaseError] = useState<string | null>(null);

  const { mutate, isPending } = api.village.buyFood.useMutation({
    onMutate: () => {
      setPurchaseError(null);
      return prepareUserUpdate();
    },
    onSuccess: async (data, _variables, revision) => {
      showMutationToast(data, { hideSuccess: true });
      if (!data.success) setPurchaseError(data.message);
      if (!data.success && data.userRecovery) await updateUser(data, { revision });
      if (data.success && userData) {
        await updateUser(data, { revision });
        void completeTutorialAction("buyRamen");
      }
    },
    onError: (error) => setPurchaseError(error.message),
  });

  useAwake(userData, { allowActionRecovery: true });

  if (!userData) return <Loader explanation="Loading userdata" />;
  if (userData.isBanned) return <BanInfo />;
  if (isLoading) return <Loader explanation="Loading ramen shop" />;
  if (sectorVillage && isWorldWarRival(userData, sectorVillage.id)) {
    return (
      <p id="tutorial-ramen-menu" role="status" className="p-3 text-center text-sm">
        {userData.isOutlaw
          ? `${sectorVillage.name} is a World War rival. Visit a ramen shop in your settlement or a safe zone.`
          : "You cannot buy ramen in an enemy village during a World War. Leave this sector to eat."}
      </p>
    );
  }

  const isFull =
    userData.curStamina >= userData.maxStamina &&
    userData.curChakra >= userData.maxChakra;

  return (
    <>
      {showImage && (
        <PageBanner
          src={IMG_RAMEN_WELCOME}
          alt="Ramen shop"
          height={221}
          priority={false}
        />
      )}
      {purchaseError && (
        <p role="alert" className="px-3 text-destructive text-sm">
          {purchaseError}
        </p>
      )}
      {isFull && !isPending && (
        <p
          role="status"
          className="px-3 pt-3 text-center text-muted-foreground text-sm"
        >
          Your stamina and chakra are full. Come back after training or battle.
        </p>
      )}
      {isPending && <Loader explanation="Purchasing food" />}
      <div
        id="tutorial-ramen-menu"
        className={`grid grid-cols-3 p-3 text-center font-bold italic ${isPending ? "hidden" : ""}`}
      >
        <MenuEntry
          title="Small Bowl"
          entry="small"
          image={IMG_RAMEN_SMALL}
          userData={userData}
          structures={sectorVillage?.structures}
          isPending={isPending}
          onPurchase={() => mutate({ ramen: "small" })}
        />
        <MenuEntry
          title="Medium Bowl"
          entry="medium"
          image={IMG_RAMEN_MEDIUM}
          userData={userData}
          structures={sectorVillage?.structures}
          isPending={isPending}
          onPurchase={() => mutate({ ramen: "medium" })}
        />
        <MenuEntry
          title="Large Bowl"
          entry="large"
          image={IMG_RAMEN_LARGE}
          userData={userData}
          structures={sectorVillage?.structures}
          isPending={isPending}
          onPurchase={() => mutate({ ramen: "large" })}
        />
      </div>
    </>
  );
};

type RamenMenuProps = {
  showImage?: boolean;
};

interface MenuEntryProps {
  title: string;
  entry: RamenOption;
  image: string;
  userData: NonNullable<UserWithRelations>;
  structures?: BoostStructure[];
  isPending: boolean;
  onPurchase: () => void;
}

const MenuEntry: React.FC<MenuEntryProps> = (props) => {
  // Destructure
  const { title, entry, image, userData, isPending, onPurchase } = props;
  const showArt = usePageArt();

  // Convenience
  const healPerc = getRamenHealPercentage(entry);
  const cost = calcRamenPrice(entry, userData, props.structures);

  // Checks
  const canAfford = userData.money >= cost;
  const dSP = (100 * (userData.maxStamina - userData.curStamina)) / userData.maxStamina;
  const dCP = (100 * (userData.maxChakra - userData.curChakra)) / userData.maxChakra;
  const noDiff = dSP === 0 && dCP === 0;

  // Click handler

  const isUnavailable = !canAfford || noDiff;

  return (
    <button
      type="button"
      className={`text-center ${showArt ? "" : "bg-card enabled:hover:bg-accent mx-1 rounded-lg border p-2 not-italic"} ${isUnavailable ? "cursor-not-allowed" : "hover:cursor-pointer"}`}
      disabled={isPending || isUnavailable}
      onClick={onPurchase}
      aria-describedby={`ramen-${entry}-availability`}
    >
      {showArt && (
        <Image
          alt={title}
          src={image}
          width={256}
          height={256}
          className={isUnavailable ? "opacity-50 grayscale" : "hover:opacity-30"}
        />
      )}
      <p>{title}</p>
      <p className="text-success">+{healPerc.toFixed()}% SP/CP</p>
      <p className="text-destructive">-{formatAmount(cost)} ryo</p>
      {noDiff && (
        <p
          id={`ramen-${entry}-availability`}
          className="font-normal text-muted-foreground text-sm"
        >
          Your pools are already full for this bowl
        </p>
      )}
      {!noDiff && !canAfford && (
        <p
          id={`ramen-${entry}-availability`}
          className="font-normal text-destructive text-sm"
        >
          Not enough ryo
        </p>
      )}
    </button>
  );
};
