"use client";

import { onlineManager } from "@tanstack/react-query";
import { BadgeMinus, BadgePlus, Home, MinusCircle, PlusCircle } from "lucide-react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  HOME_DOWNGRADE_REFUND_PERCENT,
  HOME_INVITATION_EXPIRY_SECONDS,
  HomeTypeDetails,
  IMG_HOME_KITCHEN,
  MAP_WAKE_ISLAND_SECTOR,
} from "@/drizzle/constants";
import {
  type HomeDraft,
  type HomeEditorControls,
  isSameDraft,
} from "@/hooks/home/useHomeEditor";
import { useNavigationRouter } from "@/hooks/navigation";
import { useSleepToggle } from "@/hooks/sleep";
import { useGoBack } from "@/hooks/useGoBack";
import { useIsHomeStorageToggling } from "@/hooks/useHomeStorageMove";
import { useSingleFlight } from "@/hooks/useSingleFlight";
import { useSystemIntro } from "@/hooks/useStoryGuidance";
import BanInfo from "@/layout/BanInfo";
import ContentBox from "@/layout/ContentBox";
import { saveErrorMessage } from "@/layout/FeedbackAlert";
import { SMALL } from "@/layout/HomeEditor";
import type { HomePet } from "@/layout/HomeLife";
import { HomeScene } from "@/layout/HomeScene";
import { HomeSharing } from "@/layout/HomeSharing";
import Loader from "@/layout/Loader";
import Modal from "@/layout/Modal";
import { SystemIntroBanner } from "@/layout/SystemIntroBanner";
import { canAttemptAwakeAction } from "@/libs/actionReadiness";
import { pickSpriteUser } from "@/libs/characterSprites/appearance";
import { getFarmTasks } from "@/libs/farming";
import { getHomeRooms } from "@/libs/homeProperty";
import { calcMaxHouseSpecialItems } from "@/libs/item";
import { homeStorageParts, storageTotal } from "@/libs/itemsPage";
import { showMutationToast } from "@/libs/toast";
import { secondsPassed } from "@/utils/time";
import { useRequireInVillage, useUserInfo } from "@/utils/UserContext";
import { getStrucBoost } from "@/utils/village";

/** Keep the residence's query-driven dialogs behind the same boundary as other deep links. */
export function HomeScreen() {
  return (
    <Suspense fallback={<Loader explanation="Loading home" />}>
      <Residence />
    </Suspense>
  );
}

// Load the content of these dialogs only when they are opened.
const HomeFarm = dynamic(() => import("@/layout/OccupationFarming"), {
  loading: () => <Loader explanation="Loading farm" />,
});

const HomeKitchen = dynamic(() => import("@/layout/Kitchen"), {
  loading: () => <Loader explanation="Loading kitchen" />,
});

const HomeFurnitureList = dynamic(
  () => import("@/layout/HomeFurnitureList").then((module) => module.HomeFurnitureList),
  { loading: () => <Loader explanation="Loading your furniture" /> },
);

/** Where the notice about a new home invitation leads. */
const INVITATIONS_HASH = "#home-invitations";

/** The player's home storage, a view of the Items page. */
const HOME_STORAGE_HREF = "/items?view=home";

/** For a save whose answer never came; the draft is untouched. */
const LOST_SAVE_MESSAGE =
  "The connection was lost. Your changes are still here. Press Done to save them again.";

/** While nobody knows yet whether a save arrived. */
const UNSETTLED_SAVE_MESSAGE =
  "The connection was lost. Your changes are still here. The page checks them as soon as you are online again.";

/** Whether the server holds exactly this draft, as the save that directly followed it. */
const holdsDraft = (
  home: NonNullable<RouterOutputs["home"]["getUserHome"]>,
  draft: HomeDraft,
) =>
  home.homeType === draft.homeType &&
  home.furnitureRevision === draft.revision + 1 &&
  isSameDraft({ placements: home.layout, styles: home.styles }, draft);

/**
 * Residence hub for shared sleep actions and owner-only home management, with the player's
 * furniture. Everything else kept at home is stored and taken out on the Items page.
 */
