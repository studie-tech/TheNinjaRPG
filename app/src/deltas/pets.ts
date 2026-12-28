import type { RouterOutputs } from "@/app/_trpc/client";
import type { CombatStatName } from "@/drizzle/constants";
import {
  PET_EXPERIENCE_TRANSFER_COST,
  PET_MAX_GENERATION_ATTEMPTS,
  PET_RANKS,
} from "@/drizzle/constants";
import type { UserData, UserItem, UserPet } from "@/drizzle/schema";
import { getPetTransferStats } from "@/libs/pets/potential";
import { isPetAppearanceReady, petRankUpBlockMessage } from "@/libs/pets/progression";
import { getNextUserSnapshotAt, getPetFeedAvailableAt } from "@/utils/time";
import type { InventoryQuantityChange } from "@/validators/inventory";
import type { ZodPetSpeciesType } from "@/validators/petSpecies";
import type { UserDeltaResponse } from "@/validators/userCache";

/**
 * Project the claimed pet slot and account revision together with its confirmed currency
 * debit.
 */
export const getUnlockSlotUserUpdate = ({
  userPetSlots,
  claimClaimedAt,
  paymentColumnName,
  paymentCost,
}: {
  userPetSlots: number;
  claimClaimedAt: Date;
  paymentColumnName: string;
  paymentCost: number;
}) => ({
  userPatch: { petSlots: userPetSlots + 1, updatedAt: claimClaimedAt },
  userDelta: { [paymentColumnName]: -paymentCost },
});

/** Select the active pet, restore its stored XP and advance the account snapshot timestamp. */
export const getActivatePetUserUpdate = ({
  petId,
  petStoredExperience,
  userUpdatedAt,
  now,
}: {
  petId: string;
  petStoredExperience: number;
  userUpdatedAt: Date;
  now: Date;
}) => ({
  userPatch: {
    activePetId: petId,
    petExperience: petStoredExperience,
    updatedAt: getNextUserSnapshotAt(userUpdatedAt, now),
  },
});

/** Confirm that a pet-specific operation leaves the cached user profile unchanged. */
export const getUnchangedPetUserUpdate = () => ({
  userPatch: {},
});

/**
 * Advance the account revision, credit pet XP only when the fed pet is active and take the
 * eaten meal from its guarded stack.
 */
export const getFeedPetUserUpdate = ({
  userUpdatedAt,
  now,
  isActive,
  experience,
  meal,
}: {
  userUpdatedAt: Date;
  now: Date;
  isActive: boolean;
  experience: number;
  meal: Pick<UserItem, "id" | "itemId" | "quantity">;
}) => ({
  userPatch: { updatedAt: getNextUserSnapshotAt(userUpdatedAt, now) },
  userDelta: isActive ? { petExperience: experience } : {},
  inventoryChanges: [
    {
      id: meal.id,
      itemId: meal.itemId,
      beforeQuantity: meal.quantity,
      quantity: meal.quantity - 1,
    },
  ],
});

/**
 * Project the owner progress a pet mutation response leaves in the profile cache, so the
 * pet view does not read its bank again for an update it already reconciles.
 */
export const getPetOwnerProgress = (
  current: PetOwnerProgress,
  result: Pick<UserDeltaResponse, "userPatch" | "userDelta">,
): PetOwnerProgress => {
  const [updatedAt, experience, earnedExperience, petExperience] = current;
  const patch = result.userPatch;
  const gained = result.userDelta?.petExperience ?? 0;
  return [
    patch?.updatedAt?.getTime() ?? updatedAt,
    patch?.experience ?? experience,
    patch?.earnedExperience ?? earnedExperience,
    patch?.petExperience ??
      (petExperience === undefined ? undefined : petExperience + gained),
  ];
};

/**
 * Record the confirmed acquisition and daily species claim, debit payment and activate the
 * pet when no pet is active.
 */
export const getAcquirePetUserUpdate = ({
  userActivePetId,
  petId,
  userPetAcquisitions,
  dayKey,
  claimedSpecies,
  inputSpeciesId,
  paymentColumnName,
  paymentCost,
}: {
  userActivePetId: string | null;
  petId: string;
  userPetAcquisitions: number;
  dayKey: string;
  claimedSpecies: string[];
  inputSpeciesId: string;
  paymentColumnName: string;
  paymentCost: number;
}) => ({
  userPatch: {
    ...(!userActivePetId ? { activePetId: petId, petExperience: 0 } : {}),
    petAcquisitions: userPetAcquisitions + 1,
    petDailyClaims: {
      dayKey,
      speciesIds: [...claimedSpecies, inputSpeciesId],
    },
  },
  userDelta: { [paymentColumnName]: -paymentCost },
});

