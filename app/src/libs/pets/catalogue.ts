/** Authored cosmetic identities and deterministic, owner-specific daily offerings. */
import alea from "alea";
import {
  type FederalStatus,
  FederalStatuses,
  PET_OPTION_COUNTS,
  PET_SPECIES_RARITY_WEIGHTS,
  PetRarities,
  type PetRarity,
} from "@/drizzle/constants";
import type { PetSpecies, UserData } from "@/drizzle/schema";
import { getUtcDayKey } from "@/utils/time";

/** A catalogue ID persisted on pets, with authored display and model-prompt text. */
export type PetAppearanceOption = {
  index: number;
  name: string;
  description: string;
};

/** Species additionally participate in rarity-weighted daily sampling. */
export type PetSpeciesOption = Pick<
  PetSpecies,
  | "id"
  | "name"
  | "description"
  | "rarity"
  | "isActive"
  | "potentialMode"
  | "potentialValue"
  | "potentialMin"
  | "potentialMax"
  | "potentialWeights"
>;

// Cosmetic array positions are persisted trait IDs; append new entries without reordering.
const options = (entries: readonly (readonly [string, string])[]) =>
  entries.map(([name, description], index) => ({ index, name, description }));

export const PET_PALETTES = options([
  ["Ember", "Warm russet, charcoal and amber"],
  ["Moonlit", "Silver, slate and pale blue"],
  ["Forest", "Moss green, bark brown and cream"],
  ["Sakura", "Rose pink, ivory and plum"],
  ["Ocean", "Deep navy, sea teal and pearl"],
  ["Sandstone", "Ochre, sand and warm white"],
  ["Storm", "Graphite, lavender grey and electric blue"],
  ["Sunrise", "Apricot, coral and soft gold"],
  ["Snow", "White, ice blue and cool grey"],
  ["Obsidian", "Black, dark violet and silver"],
  ["Jade", "Jade green, dark teal and cream"],
  ["Copper", "Copper brown, bronze and charcoal"],
  ["Amethyst", "Purple, lilac and pale silver"],
  ["Ruby", "Crimson, burgundy and warm grey"],
  ["Sapphire", "Royal blue, midnight and white"],
  ["Topaz", "Golden yellow, amber and cream"],
  ["Mint", "Mint green, pale aqua and ivory"],
  ["Lilac", "Lilac, soft violet and porcelain"],
  ["Peach", "Peach, warm beige and rose"],
  ["Autumn", "Burnt orange, chestnut and mustard"],
  ["Dusk", "Dusky mauve, ink blue and rose gold"],
  ["Dawn", "Soft coral, pale blue and ivory"],
  ["Ash", "Ash grey, smoke blue and chalk"],
  ["Honey", "Honey gold, warm brown and cream"],
  ["Lagoon", "Turquoise, deep green and pearl"],
  ["Plum", "Dark plum, rose and silver"],
  ["Cocoa", "Chocolate brown, caramel and ivory"],
  ["Lichen", "Sage, muted olive and stone"],
  ["Coral", "Coral red, sea blue and cream"],
  ["Midnight", "Midnight blue, violet and moon silver"],
  ["Lotus", "Lotus pink, leafy green and white"],
  ["Monochrome", "Black, white and carefully shaded grey"],
] as const);

export const PET_CHARACTERISTICS = options([
  ["Star marking", "A small star-shaped forehead marking"],
  ["Crescent marking", "A small crescent-shaped forehead marking"],
  ["Spiral marking", "A gentle spiral pattern on the shoulder or wing"],
  ["Leaf marking", "A small leaf-shaped marking on the cheek"],
  ["Bright eyes", "Large bright eyes with a clear highlight"],
  ["Mismatched eyes", "Two distinct, harmonious eye colours"],
  ["Fluffy crest", "A soft decorative crest on the head"],
  ["Tufted silhouette", "Small ornamental tufts along the silhouette"],
  ["Striped accents", "Fine contrasting stripe accents"],
  ["Dappled accents", "Small contrasting dappled spots"],
  ["Pale tips", "Light-coloured tips on ears, wings or limbs"],
  ["Dark tips", "Dark-coloured tips on ears, wings or limbs"],
  ["Neck scarf", "A small plain cloth scarf around the neck"],
  ["Cord bracelet", "A simple woven cord on one limb"],
  ["Bell charm", "A small round bell charm on a woven collar"],
  ["Leaf charm", "A little carved leaf charm on a woven collar"],
] as const);

