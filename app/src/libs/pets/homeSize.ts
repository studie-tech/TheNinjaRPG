/**
 * How large pets are at home beside a person of 11, in percent of the mansion painting's
 * height. The picture includes some air around the animal.
 */
const PET_HEIGHTS = { tiny: 4.2, small: 5.2, medium: 6.2, large: 7.4, huge: 8.8 };

/**
 * Species by the name staff give them; every other one is of medium size, so a renamed species
 * needs its new name here.
 */
const SPECIES_SIZES: Partial<Record<string, keyof typeof PET_HEIGHTS>> = {
  Bat: "tiny",
  Beetle: "tiny",
  Butterfly: "tiny",
  Chipmunk: "tiny",
  Dragonfly: "tiny",
  Frog: "tiny",
  Gecko: "tiny",
  Hamster: "tiny",
  Kingfisher: "tiny",
  Mantis: "tiny",
  Mole: "tiny",
  Moth: "tiny",
  Mouse: "tiny",
  Sparrow: "tiny",
  Axolotl: "small",
  Cat: "small",
  Chameleon: "small",
  Chinchilla: "small",
  Crab: "small",
  Crow: "small",
  Falcon: "small",
  Ferret: "small",
  Hare: "small",
  Hawk: "small",
  Hedgehog: "small",
  Marten: "small",
  Owl: "small",
  Rabbit: "small",
  Rat: "small",
  Raven: "small",
  Salamander: "small",
  Snake: "small",
  Squirrel: "small",
  Toad: "small",
  Turtle: "small",
  Weasel: "small",
  Boar: "large",
  Deer: "large",
  Hound: "large",
  Kitsune: "large",
  Leopard: "large",
  Panther: "large",
  Ram: "large",
  "Snow leopard": "large",
  Wolf: "large",
  Bear: "huge",
  Dragon: "huge",
  Elk: "huge",
  Lion: "huge",
  Panda: "huge",
  Phoenix: "huge",
  Tiger: "huge",
};

/** Height of a pet of this species; an unknown one is medium. */
export const getHomePetHeight = (species: string | undefined) =>
  PET_HEIGHTS[SPECIES_SIZES[species ?? ""] ?? "medium"];

/** Height of the largest pets, for places that have to suit every one. */
export const HOME_PET_MAX_HEIGHT = Math.max(...Object.values(PET_HEIGHTS));

/** How far apart a pet and a person stand side by side, measured like their heights. */
export const getHomePetGap = (height: number) => 1.35 + height * 0.35;

/** How far away a pet can still be stroked: side by side, with a little to spare. */
export const getHomePetReach = (height: number) => getHomePetGap(height) + 0.4;
