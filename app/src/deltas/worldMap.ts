/** Patch only the publisher's own village with confirmed entrance moves. */
export const getPublishedVillageUpdate = (
  userVillageId: string | null,
  villageId: string | undefined,
  changes: { id: string; x: number; y: number }[],
) => ({
  userPatch: {},
  userDelta:
    villageId && userVillageId === villageId && changes.length
      ? {
          village: {
            id: villageId,
            structures: {
              update: changes.map(({ id, x, y }) => ({
                id,
                longitude: x,
                latitude: y,
              })),
            },
          },
        }
      : {},
});