export const PET_AURAS = options([
  ["Wind", "A few subtle pale wind wisps close to the body"],
  ["Water", "A few subtle floating blue water droplets"],
  ["Ember", "A few tiny warm ember motes without fire or smoke"],
  ["Earth", "A few subtle golden dust motes"],
  ["Lightning", "A few short, gentle violet sparks"],
  ["Moon", "A faint cool moonlit glow at the silhouette"],
  ["Leaf", "Two or three tiny drifting leaf-shaped motes"],
  ["Spirit", "A few faint pearl-coloured spirit motes"],
] as const);

/**
 * The tracking hound the player rescues in the Academy Trials: the Bondkeepers offer
 * it, ready-made, as the first companion. Its traits are fixed so the rescued pup looks
 * the same for everyone; violet sparks echo the shard it carried.
 */
export const SANCTUARY_PUP = {
  speciesId: "pet-species-2",
  paletteIndex: 9,
  characteristicIndex: 14,
  auraIndex: 4,
  name: "Kuro",
  gender: "MALE",
} as const;

/** Whether an adoption asks for exactly the Sanctuary pup's preset appearance. */
export const isSanctuaryPupPreset = (input: {
  speciesId: string;
  paletteIndex: number;
  characteristicIndex: number;
  auraIndex: number;
}) =>
  input.speciesId === SANCTUARY_PUP.speciesId &&
  input.paletteIndex === SANCTUARY_PUP.paletteIndex &&
  input.characteristicIndex === SANCTUARY_PUP.characteristicIndex &&
  input.auraIndex === SANCTUARY_PUP.auraIndex;

/** Stable ordering keeps a subscriber's additional choices from replacing their free choices. */
const dailyOptions = (
  catalogue: readonly PetAppearanceOption[],
  seed: string,
  count: number,
) =>
  catalogue
    .map((option) => ({ option, score: alea(`${seed}:${option.index}`)() }))
    .sort((a, b) => a.score - b.score || a.option.index - b.option.index)
    .slice(0, count)
    .map(({ option }) => option);

/** Every tier's menu is a prefix of the largest one, so species are rolled at that size. */
const MAX_PET_OPTION_COUNT = Math.max(...Object.values(PET_OPTION_COUNTS));

/**
 * Distinct tier menu boundaries from least-visible to most-visible yesterday.
 * Each slot draws from the least-visible non-empty band above its own tier's
 * menu size before falling back to the full remaining pool, minimizing
 * consecutive-day repeats for every tier without pinning bonus-slot species.
 */
const TIER_REST_CUTOFFS = [...new Set(Object.values(PET_OPTION_COUNTS))].sort(
  (a, b) => b - a,
);

/**
 * Static per-slot roll metadata derived from tier boundaries:
 * - `maxPoolIndex`: highest rest-band index unseen by this slot's tier yesterday.
 * - `restPoolIndex`: rest-band index assigned to an animal offered in this slot yesterday
 *   (`-1` when every tier saw it).
 * - `weights`: rarity weights used when rolling this slot.
 */
const SLOT_CONFIG = Array.from({ length: MAX_PET_OPTION_COUNT }, (_, slot) => {
  const tier = FederalStatuses.find((status) => slot < PET_OPTION_COUNTS[status]);
  if (!tier) throw new Error(`No federal tier covers pet option slot ${slot}`);
  const tierCount = PET_OPTION_COUNTS[tier];
  return {
    maxPoolIndex: TIER_REST_CUTOFFS.indexOf(tierCount),
    restPoolIndex: TIER_REST_CUTOFFS.findIndex((cutoff) => slot >= cutoff),
    weights: PET_SPECIES_RARITY_WEIGHTS[tier],
  };
});

/** Candidate pool partitioned by rarity so each slot rolls directly over non-empty buckets. */
type RarityPool = {
  total: number;
  byRarity: Record<PetRarity, PetSpeciesOption[]>;
};

const createRarityPool = (): RarityPool => ({
  total: 0,
  byRarity: {
    COMMON: [],
    UNCOMMON: [],
    RARE: [],
    EPIC: [],
    LEGENDARY: [],
  },
});

const addToRarityPool = (pool: RarityPool, entry: PetSpeciesOption) => {
  pool.byRarity[entry.rarity].push(entry);
  pool.total += 1;
};

/**
 * Every tier sees the same prefix. Additional subscriber slots roll with that
 * tier's better rarity weights, without replacing any previously offered animal.
 * Rarity is rolled before species so a tier's odds do not depend on bucket size.
 * Each slot prefers species unseen by its tier yesterday (ordered from least-visible
 * to most-visible across higher tiers) and falls back to all remaining species once
 * none are left, avoiding consecutive-day repeats whenever at least twice a tier's
 * menu size is active while letting every species circulate through the catalogue.
 */
