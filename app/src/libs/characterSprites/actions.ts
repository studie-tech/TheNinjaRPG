import type { CharacterAnimationName } from "@/validators/characterSprites";

// A basic strike has no weapon metadata. Only known melee grips can use its
// sweeping motion. Utility props, ranged equipment and bare hands keep the punch.
const meleeGrips = new Set([
  "axe",
  "bell-hammer",
  "club",
  "dagger",
  "fan",
  "flail",
  "hammer",
  "hachiwara",
  "katana",
  "paired-daggers",
  "paired-katana",
  "resonance-fork",
  "saber",
  "sickle",
  "spear",
  "staff",
  "sword",
  "trident",
  "whip",
  "weapon-a40f5c2bc7",
  "weapon-c3921731e5",
  "caged-crystal-staff",
  "cinder-sabre",
  "elemental-staff",
  "frost-crescent-cleaver",
  "great-katana",
  "jewel-staff",
  "leaf-spear",
  "notched-field-blade",
  "patrol-leaf-spear",
  "serpent-broadsword",
  "streamered-leaf-spear",
  "studded-war-club",
  "sword-arming",
  "tide-trident",
]);

/** Presentation follows action semantics without revealing an unrevealed content identifier. */
export const spriteActionAnimation = (
  action: {
    id: string;
    type: string;
    data?: {
      statClassification?: string | null;
      weaponType?: string;
      characterProfile?: string | null;
    };
    effects: { type: string }[];
  },
  equipmentProfile = action.data?.characterProfile,
): CharacterAnimationName => {
  if (["move", "flee", "replacementTechnique"].includes(action.id)) return "walk";
  if (action.id === "defensiveStance") return "block";
  if (["wait", "meditate", "offensiveStance"].includes(action.id)) return "idle";
  if (action.id === "basicAttack")
    return meleeGrips.has(equipmentProfile ?? "") ? "slash" : "punch";
  const weapon = action.data?.weaponType;
  if (weapon === "BOW") return equipmentProfile === "crossbow" ? "crossbow" : "shoot";
  if (
    weapon === "SHURIKEN" ||
    ["shuriken", "boomerang"].includes(equipmentProfile ?? "")
  )
    return "throw";
  if (weapon === "FIST_WEAPON") return "punch";
  if (weapon && weapon !== "NONE") return "slash";
  if (["Taijutsu", "Bukijutsu"].includes(action.data?.statClassification ?? ""))
    return "punch";
  return "spellcast";
};