/** Clear the released active pet and its cached XP bank. */
export const getReleasePetUserUpdate = () => ({
  userPatch: { activePetId: null, petExperience: 0 },
});

/** Project committed integer pet allocations; fractional stat snapshots or costs require a read. */
export const getAssignExperienceUserUpdate = ({
  user,
  pet,
  stats,
  availableExperience,
  spent,
  now,
}: {
  user: Pick<UserData, "activePetId" | "rank">;
  pet: UserPet;
  stats: Pick<UserPet, CombatStatName>;
  availableExperience: number;
  spent: number;
  now: Date;
}) => {
  const isActive = user.activePetId === pet.id;
  // Fractional SQL parameters can round differently from JavaScript doubles.
  if (!Number.isSafeInteger(spent) || !Object.values(stats).every(Number.isSafeInteger))
    return { userPatch: isActive ? undefined : {}, petUpdate: undefined };
  const updated = {
    ...stats,
    experience: pet.experience + spent,
    storedExperience: isActive ? pet.storedExperience : availableExperience - spent,
    revision: pet.revision + 1,
    updatedAt: now,
  };
  const rankUpReason = petRankUpBlockMessage({ ...pet, ...updated }, user);
  return {
    userPatch: isActive ? { petExperience: availableExperience - spent } : {},
    petUpdate: {
      id: pet.id,
      previousRevision: pet.revision,
      ...updated,
      unusedExperience: availableExperience - spent,
      canRankUp: rankUpReason === null,
      rankUpReason,
    },
  };
};

/** Committed XP projection shared by the selected pet and collection caches. */
type PetExperienceUpdate = NonNullable<
  ReturnType<typeof getAssignExperienceUserUpdate>["petUpdate"]
>;

/** Update only the selected pet's matching revision, preserving unrelated collection and care data. */
export const getAssignedPetExperience = (
  current: RouterOutputs["pets"]["getPet"],
  update: PetExperienceUpdate | undefined,
): RouterOutputs["pets"]["getPet"] | undefined => {
  if (
    !update ||
    current.pet?.id !== update.id ||
    current.pet.revision !== update.previousRevision ||
    !current.pets.some(
      (pet) => pet.id === update.id && pet.revision === update.previousRevision,
    )
  )
    return;
  const {
    id,
    previousRevision: _previous,
    unusedExperience,
    canRankUp,
    rankUpReason,
    ...patch
  } = update;
  return {
    ...current,
    pet: { ...current.pet, ...patch },
    pets: current.pets.map((pet) => (pet.id === id ? { ...pet, ...patch } : pet)),
    unusedExperience,
    canRankUp,
    rankUpReason,
  };
};

/** Apply the same committed XP allocation to a loaded collection, or refetch an unknown pet revision. */
export const getAssignedPetCollection = (
  current: RouterOutputs["pets"]["getCollection"],
  update: PetExperienceUpdate | undefined,
): RouterOutputs["pets"]["getCollection"] | undefined => {
  if (
    !update ||
    !current.pets.some(
      (pet) => pet.id === update.id && pet.revision === update.previousRevision,
    )
  )
    return;
  const {
    id,
    previousRevision: _previous,
    unusedExperience: _unused,
    canRankUp: _canRankUp,
    rankUpReason: _reason,
    ...patch
  } = update;
  return {
    ...current,
    pets: current.pets.map((pet) => (pet.id === id ? { ...pet, ...patch } : pet)),
  };
};

/** Retain source stat proportions and credit transferred assigned XP to the destination's unused bank. */
export const getTransferPetExperienceUpdate = (
  source: UserPet,
  amount: number,
  user: Pick<UserData, "updatedAt" | "activePetId">,
  destinationId: string,
  now: Date,
) => ({
  source: {
    ...getPetTransferStats(source, amount),
    experience: source.experience - amount,
  },
  userPatch: { updatedAt: getNextUserSnapshotAt(user.updatedAt, now) },
  userDelta: {
    money: -PET_EXPERIENCE_TRANSFER_COST,
    ...(user.activePetId === destinationId ? { petExperience: amount } : {}),
  },
});