function Residence() {
  /** When the layout was last saved, while the picture still says so. */
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const { userData, access, ownVillage } = useRequireInVillage("/home");
  const { notifications, prepareUserUpdate, updateUser, refreshUser } = useUserInfo();
  const router = useNavigationRouter();
  const goBack = useGoBack("/village");
  const utils = api.useUtils();
  const searchParams = useSearchParams();
  const isOwnerView = !!userData && access && ownVillage;

  // State
  const [isManagementOpen, setIsManagementOpen] = useState(false);
  const [isFarmOpen, setIsFarmOpen] = useState(false);
  const [isKitchenOpen, setIsKitchenOpen] = useState(false);
  const [isDecorating, setIsDecorating] = useState(false);
  const [isFurnitureOpen, setIsFurnitureOpen] = useState(false);
  const [furnitureError, setFurnitureError] = useState<string | null>(null);
  /**
   * What this editor sent without a confirmation, oldest first. Any of it may still reach the
   * server, also after the home was read without it.
   */
  const [failedSaves, setFailedSaves] = useState<HomeDraft[]>([]);
  /** When the last of them failed, until the home has been read since. */
  const [unsettledSince, setUnsettledSince] = useState<number | null>(null);
  /** The pieces standing in the draft while the list of furniture is open. */
  const [draftIds, setDraftIds] = useState<string[]>([]);
  const editorRef = useRef<HomeEditorControls | null>(null);
  // Either a piece of furniture or a button in the window can open each dialog.
  const managementTriggerRef = useRef<HTMLButtonElement>(null);
  const farmTriggerRef = useRef<HTMLButtonElement>(null);
  const kitchenTriggerRef = useRef<HTMLButtonElement>(null);
  const furnitureTriggerRef = useRef<HTMLButtonElement>(null);
  const [visitorsRequest, setVisitorsRequest] = useState(0);

  // The storage link leads to the Items page in place of this entry, so going back returns
  // to wherever the player came from. The kitchen link opens the owner-only kitchen and is
  // consumed so closing stays final.
  useEffect(() => {
    const panel = searchParams.get("panel");
    if (access && panel === "storage") {
      router.replace(HOME_STORAGE_HREF);
      return;
    }
    if (!isOwnerView || panel !== "kitchen") return;
    setIsKitchenOpen(true);
    const params = new URLSearchParams(searchParams.toString());
    params.delete("panel");
    const query = params.toString();
    router.replace(query ? `/home?${query}` : "/home", { scroll: false });
  }, [access, isOwnerView, router, searchParams]);

  // An invitation's link opens the visitors' panel, also while the player is at home already,
  // and is consumed so that the next one opens it again.
  useEffect(() => {
    if (!isOwnerView) return;
    const openInvitations = () => {
      if (window.location.hash !== INVITATIONS_HASH) return;
      setVisitorsRequest((count) => count + 1);
      const { pathname, search } = window.location;
      // Without a state of its own the router takes over the address; with its own it would
      // write the old one back.
      window.history.replaceState(null, "", pathname + search);
    };
    openInvitations();
    window.addEventListener("hashchange", openInvitations);
    return () => window.removeEventListener("hashchange", openInvitations);
  }, [isOwnerView]);

  // Guests use common navigation without fetching owner-only data; hooks stay unconditional.
  const {
    data: knownHome,
    isLoading: isHomeLoading,
    isFetching: isHomeFetching,
    isError: isHomeUnread,
    dataUpdatedAt: homeReadAt,
    refetch: userHomeRefetch,
  } = api.home.getUserHome.useQuery(undefined, {
    enabled: isOwnerView,
    staleTime: 0,
  });
  // The query remembers the player's own home for a while, also in another village.
  const homeData = isOwnerView ? knownHome : undefined;
  const isHomeError = isOwnerView && isHomeUnread;
  const {
    data: availableUpgrades,
    isLoading: isUpgradesLoading,
    isError: isUpgradesError,
    refetch: upgradesRefetch,
  } = api.home.getAvailableUpgrades.useQuery(undefined, {
    enabled: isOwnerView,
    // The prices count from the home the player lives in, which another device can change.
    staleTime: 0,
  });
  const {
    data: userItems,
    isLoading: isItemsLoading,
    isFetching: isItemsFetching,
    isError: isItemsError,
    refetch: userItemsRefetch,
  } = api.item.getUserItems.useQuery(undefined, {
    enabled: isOwnerView,
  });
  const pets = api.pets.getCollection.useQuery(undefined, {
    enabled: isOwnerView,
  });

  // A new invitation refreshes this list, so the button can count what waits for an answer.
  const requests = api.home.getHomeRequests.useQuery(undefined, {
    enabled: isOwnerView,
    staleTime: 60_000,
  });

  const kitchenIntro = useSystemIntro("kitchen");

  // A cooked meal can be fed at once.
  const wasKitchenOpen = useRef(false);
  useEffect(() => {
    if (wasKitchenOpen.current && !isKitchenOpen) void utils.pets.getPet.invalidate();
    wasKitchenOpen.current = isKitchenOpen;
  }, [isKitchenOpen, utils]);

  const missingFurnitureIds =
    isOwnerView && userItems
      ? (homeData?.furniture
          .filter((piece) => !userItems.some((owned) => owned.id === piece.id))
          .map((piece) => piece.id)
          .sort()
          .join(",") ?? "")
      : "";
  // Home and inventory queries can return different ownership snapshots. Refresh once for each
  // missing-ID set while keeping an incomplete response retryable; refetch cancellation also
  // replaces any in-flight stale inventory read.
  useEffect(() => {
    if (missingFurnitureIds) void userItemsRefetch();
  }, [missingFurnitureIds, userItemsRefetch]);

  // A piece that leaves the home while the editor is open leaves the draft, however the page
  // learns of it. One that was carried before stays where the player sees it.
  const storedIds = useRef<string[]>([]);
  useEffect(() => {
    if (!userItems) return;
    const stored = userItems.filter((owned) => owned.storedAtHome).map(({ id }) => id);
    const left = storedIds.current.filter((id) => !stored.includes(id));
    storedIds.current = stored;
    const editor = editorRef.current;
    if (!isDecorating || !editor || !left.length) return;
    for (const id of left) editor.remove(id);
    setDraftIds(editor.placedIds());
  }, [userItems, isDecorating]);

  // Mutations
  const readHome = () =>
    Promise.all([userHomeRefetch(), upgradesRefetch(), userItemsRefetch()]);
  const { mutate: upgradeHome, isPending: isUpgrading } =
    api.home.upgradeHome.useMutation({
      onMutate: prepareUserUpdate,
      onSuccess: async (data, _input, revision) => {
        showMutationToast(data, { hideSuccess: true });
        if (!data.success) return;
        void readHome();
        // Other pages count storage and ryo by the profile.
        await updateUser(data, { revision });
      },
      // Without an answer the player may live in either home.
      onSettled: async (_data, error) => {
        if (!error) return;
        const reads = Promise.all([refreshUser(), readHome()]);
        // Offline the reads wait for the connection, but the player must not.
        if (onlineManager.isOnline()) await reads;
      },
      // Offline a purchase fails at once instead of happening by itself later.
      networkMode: "always",
    });

  const { toggleSleep, isTogglingSleep } = useSleepToggle();
  const { mutateAsync: sendLayout } = api.home.saveFurnitureLayout.useMutation({
    meta: { handlesTransportError: true },
    // Offline a save fails at once instead of waiting for the connection without a word.
    networkMode: "always",
  });
  const saving = useSingleFlight();
  // A save stores every piece of the draft, so it would bring back one that is being taken
  // out: the piece leaves the draft only with the answer.
  const isMovingPiece = useIsHomeStorageToggling();
  // A save reported as lost can land later. The home it leaves behind is the one the draft
  // began with plus the player's own changes, so the draft goes on from there.
  const hasLateSave =
    !!homeData && failedSaves.some((failed) => holdsDraft(homeData, failed));
  /**
   * Save, and keep the editor locked until its layout, revision and storage are read again.
   * The server's home decides whether a save without a good answer arrived, whether the
   * answer got lost or a second try was refused.
   */
  const saveLayout = async (draft: HomeDraft) => {
    const isSaved = await saving.run(true, async () => {
      setFurnitureError(null);
      const sent =
        hasLateSave && homeData
          ? { ...draft, revision: homeData.furnitureRevision }
          : draft;
      /** Why the save failed, or null. */
      const refusal = await sendLayout(sent).then(
        (result) => {
          showMutationToast(result, { hideSuccess: true, hideError: true });
          return result.success ? null : result.message;
        },
        (error: unknown) =>
          error instanceof Error
            ? saveErrorMessage(error, LOST_SAVE_MESSAGE)
            : LOST_SAVE_MESSAGE,
      );
      const answeredAt = Date.now();
      // Offline the reads wait for the connection, but the player must not.
      const isOnline = onlineManager.isOnline();
      if (refusal === null && isOnline) setSavedAt(answeredAt);
      const reads = Promise.all([userHomeRefetch(), userItemsRefetch()]);
      const home = isOnline ? (await reads)[0] : undefined;
      if (refusal === null && isOnline) return true;
      const current = home?.isSuccess ? home.data : undefined;
      if (current && holdsDraft(current, sent)) {
        setSavedAt(Date.now());
        return true;
      }
      const isLate =
        !!current && failedSaves.some((failed) => holdsDraft(current, failed));
      setFurnitureError(isLate ? LOST_SAVE_MESSAGE : (refusal ?? LOST_SAVE_MESSAGE));
      setFailedSaves((failed) => [...failed, sent]);
      if (!home?.isSuccess) setUnsettledSince(answeredAt);
      return false;
    });
    return isSaved ?? false;
  };
  const changeDecorating = (isStarting: boolean) => {
    setFurnitureError(null);
    setFailedSaves([]);
    setUnsettledSince(null);
    if (isStarting) setSavedAt(null);
    setIsDecorating(isStarting);
  };
  // The home could not be read right after a failed save. A read from before it proves
  // nothing; the first one since shows the draft as saved or leaves it to the player.
  useEffect(() => {
    const sent = failedSaves.at(-1);
    if (unsettledSince === null || !sent || isHomeError || !homeData) return;
    if (homeReadAt < unsettledSince) return;
    setUnsettledSince(null);
    if (!holdsDraft(homeData, sent)) {
      // An earlier save that landed late explains the refusal; Done saves on top of it.
      if (hasLateSave) setFurnitureError(LOST_SAVE_MESSAGE);
      return;
    }
    setFurnitureError(null);
    setFailedSaves([]);
    setSavedAt(Date.now());
    setIsDecorating(false);
  }, [failedSaves, unsettledSince, isHomeError, homeData, homeReadAt, hasLateSave]);

  if (!userData) return <Loader explanation="Loading userdata" />;
  if (!access) return <Loader explanation="Accessing Residence" />;
  if (userData.isBanned) return <BanInfo />;

  const homeType = ownVillage ? (homeData?.homeType ?? userData.homeType) : "NONE";
  const homeName = HomeTypeDetails[homeType].name;
  const homeRegen = homeData ? homeData.regen : 0;
  const homeStorage = homeData ? homeData.storage : 0;
  // Furniture still being crafted is not the player's yet.
  const finishedItems = userItems?.filter(
    (useritem) =>
      !useritem.craftingFinishedAt || useritem.craftingFinishedAt < new Date(),
  );

  const maxHouseMaterials =
    userData && homeData ? calcMaxHouseSpecialItems(homeData.storage) : 0;
  const maxHouseCooking =
    userData && homeData ? calcMaxHouseSpecialItems(homeData.storage) : 0;

  // Filter upgrades and downgrades
  const upgrades = availableUpgrades?.filter((upgrade) => upgrade.isUpgrade) || [];
  const downgrades = availableUpgrades?.filter((upgrade) => !upgrade.isUpgrade) || [];
  const canDecorate =
    ownVillage &&
    userData.sector === userData.village?.sector &&
    !!homeData &&
    !isHomeError &&
    unsettledSince === null;

  const homePets: HomePet[] = (pets.data?.pets ?? []).map((pet) => ({
    id: pet.id,
    name: pet.name,
    image: pet.avatar,
    facing: pet.avatarFacing,
    species: pet.species?.name,
    isActive: pet.id === pets.data?.activePetId,
  }));

  const isAsleep = userData.status === "ASLEEP";
  // Sleep counts the player's own home and village wherever they rest.
  const sleepRegen = HomeTypeDetails[homeData?.homeType ?? userData.homeType].regen;
  const sleepBoost = getStrucBoost("sleepRegenPerLvl", userData.village?.structures);
  const regen = [
    sleepRegen > 0 && `+${sleepRegen}`,
    sleepBoost > 0 && `+${Math.round(sleepBoost * 10) / 10}%`,
  ]
    .filter(Boolean)
    .join(", ");

  /** The same count as on the page the storage leads to. */
  const storage =
    homeData && userItems
      ? storageTotal(homeStorageParts(userItems, homeData.storage))
      : undefined;

  const kitchenImage =
    homeData?.furniture.find((piece) => piece.action === "kitchen")?.image ??
    IMG_HOME_KITCHEN;

  return (
    <>
      <h1 className="sr-only">{ownVillage ? "Your Home" : "Guest Residence"}</h1>
      <ContentBox padding={false} noBorder>
        {isHomeError && (
          <div role="alert" className="p-3 text-center">
            Unable to load your home details.{" "}
            <Button variant="outline" onClick={() => void userHomeRefetch()}>
              Retry
            </Button>
          </div>
        )}
        {isHomeLoading ? (
          <Loader explanation="Loading your home" />
        ) : (
          <HomeScene
            homeType={homeType}
            biome={homeData?.biome}
            styles={homeData?.styles}
            isGuest={!ownVillage}
            sleepStatus={userData.status}
            isTogglingSleep={isTogglingSleep}
            onSleep={() => {
              if (userData.status === "AWAKE" || userData.status === "ASLEEP")
                toggleSleep(userData.status);
            }}
            layout={homeData?.layout}
            furniture={homeData?.furniture}
            revision={
              hasLateSave ? failedSaves[0]?.revision : homeData?.furnitureRevision
            }
            canDecorate={canDecorate}
            isDecorating={isDecorating}
            onDecoratingChange={changeDecorating}
            isSaving={saving.isPending}
            isMovingPiece={isMovingPiece}
            isRefreshingFurniture={isHomeFetching}
            furnitureError={
              isHomeError
                ? "Your home could not be read. Your changes are still here. Press Retry above the picture."
                : unsettledSince !== null
                  ? UNSETTLED_SAVE_MESSAGE
                  : furnitureError
            }
            // A draft that can change needs no reload, so Done may simply be tried again.
            onDraftChange={() => setFurnitureError(null)}
            editorRef={editorRef}
            isCovered={
              isKitchenOpen || isFarmOpen || isManagementOpen || isFurnitureOpen
            }
            onSave={saveLayout}
            onFarm={(trigger) => {
              farmTriggerRef.current = trigger;
              setIsFarmOpen(true);
            }}
            onStorage={() => router.push(HOME_STORAGE_HREF)}
            onKitchen={(trigger) => {
              kitchenTriggerRef.current = trigger;
              setIsKitchenOpen(true);
            }}
            owner={ownVillage ? pickSpriteUser(userData) : undefined}
            pets={homePets}
            hud={{
              title: ownVillage ? homeName : "Guest room",
              subtitle: isAsleep
                ? regen
                  ? `Asleep, ${regen} regen`
                  : "Asleep"
                : `${regen || "Normal"} regen sleeping`,
              onBack: goBack,
              onManage: ownVillage
                ? (trigger) => {
                    managementTriggerRef.current = trigger;
                    setIsManagementOpen(true);
                  }
                : undefined,
              note: ownVillage ? undefined : "Your storage is in your own village.",
              petHint: homePets.length
                ? undefined
                : {
                    isLoading: pets.isPending,
                    error: pets.error?.message,
                    isOnWakeIsland: userData.sector === MAP_WAKE_ISLAND_SECTOR,
                    canTravel: canAttemptAwakeAction(userData) && !userData.battleId,
                    onRetry: () => void pets.refetch(),
                  },
              visitorsRequest,
              invitations: requests.data?.filter(
                ({ receiverId, status, createdAt }) =>
                  receiverId === userData.userId &&
                  status === "PENDING" &&
                  secondsPassed(createdAt) <= HOME_INVITATION_EXPIRY_SECONDS,
              ).length,
              notice: savedAt
                ? { id: savedAt, message: "Saved", onOver: () => setSavedAt(null) }
                : undefined,
              storage: storage && { used: storage.used, size: storage.max },
              isKitchenNew: kitchenIntro.isUnlocked && kitchenIntro.isUnseen,
              farm: getFarmTasks(notifications),
              visitors: ownVillage && homeData && (
                <HomeSharing
                  isPublic={homeData.isPublic}
                  revision={homeData.furnitureRevision}
                  userId={userData.userId}
                  onChanged={userHomeRefetch}
                />
              ),
            }}
            editorTools={
              <button
                type="button"
                className={SMALL}
                disabled={saving.isPending || unsettledSince !== null}
                onClick={(event) => {
                  furnitureTriggerRef.current = event.currentTarget;
                  setDraftIds(editorRef.current?.placedIds() ?? []);
                  setIsFurnitureOpen(true);
                }}
              >
                To backpack
              </button>
            }
            onNavigate={(href) => router.push(href)}
          />
        )}
      </ContentBox>
      <Modal
        title="Kitchen"
        isOpen={isKitchenOpen}
        setIsOpen={setIsKitchenOpen}
        returnFocusRef={kitchenTriggerRef}
        guardsSecondPress
        className="sm:max-w-4xl md:max-w-4xl"
      >
        {isKitchenOpen && (
          <>
            <SystemIntroBanner system="kitchen" />
            <HomeKitchen image={kitchenImage} />
          </>
        )}
      </Modal>
      <Modal
        title="Your Farm"
        isOpen={isFarmOpen}
        setIsOpen={setIsFarmOpen}
        returnFocusRef={farmTriggerRef}
        guardsSecondPress
        className="sm:max-w-[min(1240px,calc(100vw-2rem))] md:max-w-[min(1240px,calc(100vw-2rem))]"
        closeButton={false}
      >
        {isFarmOpen && <HomeFarm embedded />}
      </Modal>
      {ownVillage && (
        <>
          <Modal
            title="Your furniture"
            isOpen={isFurnitureOpen}
            setIsOpen={setIsFurnitureOpen}
            returnFocusRef={furnitureTriggerRef}
            guardsSecondPress
            className="sm:max-w-3xl"
          >
            <div>
              {isHomeLoading ||
              isItemsLoading ||
              (missingFurnitureIds && isItemsFetching) ? (
                <Loader explanation="Loading your furniture" />
              ) : isHomeError ||
                isItemsError ||
                !homeData ||
                !finishedItems ||
                missingFurnitureIds ? (
                <div role="alert" className="space-y-2">
                  <p>Unable to load your furniture.</p>
                  <Button
                    variant="outline"
                    onClick={() => {
                      void userHomeRefetch();
                      void userItemsRefetch();
                    }}
                  >
                    Try again
                  </Button>
                </div>
              ) : (
                <HomeFurnitureList
                  userItems={finishedItems}
                  furniture={homeData.furniture}
                  placedIds={draftIds}
                  userData={userData}
                />
              )}
            </div>
          </Modal>
          <Modal
            title="Home Management"
            isOpen={isManagementOpen}
            setIsOpen={setIsManagementOpen}
            returnFocusRef={managementTriggerRef}
            guardsSecondPress
            className="sm:max-w-3xl"
          >
            {isHomeLoading || isUpgradesLoading ? (
              <Loader explanation="Loading home data" />
            ) : isHomeError || isUpgradesError || !homeData ? (
              <div role="alert">
                Unable to load home management.
                <Button
                  variant="outline"
                  onClick={() => {
                    void userHomeRefetch();
                    void upgradesRefetch();
                  }}
                >
                  Retry
                </Button>
              </div>
            ) : (
              <div className="space-y-4">
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center">
                      <Home className="mr-2" />{" "}
                      <div className="flex flex-col gap-1">
                        <span>Current Home: {homeName}</span>
                        <div className="text-muted-foreground font-normal italic">
                          {homeRegen > 0 && <span>+{homeRegen} Regeneration</span>}
                          {homeStorage > 0 && (
                            <span className="ml-2">+{homeStorage} Item Storage</span>
                          )}
                          {maxHouseMaterials > 0 && (
                            <span className="ml-2">
                              +{maxHouseMaterials} Material Storage
                            </span>
                          )}
                          {maxHouseCooking > 0 && (
                            <span className="ml-2">
                              +{maxHouseCooking} Cooking Storage
                            </span>
                          )}
                        </div>
                      </div>
                    </CardTitle>
                  </CardHeader>
                </Card>

                <Tabs defaultValue="upgrades" className="w-full">
                  <TabsList className="grid w-full grid-cols-2">
                    <TabsTrigger value="upgrades">
                      <BadgePlus className="mr-2 h-5 w-5" /> Buy New Home
                    </TabsTrigger>
                    <TabsTrigger value="downgrades">
                      <BadgeMinus className="mr-2 h-5 w-5" /> Downgrades
                    </TabsTrigger>
                  </TabsList>

                  <TabsContent value="upgrades">
                    {upgrades.length === 0 ? (
                      <div className="p-4 text-center">
                        You already have the best home available!
                      </div>
                    ) : (
                      <div className="h-64 overflow-y-auto pr-1">
                        <div className="space-y-2 p-1">
                          {upgrades.map((upgrade, i) => (
                            <Card key={`${upgrade.type}-${i}`} className="mb-2">
                              <CardHeader className="pb-2">
                                <CardTitle>
                                  <div className="flex justify-between">
                                    <div className="flex flex-col">
                                      <span className="text-lg font-semibold">
                                        {upgrade.name}
                                      </span>
                                      <div className="text-muted-foreground flex flex-col font-normal italic sm:flex-row sm:gap-3">
                                        <span>
                                          {
                                            getHomeRooms(upgrade.type).filter(
                                              (room) => !room.isYard,
                                            ).length
                                          }{" "}
                                          room(s) + yard
                                        </span>
                                        {upgrade.regen > 0 && (
                                          <span>+{upgrade.regen} Regen</span>
                                        )}
                                        {upgrade.storage > 0 && (
                                          <span>+{upgrade.storage} Item Storage</span>
                                        )}
                                      </div>
                                    </div>
                                    <div className="flex flex-col items-center">
                                      <span className="text-lg font-semibold">
                                        {upgrade.upgradeCost > 0
                                          ? `${upgrade.upgradeCost.toLocaleString()} Ryo`
                                          : "Free"}
                                      </span>
                                      <Button
                                        onClick={() =>
                                          upgradeHome({
                                            homeType: upgrade.type,
                                          })
                                        }
                                        disabled={
                                          isUpgrading ||
                                          (userData?.money ?? 0) < upgrade.upgradeCost
                                        }
                                        size="sm"
                                      >
                                        <PlusCircle className="mr-2 h-4 w-4" /> Buy
                                      </Button>
                                    </div>
                                  </div>
                                </CardTitle>
                              </CardHeader>
                            </Card>
                          ))}
                        </div>
                      </div>
                    )}
                  </TabsContent>

                  <TabsContent value="downgrades">
                    <p className="mb-3 text-sm">
                      Furniture in removed rooms is put away; you can place it again.
                      Room bonuses are cosmetic; sleep, storage, kitchen and farm remain
                      global.
                    </p>
                    {downgrades.length === 0 ? (
                      <div className="p-4 text-center">
                        You already have the lowest tier home!
                      </div>
                    ) : (
                      <div className="h-64 overflow-y-auto pr-1">
                        <div className="space-y-2 p-1">
                          {downgrades.map((downgrade) => (
                            <Card key={downgrade.type} className="mb-2">
                              <CardHeader className="pb-2">
                                <CardTitle>
                                  <div className="flex justify-between">
                                    <div className="flex flex-col">
                                      <span className="text-lg font-semibold">
                                        {downgrade.name}
                                      </span>
                                      <div className="text-muted-foreground flex flex-col font-normal italic sm:flex-row sm:gap-3">
                                        {downgrade.regen > 0 && (
                                          <span>+{downgrade.regen} Regen</span>
                                        )}
                                        {downgrade.storage > 0 && (
                                          <span>+{downgrade.storage} Item Storage</span>
                                        )}
                                      </div>
                                    </div>
                                    <div className="flex flex-col items-center">
                                      <span className="text-muted-foreground text-lg font-semibold">
                                        {downgrade.downgradeRefund > 0
                                          ? `${downgrade.downgradeRefund.toLocaleString()} Ryo back (${HOME_DOWNGRADE_REFUND_PERCENT}%)`
                                          : "No cost"}
                                      </span>
                                      <Button
                                        onClick={() =>
                                          upgradeHome({
                                            homeType: downgrade.type,
                                          })
                                        }
                                        disabled={isUpgrading}
                                        size="sm"
                                      >
                                        <MinusCircle className="mr-2 h-4 w-4" />{" "}
                                        Downgrade
                                      </Button>
                                    </div>
                                  </div>
                                </CardTitle>
                              </CardHeader>
                            </Card>
                          ))}
                        </div>
                      </div>
                    )}
                  </TabsContent>
                </Tabs>
              </div>
            )}
          </Modal>
        </>
      )}
    </>
  );
}