const dailySpecies = (
  active: readonly PetSpeciesOption[],
  seed: string,
  previous: readonly PetSpeciesOption[],
) => {
  const random = alea(seed);
  const pools = TIER_REST_CUTOFFS.map(() => createRarityPool());
  for (const entry of active) {
    const previousIndex = previous.indexOf(entry);
    const poolIndex =
      previousIndex < 0 ? 0 : (SLOT_CONFIG[previousIndex]?.restPoolIndex ?? -1);
    const pool = poolIndex >= 0 ? pools[poolIndex] : undefined;
    if (pool) addToRarityPool(pool, entry);
  }
  let fallback: RarityPool | undefined;
  const selected: PetSpeciesOption[] = [];
  for (const config of SLOT_CONFIG) {
    let pool = fallback;
    if (!pool) {
      for (let index = 0; index <= config.maxPoolIndex; index += 1) {
        const candidate = pools[index];
        if (candidate && candidate.total > 0) {
          pool = candidate;
          break;
        }
      }
      if (!pool) {
        fallback = createRarityPool();
        for (const entry of active) {
          if (!selected.includes(entry)) addToRarityPool(fallback, entry);
        }
        pool = fallback;
      }
    }
    if (pool.total === 0) break;
    const { weights } = config;
    let totalWeight = 0;
    for (const rarity of PetRarities) {
      const weight = weights[rarity];
      if (weight > 0 && pool.byRarity[rarity].length > 0) totalWeight += weight;
    }
    let roll = random() * totalWeight;
    let chosenBucket: PetSpeciesOption[] | undefined;
    for (const rarity of PetRarities) {
      const weight = weights[rarity];
      const bucket = pool.byRarity[rarity];
      if (weight > 0 && bucket.length > 0) {
        roll -= weight;
        if (roll < 0) {
          chosenBucket = bucket;
          break;
        }
      }
    }
    if (!chosenBucket)
      throw new Error("No available companion species for rarity roll");
    const pickIndex = Math.floor(random() * chosenBucket.length);
    const chosen = chosenBucket[pickIndex];
    if (!chosen) throw new Error("No companion species in selected rarity");
    selected.push(chosen);
    chosenBucket.splice(pickIndex, 1);
    pool.total -= 1;
  }
  return selected;
};

/**
 * Roll the full species menu for `dayKey`, resting the previous day's menu. Each
 * UTC month starts a fresh chain, so a menu is replayed from at most 31 rolls
 * instead of being stored, and consecutive days within a month never repeat a
 * species for any tier while at least twice that tier's menu size is active.
 */
const dailySpeciesMenu = (
  species: readonly PetSpeciesOption[],
  userId: string,
  dayKey: string,
) => {
  const active = species
    .filter((entry) => entry.isActive)
    .sort((a, b) => a.id.localeCompare(b.id));
  if (active.length === 0) return [];
  const lastDate = Number(dayKey.slice(8, 10));
  let menu: PetSpeciesOption[] = [];
  for (let date = 1; date <= lastDate; date += 1) {
    menu = dailySpecies(
      active,
      `${userId}:${dayKey.slice(0, 8)}${String(date).padStart(2, "0")}:species`,
      menu,
    );
  }
  return menu;
};

/**
 * Reproduce an owner's UTC-day offerings from the current available species.
 * Subscriber tiers extend the same ordered prefix; species are drawn without
 * replacement and the other trait families use independent deterministic seeds.
 * Remove claims after rolling so adoption cannot replace a consumed daily offer.
 */
export const getDailyPetOptions = (
  userId: string,
  federalStatus: FederalStatus,
  species: readonly PetSpeciesOption[],
  dayKey = getUtcDayKey(),
  claims?: UserData["petDailyClaims"],
) => {
  const count = PET_OPTION_COUNTS[federalStatus];
  const seed = `${userId}:${dayKey}`;
  return {
    species: dailySpeciesMenu(species, userId, dayKey)
      .slice(0, count)
      .filter(({ id }) => claims?.dayKey !== dayKey || !claims.speciesIds.includes(id)),
    palettes: dailyOptions(PET_PALETTES, `${seed}:palette`, count),
    characteristics: dailyOptions(PET_CHARACTERISTICS, `${seed}:characteristic`, count),
    auras: dailyOptions(PET_AURAS, `${seed}:aura`, count),
  };
};

