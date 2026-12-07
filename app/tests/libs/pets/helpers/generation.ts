/** The slim artwork progress the server polls for the companions a view shows. */
export const petGenerationStatus = (
  pets: readonly {
    id?: string;
    rank?: number;
    artRank?: number;
    avatar?: string | null;
    generationStatus?: string;
    generationStartedAt?: Date | null;
    generationAttempts?: number;
  }[],
) =>
  pets.map((pet) => ({
    id: pet.id,
    rank: pet.rank,
    artRank: pet.artRank,
    avatar: pet.avatar,
    generationStatus: pet.generationStatus,
    generationStartedAt: pet.generationStartedAt,
    generationAttempts: pet.generationAttempts,
  }));
