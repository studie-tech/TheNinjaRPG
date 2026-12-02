import type { KessenGauntletConfiguration } from "@/validators/kessenGauntlet";

/** Apply a staff save only to the configuration revision the mutation edited. */
export const getSavedKessenGauntlet = <
  T extends { revision: number; configuration: KessenGauntletConfiguration },
>(
  current: T | undefined,
  expectedRevision: number,
  saved: { revision: number; configuration: KessenGauntletConfiguration },
): T | undefined =>
  current?.revision === expectedRevision ? { ...current, ...saved } : current;
