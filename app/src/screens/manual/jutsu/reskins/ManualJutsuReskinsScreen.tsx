"use client";

import { useState } from "react";
import { api } from "@/app/_trpc/client";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import ContentBox from "@/layout/ContentBox";
import ItemWithEffects from "@/layout/ItemWithEffects";
import JutsuFiltering, { getFilter, useFiltering } from "@/layout/JutsuFiltering";
import ListLoader from "@/layout/ListLoader";
import NavTabs from "@/layout/NavTabs";
import { useInfinitePagination } from "@/libs/pagination";
import { showMutationToast } from "@/libs/toast";

/** Render the manual jutsu reskins screen independently of its route adapter. */
export function ManualJutsuReskinsScreen() {
  const [section, setSection] = useState("variants");
  const [lastElement, setLastElement] = useState<HTMLDivElement | null>(null);
  const [lastVariant, setLastVariant] = useState<HTMLDivElement | null>(null);

  // Two-level filtering, shared by both lists
  const state = useFiltering();

  // Staff-made reskin variants; the main jutsu database leaves them out
  const {
    data: variants,
    isFetching: isFetchingVariants,
    isPending: isPendingVariants,
    refetch: refetchVariants,
    fetchNextPage: fetchNextVariants,
    hasNextPage: hasNextVariants,
  } = api.jutsu.getAll.useInfiniteQuery(
    { limit: 10, ...getFilter(state), linkedReskins: "only" },
    {
      enabled: section === "variants" && state.cf.isReady,
      getNextPageParam: (lastPage) => lastPage.nextCursor,
      placeholderData: (previousData) => previousData,
    },
  );
  const allVariants = variants?.pages.flatMap((page) => page.data);
  const { mutate: removeVariant, isPending: isRemovingVariant } =
    api.jutsu.delete.useMutation({
      onSuccess: async (data) => {
        showMutationToast(data, { hideSuccess: true });
        if (data.success) await refetchVariants();
      },
    });

  // Get reskinned jutsus
  const {
    data: reskins,
    isFetching,
    isPending,
    fetchNextPage,
    hasNextPage,
  } = api.jutsu.getAllReskins.useInfiniteQuery(
    { limit: 10, ...getFilter(state) },
    {
      enabled: section === "players" && state.cf.isReady,
      getNextPageParam: (lastPage) => lastPage.nextCursor,
      placeholderData: (previousData) => previousData,
    },
  );
  const allReskins = reskins?.pages.flatMap((page) => page.data);

  // Transform reskin data to jutsu-like objects for ItemWithEffects. Reskins whose
  // base jutsu was deleted have no mechanics to show; staff re-point them from the
  // edit page.
  const transformedReskins = allReskins?.map((reskin) => {
    const cosmetics = {
      id: reskin.id,
      name: reskin.name,
      description: reskin.description,
      createdAt: reskin.createdAt,
      updatedAt: reskin.updatedAt,
      createdBy: reskin.user.username,
    };
    if (!reskin.jutsu) {
      return { item: { ...cosmetics, image: reskin.image }, isOrphaned: true };
    }
    return {
      item: {
        ...reskin.jutsu,
        ...cosmetics,
        battleDescription: reskin.battleDescription,
        originalJutsuName: reskin.jutsu.name,
        isReskin: true,
      },
      isOrphaned: false,
    };
  });

  return (
    <Tabs value={section} onValueChange={setSection}>
      <ContentBox
        title="Jutsu Reskins"
        subtitle="Variants and Customizations"
        defaultBackHref="/manual/jutsu"
        topRightContent={
          <div className="flex flex-row items-center gap-1">
            <JutsuFiltering state={state} />
          </div>
        }
      >
        <p>
          Jutsu reskins change how a jutsu looks while keeping the original jutsu&apos;s
          mechanics and balance. Staff create reskin variants, such as the jutsu of a
          bloodline reskin, and players create their own reskins to personalize their
          jutsu&apos;s name, description, and battle text.
        </p>
        <div className="pt-4">
          <NavTabs
            accessibleTabs
            label="Jutsu reskin lists"
            current={section}
            onChange={setSection}
            options={["variants", "players"]}
            labels={{ variants: "Reskin Variants", players: "Player Reskins" }}
          />
        </div>
      </ContentBox>
      <TabsContent value="variants" className="mt-0">
        <ReskinListPagination
          fetchNextPage={fetchNextVariants}
          hasNextPage={state.cf.isReady && hasNextVariants}
          lastElement={lastVariant}
        />
        <ContentBox
          title="Reskin Variants"
          subtitle="Staff-made, with their parent jutsu's mechanics"
          initialBreak={true}
        >
          {allVariants?.map((jutsu, i) => (
            <div
              key={jutsu.id}
              ref={i === allVariants.length - 1 ? setLastVariant : null}
            >
              <ItemWithEffects
                item={jutsu}
                detailHref={`/manual/jutsu/${jutsu.id}`}
                onDelete={(id: string) => removeVariant({ id })}
                showEdit="jutsu"
                showCopy="jutsu"
                showStatistic="jutsu"
              />
            </div>
          ))}
          {!isFetchingVariants && allVariants?.length === 0 && (
            <div>No reskin variants found given the search criteria.</div>
          )}
          <ListLoader
            initialLoading={isPendingVariants}
            loading={isFetchingVariants || isRemovingVariant}
            explanation="Loading data"
          />
        </ContentBox>
      </TabsContent>
      <TabsContent value="players" className="mt-0">
        <ReskinListPagination
          fetchNextPage={fetchNextPage}
          hasNextPage={state.cf.isReady && hasNextPage}
          lastElement={lastElement}
        />
        <ContentBox
          title="Player Reskins"
          subtitle="Community customizations"
          initialBreak={true}
        >
          {transformedReskins?.map(({ item, isOrphaned }, i) => (
            <div
              key={item.id}
              ref={i === transformedReskins.length - 1 ? setLastElement : null}
            >
              <ItemWithEffects
                item={item}
                showEdit="jutsu/reskins"
                notice={
                  isOrphaned && (
                    <Alert variant="destructive">
                      <AlertDescription>
                        Orphaned: the base jutsu of this reskin was deleted. Edit it to
                        assign another base jutsu.
                      </AlertDescription>
                    </Alert>
                  )
                }
              />
            </div>
          ))}
          {!isFetching && transformedReskins?.length === 0 && (
            <div>No reskins found given the search criteria.</div>
          )}
          <ListLoader
            initialLoading={isPending}
            loading={isFetching}
            explanation="Loading data"
          />
        </ContentBox>
      </TabsContent>
    </Tabs>
  );
}

/** Reset intersection state when its tab panel unmounts so reopening waits for a new entry. */
function ReskinListPagination(props: Parameters<typeof useInfinitePagination>[0]) {
  useInfinitePagination(props);
  return null;
}
