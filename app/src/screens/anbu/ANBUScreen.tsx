"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { UsersRound } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { useRefreshAt } from "@/hooks/useRefreshAt";
import { AutoAttackToggle } from "@/layout/AutoAttackModal";
import { AvatarNameCell } from "@/layout/AvatarNameCell";
import BanInfo from "@/layout/BanInfo";
import Confirm from "@/layout/Confirm";
import ContentBox from "@/layout/ContentBox";
import { FormErrorSummary } from "@/layout/FormErrorSummary";
import Loader from "@/layout/Loader";
import Table, { type ColumnDefinitionType } from "@/layout/Table";
import UserSearchSelect from "@/layout/UserSearchSelect";
import { showMutationToast } from "@/libs/toast";
import { useUserPicker } from "@/utils/search";
import type { ArrayElement } from "@/utils/typeutils";
import { useRequireInVillage } from "@/utils/UserContext";
import { getAnbuSquadLimit } from "@/utils/village";
import type { AnbuCreateSchema } from "@/validators/anbu";
import { anbuCreateSchema } from "@/validators/anbu";

/** Render the anbu screen independently of its route adapter. */
export function ANBUScreen() {
  // Utils
  const utils = api.useUtils();

  // Must be in allied village
  const { userData, sectorVillage, access, timeDiff } = useRequireInVillage("/anbu");
  const homeHall = userData?.village?.structures?.find((s) => s.name === "ANBU");

  // Queries
  const { data: cachedHall } = api.village.get.useQuery(
    { id: userData?.villageId ?? "" },
    {
      enabled: false,
      select: ({ villageData }) =>
        villageData.structures.find((s) => s.name === "ANBU"),
    },
  );
  // Upgrades refresh the village overview first. Once the profile catches up, use
  // its war penalties even if the overview still shows an earlier victory.
  const hall =
    cachedHall?.lastUpgradedAt &&
    (!homeHall?.lastUpgradedAt || cachedHall.lastUpgradedAt > homeHall.lastUpgradedAt)
      ? cachedHall
      : homeHall;
  const [now, setNow] = useState(Date.now);
  const hallTime = new Date(now - timeDiff);
  useRefreshAt(
    [hall?.temporaryLevelBonusExpiresAt],
    () => setNow(Date.now()),
    timeDiff,
    access,
    hallTime,
  );
  const { data } = api.anbu.getAll.useQuery(
    { villageId: userData?.villageId ?? "" },
    { enabled: !!userData?.villageId },
  );
  const allSquads = data?.map((squad) => ({
    ...squad,
    memberCount: squad.members.length,
    squadInfo: <AvatarNameCell avatar={squad.image} name={squad.name} hoverEffect />,
    leaderInfo: squad.leader ? (
      <AvatarNameCell
        avatar={squad.leader.avatar}
        name={squad.leader.username}
        hoverEffect
      />
    ) : (
      <div className="w-20" />
    ),
  }));

  // Mutations
  const { mutate: createSquad, isPending: isCreating } =
    api.anbu.createSquad.useMutation({
      onSuccess: async (data) => {
        showMutationToast(data, { hideSuccess: true });
        await utils.anbu.getAll.invalidate();
      },
    });

  // Form
  const createForm = useForm<AnbuCreateSchema>({
    resolver: zodResolver(anbuCreateSchema),
    defaultValues: { leaderId: "", name: "", villageId: "" },
  });

  // Table
  type Squad = ArrayElement<typeof allSquads>;
  const columns: ColumnDefinitionType<Squad, keyof Squad>[] = [
    { key: "squadInfo", header: "Squad", type: "jsx" },
    { key: "leaderInfo", header: "Leader", type: "jsx" },
    { key: "memberCount", header: "# Members", type: "string" },
    { key: "pvpActivity", header: "PVP Activity", type: "string" },
  ];

  // User search
  const maxUsers = 1;
  const { methods: userSearchMethods, user: targetUser } = useUserPicker(maxUsers);

  // Loaders
  if (!userData) return <Loader explanation="Loading userdata" />;
  if (!access) return <Loader explanation="Accessing ANBU" />;
  if (userData.isOutlaw)
    return (
      <ContentBox title="ANBU" defaultBackHref="/village">
        Unlikely to find outlaw ANBU.
      </ContentBox>
    );
  if (!sectorVillage) return <Loader explanation="Loading sector village" />;
  if (!sectorVillage.structures.some((s) => s.name === "ANBU"))
    return (
      <ContentBox title="ANBU" defaultBackHref="/village">
        Can not find the ANBU structure in this village.
      </ContentBox>
    );
  if (userData.isBanned) return <BanInfo />;

  // Form handlers
  const onSubmit = (close?: () => void) =>
    createForm.handleSubmit((data) => {
      if (!targetUser) {
        createForm.setError("root.leader", { message: "Select a leader" });
      } else if (!userData.villageId) {
        createForm.setError("root.village", {
          message: "Join a village before creating a squad",
        });
      } else {
        createSquad({
          ...data,
          villageId: userData.villageId,
          leaderId: targetUser.userId,
        });
        close?.();
      }
    });

  // Derived
  const isKage = userData.userId === userData.village?.kageId;
  const isElder = userData.isElder;
  const canCreateMore =
    hall && allSquads && allSquads.length < getAnbuSquadLimit(hall, hallTime);

  return (
    <>
      <ContentBox
        title="ANBU"
        subtitle="Assigned by Kage & Elders"
        defaultBackHref="/village"
        padding={false}
        topRightContent={
          <>
            {userData?.anbuId && (
              <AutoAttackToggle className="mr-2" iconClassName="h-7 w-7" />
            )}
            {canCreateMore && (isKage || isElder) && (
              <Confirm
                title="Create a new squad"
                proceed_label="Submit"
                button={
                  <Button
                    id="create-anbu-squad"
                    className="w-full"
                    loading={isCreating}
                  >
                    <UsersRound className="mr-2 h-5 w-5" />
                    New Squad
                  </Button>
                }
                disabled={isCreating}
                isValid={createForm.formState.isValid}
                keepOpenOnAccept
                onAccept={(_, { close }) => void onSubmit(close)()}
              >
                <Form {...createForm}>
                  <FormErrorSummary form={createForm} />
                  <form className="space-y-2" onSubmit={onSubmit()}>
                    <FormLabel>Leader</FormLabel>
                    <UserSearchSelect
                      useFormMethods={userSearchMethods}
                      label="Select Leader"
                      showYourself={false}
                      inline={true}
                      maxUsers={maxUsers}
                      showAi={false}
                    />
                    <FormField
                      control={createForm.control}
                      name="name"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Title</FormLabel>
                          <FormControl>
                            <Input placeholder="Name of the new squad" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </form>
                </Form>
              </Confirm>
            )}
          </>
        }
      >
        <Table
          data={allSquads}
          columns={columns}
          linkPrefix="/anbu/"
          linkColumn={"id"}
        />
      </ContentBox>
    </>
  );
}
