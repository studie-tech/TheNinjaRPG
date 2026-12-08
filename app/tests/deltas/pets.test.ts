import { describe, expect, it } from "bun:test";
import type { RouterOutputs } from "@/app/_trpc/client";
import {
  getActivatedPetUpdate,
  getFedPetUpdate,
  getPetActionCollection,
  getPetActionView,
  getRankedUpPetUpdate,
  getReleasedPetUpdate,
  getSavedPetAbilitiesUpdate,
} from "@/deltas/pets";
import { PET_MAX_GENERATION_ATTEMPTS, PET_RANKS } from "@/drizzle/constants";
import { getPetFeedAvailableAt } from "@/utils/time";

type PetView = RouterOutputs["pets"]["getPet"];
type Collection = RouterOutputs["pets"]["getCollection"];

const now = new Date("2026-12-07T12:00:00Z");
const pet = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  revision: 3,
  rank: 2,
  experience: 0,
  storedExperience: 40,
  artRank: 2,
  avatar: `/${id}.webp`,
  generationStatus: "READY" as const,
  generationStartedAt: null,
  generationAttempts: 1,
  lastFedAt: null,
  jutsuIds: [],
  skillIds: [],
  ...overrides,
});
const active = pet("active", { storedExperience: 0 });
const resting = pet("resting");
const view = (selected = active) =>
  ({
    pet: selected,
    pets: [active, resting],
    activePetId: active.id,
    unusedExperience: 100,
    canFeed: true,
    feedAvailableAt: null,
    canRankUp: false,
    rankUpReason: "Not yet",
    nextRank: PET_RANKS[2],
    remainingGenerations: 2,
    generationRetryAt: null,
    feedMeals: [{ id: "meal", quantity: 1 }],
  }) as unknown as PetView;
const collection = () =>
  ({ pets: [active, resting], activePetId: active.id }) as unknown as Collection;

describe("pet action cache updates", () => {
  it("starts the cooldown, grows the unused bank and drops an eaten last meal", () => {
    const update = getFedPetUpdate({
      pet: resting,
      isActive: false,
      experience: 25,
      now,
    });
    const next = getPetActionView(view(resting as never), update, [
      { id: "meal", itemId: "rice", beforeQuantity: 1, quantity: 0 },
    ]);
    expect(next).toMatchObject({
      canFeed: false,
      feedAvailableAt: getPetFeedAvailableAt(now),
      unusedExperience: 125,
      feedMeals: [],
      pet: { lastFedAt: now, storedExperience: 65, revision: 4 },
    });
    expect(getPetActionCollection(collection(), update)?.pets[1]).toMatchObject({
      storedExperience: 65,
      revision: 4,
    });
  });

  it("moves the active selection and both experience banks across the collection", () => {
    const update = getActivatedPetUpdate({
      pet: resting,
      previous: active,
      ownerPetExperience: 100,
      now,
    });
    const next = getPetActionCollection(collection(), update);
    expect(next?.activePetId).toBe(resting.id);
    expect(next?.pets).toMatchObject([
      { id: active.id, storedExperience: 100, revision: 4 },
      { id: resting.id, storedExperience: 0, revision: 4 },
    ]);
    expect(getPetActionView(view(), update)).toMatchObject({
      activePetId: resting.id,
      unusedExperience: 100,
    });
    expect(
      getActivatedPetUpdate({
        pet: resting,
        previous: active,
        ownerPetExperience: undefined,
        now,
      }),
    ).toBeUndefined();
  });

  it("refetches views holding another revision or another selected companion", () => {
    const update = getSavedPetAbilitiesUpdate(
      { ...active, revision: 2 },
      { jutsuIds: ["j"], skillIds: [] },
      now,
    );
    expect(getPetActionView(view(), update)).toBeUndefined();
    expect(getPetActionCollection(collection(), update)).toBeUndefined();
    const fed = getFedPetUpdate({ pet: active, isActive: true, experience: 5, now });
    expect(getPetActionView(view(resting as never), fed)).toBeUndefined();
  });

  it("starts the evolved rank's artwork allowance and next milestone", () => {
    const update = getRankedUpPetUpdate(active, { rank: "JONIN" }, now);
    expect(getPetActionView(view(), update)).toMatchObject({
      pet: { rank: 3, generationStatus: "PENDING", generationAttempts: 0 },
      canFeed: false,
      canRankUp: false,
      remainingGenerations: PET_MAX_GENERATION_ATTEMPTS,
      generationRetryAt: null,
      nextRank: PET_RANKS.find(({ rank }) => rank === 4) ?? null,
    });
  });

  it("removes a released companion from the collection and refetches the pet view", () => {
    const update = getReleasedPetUpdate(active, true);
    expect(getPetActionCollection(collection(), update)).toEqual({
      pets: [resting],
      activePetId: null,
    } as never);
    expect(getPetActionView(view(), update)).toBeUndefined();
  });
});
