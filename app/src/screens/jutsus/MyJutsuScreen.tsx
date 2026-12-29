"use client";

import { BookOpen } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/app/_trpc/client";
import { useFavoriteJutsu } from "@/hooks/useFavoriteJutsu";
import { useJutsuActions } from "@/hooks/useJutsuActions";
import { useRefreshAt } from "@/hooks/useRefreshAt";
import ContentBox from "@/layout/ContentBox";
import Countdown from "@/layout/Countdown";
import { LoadoutHotkeysPanel } from "@/layout/HotkeyControls";
import { getFilter, useFiltering } from "@/layout/JutsuFiltering";
import { JutsuWindow } from "@/layout/jutsus/JutsuWindow";
import Loader from "@/layout/Loader";
import { getJutsuTransferAllowance } from "@/libs/jutsu";
import { getJutsuLocks } from "@/libs/jutsuRequirements";
import { useRequiredUserData } from "@/utils/UserContext";

/** The player's jutsu and loadout in the jutsu window, with battle keys and free transfers. */
export function MyJutsuScreen() {
  const { data: userData, timeDiff } = useRequiredUserData();
  const filter = useFiltering();
  const [loadoutPlace, setLoadoutPlace] = useState<HTMLElement | null>(null);
  // finishTraining is a server timestamp, so compare it on the server clock. The clock
  // is state so typing in a dialog reuses the jutsu levels; it moves when a training
  // ends or the rows change.
  const [clientNow, setClientNow] = useState(() => Date.now());

  // Names are matched while typing. Without another filter both reads are the same one.
  const { name: _search, ...listInput } = getFilter(filter);
  const owned = api.jutsu.getUserJutsus.useQuery({}, { enabled: !!userData });
  const listed = api.jutsu.getUserJutsus.useQuery(listInput, {
    enabled: !!userData,
    placeholderData: (previousData) => previousData,
  });
  const { data: userItems, isPending: isLoadingItems } = api.item.getUserItems.useQuery(
    undefined,
    { enabled: !!userData },
  );
  const { data: loadouts, isError: isLoadoutsError } = api.jutsu.getLoadouts.useQuery(
    undefined,
    { enabled: !!userData },
  );
  const { data: userReskins } = api.jutsu.getUserReskins.useQuery(undefined, {
    enabled: !!userData,
  });
  const { data: recentTransfers } = api.jutsu.getRecentTransfers.useQuery(undefined, {
    enabled: !!userData,
  });
  const favorites = useFavoriteJutsu(!!userData);
  const userJutsus = owned.data;
  const actions = useJutsuActions(userJutsus);

  useEffect(() => {
    if (userJutsus) setClientNow(Date.now());
  }, [userJutsus]);
  useRefreshAt(
    (userJutsus ?? []).map((row) => row.finishTraining),
    () => setClientNow(Date.now()),
    timeDiff,
  );

  // Worn gear counts toward weapons and masteries, so nothing is locked before it is read.
  // Skills come from the profile, whose hidden activated ones still satisfy use gates.
  const locks = useMemo(
    () =>
      userData && userJutsus && !isLoadingItems
        ? getJutsuLocks(
            userJutsus.map((row) => row.jutsu),
            userData,
            userItems,
            userData.userSkills,
          )
        : undefined,
    [userJutsus, userData, userItems, isLoadingItems],
  );

  if (!userData) return <Loader explanation="Loading userdata" />;

  // Reading the loadouts creates and selects a player's first one, which the profile learns
  // of with the next change.
  const loadoutId = userData.jutsuLoadout ?? loadouts?.[0]?.id;
  const jutsuIds =
    loadouts?.find((row) => row.id === loadoutId)?.jutsuIds ??
    userData.loadout?.jutsuIds;
  const unread = [owned, listed].filter((query) => query.isError && !query.data);
  const transferAllowance = getJutsuTransferAllowance(
    recentTransfers ?? [],
    userData.federalStatus,
  );
  const { used, free, returnsAt } = transferAllowance;

  return (
    <>
      <ContentBox
        title="Jutsu"
        defaultBackHref="/profile"
        padding={false}
        noBorder
        contentClassName="bg-transparent shadow-none"
        headerStartContent={
          // The width leaves room for the title and a second small part on a 360px phone.
          <div
            ref={setLoadoutPlace}
            className="w-[min(200px,42vw)] py-[4px] empty:hidden"
          />
        }
      >
        <JutsuWindow
          modes={MODES}
          mode="owned"
          onModeChange={() => undefined}
          userData={userData}
          serverNow={clientNow - timeDiff}
          userJutsus={userJutsus}
          listedJutsus={listed.data}
          isUpdatingList={listed.isPlaceholderData}
          readError={
            unread.length > 0
              ? {
                  onRetry: () => {
                    for (const query of unread) void query.refetch();
                  },
                  isRetrying: unread.some((query) => query.isFetching),
                }
              : null
          }
          locks={locks}
          loadout={loadoutId && jutsuIds ? { loadoutId, jutsuIds } : undefined}
          isLoadoutUnavailable={isLoadoutsError && !jutsuIds}
          loadoutPlace={loadoutPlace}
          favorites={favorites}
          filter={filter}
          actions={actions}
          reskinnedJutsuIds={userReskins?.map((reskin) => reskin.jutsuId) ?? []}
          transferAllowance={transferAllowance}
        />
      </ContentBox>
      {userJutsus && (
        // Keep hotkey setup out of the way without a mouse or trackpad.
        <div className="not-any-pointer-fine:hidden">
          <ContentBox
            title="Battle Hotkeys"
            subtitle="Keys for your equipped jutsu and basic actions"
            initialBreak={true}
          >
            <LoadoutHotkeysPanel
              actions={userJutsus
                .filter((row) => row.equipped)
                .map((row) => ({
                  id: row.jutsuId,
                  name: row.jutsu.name,
                  hidden: row.jutsu.hidden,
                }))}
            />
          </ContentBox>
        </div>
      )}
      {returnsAt && returnsAt > new Date() && (
        <ContentBox
          title="Free Transfer Status"
          subtitle="Free transfers will reset"
          initialBreak={true}
        >
          <div className="space-y-2 text-center">
            <p className="text-muted-foreground">
              You have used {used}/{free} free transfers.
              {used >= free &&
                " You must wait for transfers to reset or pay reputation points."}
            </p>
            <p className="text-lg font-semibold">
              Next free transfer available: <Countdown targetDate={returnsAt} />
            </p>
          </div>
        </ContentBox>
      )}
    </>
  );
}

/** What the window shows on this page. */
const MODES = [{ value: "owned", label: "Owned", icon: BookOpen }] as const;