/** Public settings fields that cannot expose artwork generation leases or owner secrets. */
type PetSettings = Pick<
  UserPet,
  | "name"
  | "gender"
  | "battleEnabled"
  | "spawnPosition"
  | "aiRules"
  | "includeDefaultRules"
>;

/** Publish only the committed settings and snapshot metadata; recovery needs a complete pet refresh. */
export const getSavedPetSettingsUpdate = (
  user: UserData,
  pet: UserPet,
  patch: Partial<PetSettings>,
  now: Date,
  recovered: boolean,
) => ({
  userPatch: recovered ? {} : { updatedAt: getNextUserSnapshotAt(user.updatedAt, now) },
  // The guarded write advances the pet even when recovery withholds the settings.
  recoveredPetRevision: recovered ? pet.revision + 1 : undefined,
  petSettingsUpdate: recovered
    ? undefined
    : {
        id: pet.id,
        ownerId: user.userId,
        previousOwnerUpdatedAt: user.updatedAt,
        previousRevision: pet.revision,
        revision: pet.revision + 1,
        updatedAt: now,
        name: patch.name ?? pet.name,
        gender: patch.gender ?? pet.gender,
        battleEnabled: patch.battleEnabled ?? pet.battleEnabled,
        spawnPosition: patch.spawnPosition ?? pet.spawnPosition,
        aiRules: patch.aiRules ?? pet.aiRules,
        includeDefaultRules: patch.includeDefaultRules ?? pet.includeDefaultRules,
      },
});

type PetSettingsUpdate = NonNullable<
  ReturnType<typeof getSavedPetSettingsUpdate>["petSettingsUpdate"]
>;

/** Advance only the matching owner's saved timestamp, preserving concurrent account changes. */
export const getSavedPetSettingsOwnerPatch = (
  user: Pick<UserData, "userId" | "updatedAt">,
  update: PetSettingsUpdate,
) =>
  user.userId === update.ownerId &&
  user.updatedAt.getTime() === update.previousOwnerUpdatedAt.getTime()
    ? { updatedAt: getNextUserSnapshotAt(user.updatedAt, update.updatedAt) }
    : undefined;

/** Reconcile selected settings only when both pet projections still hold the committed baseline. */
export const getSavedPetSettings = (
  current: RouterOutputs["pets"]["getPet"],
  update: PetSettingsUpdate | undefined,
): RouterOutputs["pets"]["getPet"] | undefined => {
  if (
    !update ||
    current.pet?.id !== update.id ||
    current.pet.revision !== update.previousRevision ||
    !current.pets.some(
      (pet) => pet.id === update.id && pet.revision === update.previousRevision,
    )
  )
    return;
  const {
    ownerId: _owner,
    previousOwnerUpdatedAt: _ownerAt,
    previousRevision: _previous,
    id,
    ...patch
  } = update;
  return {
    ...current,
    pet: { ...current.pet, ...patch },
    pets: current.pets.map((pet) => (pet.id === id ? { ...pet, ...patch } : pet)),
  };
};

/** Reconcile a loaded companion collection without changing eligibility, species or generation state. */
export const getSavedPetSettingsCollection = (
  current: RouterOutputs["pets"]["getCollection"],
  update: PetSettingsUpdate | undefined,
): RouterOutputs["pets"]["getCollection"] | undefined => {
  if (
    !update ||
    !current.pets.some(
      (pet) => pet.id === update.id && pet.revision === update.previousRevision,
    )
  )
    return;
  const {
    ownerId: _owner,
    previousOwnerUpdatedAt: _ownerAt,
    previousRevision: _previous,
    id,
    ...patch
  } = update;
  return {
    ...current,
    pets: current.pets.map((pet) => (pet.id === id ? { ...pet, ...patch } : pet)),
  };
};

/** Keep the edited species and its confirmed database timestamp together. */
export const getSavedPetSpecies = (
  current: NonNullable<RouterOutputs["petSpecies"]["get"]>,
  id: string,
  saved: ZodPetSpeciesType,
  updatedAt: Date | undefined,
) => (current.id === id && updatedAt ? { ...current, ...saved, updatedAt } : undefined);

/** Advance the owner cache to the timestamp claimed when revealing a companion's saved potential. */
export const getRevealedPetPotentialUserUpdate = (
  user: Pick<UserData, "updatedAt">,
  now: Date,
) => ({
  userPatch: { updatedAt: getNextUserSnapshotAt(user.updatedAt, now) },
});

