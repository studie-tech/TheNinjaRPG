"use client";

import { api } from "@/app/_trpc/client";
import ContentBox from "@/layout/ContentBox";
import Countdown from "@/layout/Countdown";
import { LoadoutHotkeysPanel } from "@/layout/HotkeyControls";
import { JutsuWorkspace } from "@/layout/jutsus/JutsuWorkspace";
import Loader from "@/layout/Loader";
import { getJutsuTransferAllowance } from "@/libs/jutsu";
import { useRequireInVillage } from "@/utils/UserContext";

/** The player's jutsu and loadout in the jutsu window, with battle keys and free transfers. */
export function MyJutsuScreen() {
  // Everything but starting a training works wherever the player is.
  const { userData, timeDiff, access, deniedMessage } = useRequireInVillage(
    "/traininggrounds",
    { stayWhenDenied: true },
  );
  const { data: userJutsus } = api.jutsu.getUserJutsus.useQuery(
    {},
    { enabled: !!userData },
  );
  const { data: recentTransfers } = api.jutsu.getRecentTransfers.useQuery(undefined, {
    enabled: !!userData,
  });

  if (!userData) return <Loader explanation="Loading userdata" />;

  const { used, free, returnsAt } = getJutsuTransferAllowance(
    recentTransfers ?? [],
    userData.federalStatus,
  );

  return (
    <>
      <JutsuWorkspace
        userData={userData}
        timeDiff={timeDiff}
        startMode="owned"
        trainingAccess={{ isAllowed: access, deniedMessage }}
        defaultBackHref="/profile"
      />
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
