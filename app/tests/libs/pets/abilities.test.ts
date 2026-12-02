import { describe, expect, it } from "bun:test";
import { PetRarities } from "@/drizzle/constants";
import type { Jutsu, SkillTree } from "@/drizzle/schema";
import {
  getPetAbilityCapacity,
  isPetJutsuAllowed,
  isPetSkillAllowed,
  type PetAbilityLoadout,
  selectPetBattleAbilities,
  validatePetAbilities,
} from "@/libs/pets/abilities";
import { DamageTag, SummonTag } from "@/validators/combat";
import { ownedPetSkill, petJutsuFixture, petSkillFixture } from "./helpers/abilities";
import { petSpeciesFixture } from "./helpers/species";

const pet = (patch: Partial<PetAbilityLoadout> = {}): PetAbilityLoadout => ({
  rank: 4,
  experience: 100000,
  species: petSpeciesFixture(),
  jutsuIds: ["pet-strike"],
  skillIds: ["pet-muscle"],
  ...patch,
});
const validate = (
  patch: Partial<PetAbilityLoadout> = {},
  jutsus = [petJutsuFixture()],
  skills = [petSkillFixture()],
) =>
  validatePetAbilities({
    pet: pet(patch),
    owner: { rank: "ELITE JONIN" },
    jutsus,
    skills,
  });