/**
 * Record a meal: the fed companion's cooldown starts now, an inactive companion banks the
 * experience on its row and the selected view's unused experience grows by it either way.
 */
export const getFedPetUpdate = ({
  pet,
  isActive,
  experience,
  now,
}: {
  pet: Pick<UserPet, "id" | "revision" | "storedExperience">;
  isActive: boolean;
  experience: number;
  now: Date;
}): PetActionUpdate => ({
  pets: [
    getPetRevisionPatch(pet, now, {
      lastFedAt: now,
      ...(isActive ? {} : { storedExperience: pet.storedExperience + experience }),
    }),
  ],
  view: {
    petId: pet.id,
    canFeed: false,
    feedAvailableAt: getPetFeedAvailableAt(now),
    unusedExperienceGained: experience,
  },
});

/**
 * Swap the active companion: the new one hands its banked experience to the owner and the
 * previous one banks the owner's. An owner bank the statement settles itself (a queued
 * award) is unknown here, so the views refetch.
 */
export const getActivatedPetUpdate = ({
  pet,
  previous,
  ownerPetExperience,
  now,
}: {
  pet: Pick<UserPet, "id" | "revision">;
  previous: Pick<UserPet, "id" | "revision"> | undefined;
  ownerPetExperience: number | undefined;
  now: Date;
}): PetActionUpdate | undefined =>
  previous && ownerPetExperience === undefined
    ? undefined
    : {
        activePetId: pet.id,
        pets: [
          getPetRevisionPatch(pet, now, { storedExperience: 0 }),
          ...(previous
            ? [
                getPetRevisionPatch(previous, now, {
                  storedExperience: ownerPetExperience,
                }),
              ]
            : []),
        ],
      };

/** Save a companion's equipped jutsus and skills. */
export const getSavedPetAbilitiesUpdate = (
  pet: Pick<UserPet, "id" | "revision">,
  abilities: Pick<UserPet, "jutsuIds" | "skillIds">,
  now: Date,
): PetActionUpdate => ({
  pets: [
    getPetRevisionPatch(pet, now, {
      jutsuIds: abilities.jutsuIds,
      skillIds: abilities.skillIds,
    }),
  ],
});

/**
 * Evolve a companion: its new rank starts a fresh artwork allowance, so care and the next
 * evolution wait for that rank's portrait.
 */
export const getRankedUpPetUpdate = (
  pet: Pick<
    UserPet,
    | "id"
    | "revision"
    | "rank"
    | "experience"
    | "artRank"
    | "avatar"
    | "generationStatus"
    | "generationStartedAt"
  >,
  owner: Pick<UserData, "rank">,
  now: Date,
): PetActionUpdate => {
  const evolved = {
    rank: pet.rank + 1,
    generationAttempts: 0,
    generationStatus: "PENDING" as const,
    generationStartedAt: null,
  };
  const rankUpReason = petRankUpBlockMessage({ ...pet, ...evolved }, owner);
  return {
    pets: [getPetRevisionPatch(pet, now, evolved)],
    view: {
      petId: pet.id,
      canRankUp: rankUpReason === null,
      rankUpReason,
      ...(isPetAppearanceReady({ ...pet, ...evolved }) ? {} : { canFeed: false }),
      remainingGenerations: PET_MAX_GENERATION_ATTEMPTS,
      generationRetryAt: null,
    },
  };
};

/** Remove a released companion and, when it was active, the owner's active selection. */
export const getReleasedPetUpdate = (
  pet: Pick<UserPet, "id">,
  wasActive: boolean,
): PetActionUpdate => ({
  pets: [],
  releasedPetId: pet.id,
  ...(wasActive ? { activePetId: null } : {}),
});

/**
 * Apply a confirmed pet action to the selected pet view when every changed companion still
 * holds its replaced revision; a release or another selected companion needs a refetch.
 */