/** Verify all four submitted catalogue IDs belong to the supplied daily offerings. */
export const isAvailablePetAppearance = (
  selection: {
    speciesId: string;
    paletteIndex: number;
    characteristicIndex: number;
    auraIndex: number;
  },
  choices: ReturnType<typeof getDailyPetOptions>,
) =>
  choices.species.some(({ id }) => id === selection.speciesId) &&
  choices.palettes.some(({ index }) => index === selection.paletteIndex) &&
  choices.characteristics.some(
    ({ index }) => index === selection.characteristicIndex,
  ) &&
  choices.auras.some(({ index }) => index === selection.auraIndex);

/**
 * Built-in evolution milestones by rank (index = rank - 1), in three phases: growth to an
 * athletic adult, a seasoned fighter, then an ascended spirit and legendary apex. Each rank
 * names one or two readable changes and may refine or replace earlier features instead of
 * stacking them, so the final form impresses through elegance rather than bulk. Signature
 * features start in their simplest form and grow: antlers, horns, crests, manes and plumes
 * start small (multi-tailed species add tails through a separate tail stage). Species rank
 * concepts override them.
 */
export const PET_RANK_APPEARANCES = [
  "Growth phase, a fresh companion: a slender, light-framed young adult drawn small, about 60% of the canvas height with wide empty space around it, in an alert relaxed stance with a smooth simple coat, feathers or scales. Its signature features are in their simplest, earliest form: any antlers, horns, crest, mane, frill or long plumes this species naturally has are only small, short beginnings. No armour, ornament or exaggerated features",
  "Growth phase, a scout: it grows to about 70% of the canvas height with longer, more athletic limbs and a firm, confident stance with the head held higher. Any antlers, horns, crest, mane or plumes it naturally has grow slightly longer but stay modest. Its face and markings stay the same; nothing else is added",
  "Growth phase, an athletic adult: it reaches its full adult size, about 75% of the canvas height, with a defined athletic build true to its species (a bear stays sturdy, a fox stays slender) under a smooth, close-fitting coat, feathers or scales, in a poised forward-ready stance. Any antlers, horns, crest, mane or plumes it naturally has reach about half their final size",
  "Seasoned fighter phase, natural weapons: one bold native change, visibly stronger natural weapons such as a firmer jaw with bared fangs, longer sharp claws or talons, a heavier hooked beak, mandibles or pincers, whichever this species has. Everything else stays as before",
  "Seasoned fighter phase, refined crest: sculpt its native crest, mane, ruff, ear tufts, head feathers, frill or fins into one sleek, well-defined shape that frames the head. It is tidier and more striking, never fluffier or larger overall.",
  "Seasoned fighter phase, battle markings: add crisp, bold battle markings painted on the body, such as clean stripes, chevrons or swirls in the palette's accent colour across the face, shoulders and legs. Keep the coat, feathers or scales smooth and the silhouette unchanged",
  "Ascended phase, spirit markings: its battle markings now glow as crisp luminous lines in the aura's colour, drawn on the body only. Its most elegant existing feature, such as the tails of a spirit fox, a long tail, tail feathers, fins, crest, mane, antlers or ear tufts, becomes longer and more flowing, each part clearly separate. Never lengthen a short tail: a bear, panda, rabbit or similar keeps its short tail and refines its crest, ears or markings instead",
  "Ascended phase, ceremonial ornament: add one tasteful ceremonial ornament sized for the animal, such as an ornate gold collar, neck ring or chest medallion with a few small hanging tassels or charms in the palette's accent colour. It is jewellery, not armour; the body stays unchanged",
  "Ascended phase, regal bearing: a new dignified pose with head raised high, chest forward and one forelimb lifted mid-stride (or wings half-raised for a flyer); a four-legged animal stays on all fours, never rearing up like a human, still in three-quarter view facing left, with a cleaner, more elegant silhouette, species-true proportions and sleek coat, feathers or scales lying close to the body. Keep its ceremonial ornament and remove leftover clutter",
  "Legendary apex: a majestic, sleek guardian spirit in a heroic, commanding pose facing left, head high, its native tail or tails, plumes or fins sweeping in one graceful curve. The tips of its tails, ears, crest, feathers or fins take on a bright aura-coloured, flame-like colour, it bears a small glowing sigil on the forehead, and it still wears its ceremonial ornament, now finer with gold filigree and a jewel. The most impressive form through elegance, presence and ornament, never bulkier, spikier or fluffier than before",
] as const;