describe("pet ability eligibility and rarity slots", () => {
  it("grants every rarity slot immediately regardless of pet rank", () => {
    for (const rank of [1, 10])
      expect(
        PetRarities.map(
          (rarity) =>
            getPetAbilityCapacity(pet({ rank, species: petSpeciesFixture({ rarity }) }))
              .maxSlots,
        ),
      ).toEqual([2, 3, 4, 5, 6]);
    expect(validate()).toBeNull();
    expect(validate({ jutsuIds: ["one", "two", "three"], skillIds: [] })).toContain(
      "slots",
    );
    const jutsus = ["one", "two", "three"].map((id) => petJutsuFixture({ id }));
    expect(
      validate(
        {
          rank: 1,
          species: petSpeciesFixture({ rarity: "LEGENDARY" }),
          jutsuIds: jutsus.map((entry) => entry.id),
          skillIds: [],
        },
        jutsus,
        [],
      ),
    ).toBeNull();
    expect(validate({ species: null })).toContain("species is unavailable");
  });

  it("restricts jutsus to their authored companion species including frozen battle loadouts", () => {
    const matching = petJutsuFixture({ requiredPetSpeciesId: pet().species!.id });
    const foreign = petJutsuFixture({ requiredPetSpeciesId: "different-species" });
    expect(validate({}, [matching])).toBeNull();
    expect(validate({}, [foreign])).toContain("different companion species");
    expect(validate({}, [petJutsuFixture()])).toBeNull();
    const selected = selectPetBattleAbilities({
      pet: pet(),
      owner: { rank: "ELITE JONIN" },
      jutsus: [foreign],
      skills: [ownedPetSkill()],
    });
    expect(selected.jutsus).toEqual([]);
    expect(selected.skills).toHaveLength(1);
  });

  it("allows high-rank jutsus and high-tier skills to share all available slots", () => {
    const jutsus = Array.from({ length: 3 }, (_, index) =>
      petJutsuFixture({ id: `strike-${index}`, jutsuRank: "S" }),
    );
    const skills = Array.from({ length: 3 }, (_, index) =>
      petSkillFixture({ id: `skill-${index}`, tier: 3 }),
    );
    const loadout = pet({
      rank: 1,
      experience: 0,
      species: petSpeciesFixture({ rarity: "LEGENDARY" }),
      jutsuIds: jutsus.map((entry) => entry.id),
      skillIds: skills.map((entry) => entry.id),
    });
    expect(validate(loadout, jutsus, skills)).toBeNull();
    expect(
      selectPetBattleAbilities({
        pet: loadout,
        owner: { rank: "ELITE JONIN" },
        jutsus,
        skills: skills.map((skill) => ownedPetSkill(skill)),
      }),
    ).toEqual({
      jutsus,
      skills: skills.map((skill) => ownedPetSkill(skill)),
    });
    expect(
      validate(
        { ...loadout, species: petSpeciesFixture({ rarity: "EPIC" }) },
        jutsus,
        skills,
      ),
    ).toContain("slots");
  });

  it("rechecks published/active choices and rejects duplicate selections", () => {
    expect(validate({}, [], [petSkillFixture()])).toContain("no longer available");
    expect(validate({}, [petJutsuFixture()], [])).toContain("no longer activated");
    expect(
      validate({ jutsuIds: ["pet-strike", "pet-strike"], skillIds: [] }),
    ).toContain("only once");
  });

  it("checks the pet's own level and rank instead of borrowing the owner's", () => {
    expect(
      validate({ rank: 1, experience: 0, skillIds: [] }, [
        petJutsuFixture({ requiredRank: "GENIN" }),
      ]),
    ).toContain("higher pet rank or level");
    expect(
      validate({ rank: 1, experience: 0, skillIds: [] }, [
        petJutsuFixture({ requiredLevel: 2 }),
      ]),
    ).toContain("higher pet rank or level");
    expect(
      validatePetAbilities({
        pet: pet(),
        owner: { rank: "STUDENT" },
        jutsus: [],
        skills: [],
      }),
    ).toContain("Your rank");
  });

  it("retains elite jutsu eligibility when the pet evolves from rank nine to ten", () => {
    const jutsu = petJutsuFixture({ requiredRank: "ELITE JONIN" });
    expect(validate({ rank: 9, skillIds: [] }, [jutsu], [])).toBeNull();
    expect(validate({ rank: 10, skillIds: [] }, [jutsu], [])).toBeNull();
  });

  it.each([
    { hidden: true },
    { injectableInBattle: true },
    { jutsuType: "EVENT" },
    { jutsuType: "NORMAL" },
    { battleUsageType: "PVP" },
    { jutsuRank: "H" },
    { bloodlineId: "line" },
    { villageId: "village" },
    { requiredSkillId: "skill" },
    { requiredBloodlineItemId: "item" },
    { requiredTaijutsuMastery: 1 },
    { jutsuWeapon: "SWORD" },
    { elementClassification: "Fire" },
    { chakraCost: -1 },
    { actionCostPerc: 0 },
    { effects: [SummonTag.parse({ aiId: "not-preloaded" })] },
    { effects: [DamageTag.parse({ calculation: "percentage", power: 101 })] },
    { effects: [DamageTag.parse({ elements: ["Fire"] })] },
  ] satisfies Partial<Jutsu>[])(
    "rejects content dependencies or invalid jutsu mechanics: %j",
    (patch) => {
      expect(isPetJutsuAllowed(petJutsuFixture(patch))).toBe(false);
    },
  );

  it.each([
    { hidden: true },
    { target: "ALLIES" },
    { target: "ENEMIES" },
    { skillType: "SPECIAL" },
    { requiredSkillIds: ["prerequisite"] },
    { effects: [SummonTag.parse({ aiId: "not-preloaded" })] },
  ] satisfies Partial<SkillTree>[])(
    "rejects non-standalone or non-self passive skills: %j",
    (patch) => {
      expect(isPetSkillAllowed(petSkillFixture(patch))).toBe(false);
    },
  );

  it("drops unavailable choices independently at battle initiation", () => {
    const selected = selectPetBattleAbilities({
      pet: pet({ jutsuIds: ["forgotten", "pet-strike"], skillIds: ["pet-muscle"] }),
      owner: { rank: "ELITE JONIN" },
      jutsus: [petJutsuFixture()],
      skills: [ownedPetSkill()],
    });
    expect(selected.jutsus.map((entry) => entry.id)).toEqual(["pet-strike"]);
    expect(selected.skills.map((entry) => entry.skillId)).toEqual(["pet-muscle"]);
    expect(
      selectPetBattleAbilities({
        pet: pet(),
        owner: { rank: "ELITE JONIN" },
        jutsus: [],
        skills: [{ ...ownedPetSkill(), activated: false }],
      }),
    ).toEqual({ jutsus: [], skills: [] });
  });
});