export const getPetActionView = (
  current: RouterOutputs["pets"]["getPet"],
  update: PetActionUpdate | undefined,
  inventoryChanges?: InventoryQuantityChange[],
): RouterOutputs["pets"]["getPet"] | undefined => {
  if (
    !update ||
    update.releasedPetId ||
    !hasPetRevisions(current.pets, update) ||
    (update.view && current.pet?.id !== update.view.petId)
  )
    return;
  const feedMeals = inventoryChanges
    ? getFedMeals(current.feedMeals, inventoryChanges)
    : current.feedMeals;
  if (!feedMeals) return;
  const { petId: _petId, unusedExperienceGained = 0, ...view } = update.view ?? {};
  const pet = current.pet && patchPet(current.pet, update);
  return {
    ...current,
    ...view,
    pet,
    pets: current.pets.map((entry) => patchPet(entry, update)),
    activePetId:
      update.activePetId === undefined ? current.activePetId : update.activePetId,
    unusedExperience: current.unusedExperience + unusedExperienceGained,
    nextRank:
      pet && pet.rank !== current.pet?.rank
        ? (PET_RANKS.find((rank) => rank.rank === pet.rank + 1) ?? null)
        : current.nextRank,
    feedMeals,
  };
};

/** Apply a confirmed pet action to a loaded collection, or refetch an unknown revision. */
export const getPetActionCollection = (
  current: RouterOutputs["pets"]["getCollection"],
  update: PetActionUpdate | undefined,
): RouterOutputs["pets"]["getCollection"] | undefined => {
  if (!update || !hasPetRevisions(current.pets, update)) return;
  const releasedPetId = update.releasedPetId;
  if (releasedPetId && !current.pets.some(({ id }) => id === releasedPetId)) return;
  return {
    pets: current.pets
      .filter(({ id }) => id !== releasedPetId)
      .map((entry) => patchPet(entry, update)),
    activePetId:
      update.activePetId === undefined ? current.activePetId : update.activePetId,
  };
};

/** Committed columns a pet action changes on one companion, behind the revision it replaced. */
const getPetRevisionPatch = (
  pet: Pick<UserPet, "id" | "revision">,
  now: Date,
  patch: PetActionPatch,
) => ({
  id: pet.id,
  previousRevision: pet.revision,
  patch: { ...patch, revision: pet.revision + 1, updatedAt: now },
});

/** Whether every companion the action changed is loaded at the revision it replaced. */
const hasPetRevisions = (
  pets: readonly Pick<UserPet, "id" | "revision">[],
  update: PetActionUpdate,
) =>
  update.pets.every(({ id, previousRevision }) =>
    pets.some((pet) => pet.id === id && pet.revision === previousRevision),
  );

/** Merge the committed columns of the action into a loaded companion. */
const patchPet = <Pet extends { id: string }>(
  pet: Pet,
  update: PetActionUpdate,
): Pet => {
  const changed = update.pets.find(({ id }) => id === pet.id);
  return changed ? { ...pet, ...changed.patch } : pet;
};

/** Take an eaten meal from the carried meals, dropping an emptied stack. */
const getFedMeals = <Meal extends { id: string; quantity: number }>(
  meals: Meal[],
  changes: InventoryQuantityChange[],
) =>
  changes.every((change) =>
    meals.some(
      (meal) => meal.id === change.id && meal.quantity === change.beforeQuantity,
    ),
  )
    ? meals.flatMap((meal) => {
        const change = changes.find(({ id }) => id === meal.id);
        if (!change) return [meal];
        return change.quantity > 0 ? [{ ...meal, quantity: change.quantity }] : [];
      })
    : undefined;

/** Committed companion columns a pet action can change. */
type PetActionPatch = Partial<
  Pick<
    UserPet,
    | "storedExperience"
    | "lastFedAt"
    | "jutsuIds"
    | "skillIds"
    | "rank"
    | "generationAttempts"
    | "generationStatus"
    | "generationStartedAt"
  >
>;

/** Confirmed pet-view changes of a care, selection, loadout, evolution or release action. */
export type PetActionUpdate = {
  pets: {
    id: string;
    previousRevision: number;
    patch: PetActionPatch & Pick<UserPet, "revision" | "updatedAt">;
  }[];
  activePetId?: string | null;
  releasedPetId?: string;
  view?: {
    petId: string;
    canFeed?: boolean;
    feedAvailableAt?: Date | null;
    unusedExperienceGained?: number;
    canRankUp?: boolean;
    rankUpReason?: string | null;
    remainingGenerations?: number;
    generationRetryAt?: Date | null;
  };
};

/** Owner update time, experience, earned experience and pet experience bank. */
type PetOwnerProgress = [
  number | undefined,
  number | undefined,
  number | undefined,
  number | undefined,
];
