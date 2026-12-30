import { api } from "@/app/_trpc/client";
import type { UserWithRelations } from "@/server/api/routers/profile";
import { getOwnSectorVillage } from "@/utils/village";

/** Profile fields shared by the location menu and shortcuts to village buildings. */
export const selectVillageAccess = (user: NonNullable<UserWithRelations>) => ({
  userId: user.userId,
  activeWars: user.activeWars,
  sector: user.sector,
  isOutlaw: user.isOutlaw,
  villageId: user.villageId,
  village: user.village,
});

/** Use the profile's own village immediately and share the lookup when visiting another sector. */
export const useSectorVillage = (
  userData?: Pick<
    NonNullable<UserWithRelations>,
    "sector" | "isOutlaw" | "village"
  > | null,
) => {
  const ownVillage = getOwnSectorVillage(userData);
  const query = api.travel.getVillageInSector.useQuery(
    { sector: userData?.sector ?? -1, isOutlaw: userData?.isOutlaw ?? false },
    { enabled: userData?.sector != null && !ownVillage },
  );
  return {
    sectorVillage: ownVillage ?? query.data,
    isLoading: !ownVillage && query.isLoading,
  };
};
