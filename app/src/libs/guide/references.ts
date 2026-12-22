import * as C from "@/drizzle/constants";
import {
  ABSORB_CAP_RATIO,
  AFTERBURN_CAP_RATIO,
  COMBAT_SECONDS,
  DAMAGE_LEECH_CAP_RATIO,
  INITIATIVE_LEVEL_BONUS,
  INITIATIVE_TERRITORY_BONUS,
  REFLECT_CAP_RATIO,
} from "@/libs/combat/constants";
import { EFFECT_SORT_ORDER } from "@/libs/combat/effectOrder";
import { COMBAT_EFFECT_PREVENTS } from "@/libs/combat/prevention";
import type { GuideReferenceTable } from "@/libs/guide/referenceTables";
import { canAttackBracket } from "@/libs/profile";
import { htmlToPlainText } from "@/utils/sanitize";
import {
  getTagSchema,
  isActivityBonus,
  NEGATIVE_USER_EFFECT_TYPES,
  POSITIVE_USER_EFFECT_TYPES,
  tagTypes,
  type ZodAllTags,
} from "@/validators/combat";

const table = (
  key: string,
  title: string,
  columns: string[],
  rows: GuideReferenceTable["rows"],
): GuideReferenceTable => ({ key, title, columns, rows });
const entries = (values: Record<string, number>) => Object.entries(values);

/** Build progression and combat references directly from the definitions used by gameplay. */
export const getGuideConstantReferences = (slug: string): GuideReferenceTable[] => {
  switch (slug) {
    case "combat":
      return [
        table(
          "combat-rules",
          "Combat timing and effect caps",
          ["Rule", "Value"],
          [
            ["Turn duration (seconds)", COMBAT_SECONDS],
            [
              "Initiative per level above opponent average (%)",
              INITIATIVE_LEVEL_BONUS * 100,
            ],
            ["Initiative territory modifier (%)", INITIATIVE_TERRITORY_BONUS * 100],
            ["Combined Vamp and Lifesteal cap (%)", DAMAGE_LEECH_CAP_RATIO * 100],
            ["Absorb cap (%)", ABSORB_CAP_RATIO * 100],
            ["Reflect cap (%)", REFLECT_CAP_RATIO * 100],
            ["Afterburn cap (%)", AFTERBURN_CAP_RATIO * 100],
          ],
        ),
      ];
    case "stat-caps":
      return [
        table(
          "combat-caps",
          "Combat stat and level caps",
          ["Rank", "Offence", "Defence", "Each general", "Level"],
          C.USER_RANK_ORDER.map((rank) => {
            const cap = C.USER_CAPS[rank];
            return [rank, cap.STATS_CAP, cap.STATS_CAP, cap.GENS_CAP, cap.LVL_CAP];
          }),
        ),
        table(
          "medical-ranks",
          "Medical Ninja progression",
          ["Rank", "Total experience"],
          entries(C.MEDNIN_REQUIRED_EXP),
        ),
        table(
          "sage-ranks",
          "Sage Mode progression",
          ["Rank", "Total experience"],
          entries(C.SAGE_MASTERY_REQUIRED_EXP),
        ),
        table(
          "crafting-ranks",
          "Crafting progression",
          ["Rank", "Total experience"],
          entries(C.CRAFTING_REQUIRED_EXP),
        ),
        table(
          "gathering-ranks",
          "Gathering and Hunting progression",
          ["Rank", "Total experience"],
          entries(C.GATHERING_REQUIRED_EXP),
        ),
      ];
    case "training":
      return [
        table(
          "training-rates",
          "Energy and mastery caps",
          ["Rule", "Value"],
          [
            ["Stat points per Energy before bonuses", C.STATS_PER_ENERGY],
            ["XP per Energy before bonuses", C.STATS_PER_ENERGY],
            ["Each earned mastery cap", C.MAX_MASTERY_CAP],
            [
              "Shared Ninjutsu / Genjutsu / Taijutsu / Bukijutsu cap",
              C.TOTAL_MASTERY_CAP,
            ],
            ["Each elemental mastery cap", C.ELEMENTAL_MASTERY_CAP],
            ["Mastered element damage bonus (%)", C.ELEMENTAL_MASTERY_BOOST],
          ],
        ),
        table(
          "training-sessions",
          "Timed session efficiency",
          ["Session", "Efficiency (%)"],
          Object.entries(C.TRAINING_SPEED_CONFIG).map(([name, config]) => [
            name,
            config.efficiency,
          ]),
        ),
        table(
          "training-queues",
          "Waiting slots per queue",
          ["Support tier", "Waiting slots"],
          entries(C.QUEUE_WAITING_SLOTS),
        ),
        table(
          "mastery-ranks",
          "Mastery exams and training ceilings",
          ["Rank", "Default exam threshold", "Training ceiling"],
          C.MASTERY_RANKS.map((rank) => [
            rank,
            C.MASTERY_RANK_REQUIREMENTS[rank],
            C.MASTERY_RANK_CAPS[rank],
          ]),
        ),
        table(
          "energy-rewards",
          "Extra Energy rewards",
          ["Activity", "Energy"],
          [
            ...Object.entries(C.ENERGY_QUEST_REWARDS).map(([kind, amount]) => [
              kind,
              amount ?? 0,
            ]),
            ["Eligible PvP win", C.ENERGY_PVP_WIN_REWARD],
            ["Eligible PvP loss", C.ENERGY_PVP_LOSS_REWARD],
          ],
        ),
        table(
          "loyalty",
          "Village loyalty milestones",
          ["Days", "Bonus", "Additional percent"],
          C.VILLAGE_LOYALTY_TIERS.map((tier) => [tier.days, tier.bonus, tier.percent]),
        ),
      ];
    case "farming":
      return [
        table(
          "farm-shop",
          "Farm upgrades",
          ["Upgrade", "Farm coins", "Minimum level"],
          C.FARM_SHOP_ENTRIES.map((entry) => [entry.label, entry.cost, entry.minLevel]),
        ),
        table(
          "farm-unlocks",
          "Farming progression",
          ["Rule", "Value"],
          [
            ["Maximum farming level", C.FARMING_MAX_LEVEL],
            ["Growth stages", C.FARM_GROWTH_STAGES],
            ["Levels between plot unlocks", C.FARM_PLOT_PURCHASE_LEVEL_INTERVAL],
            ...C.FARM_LEVEL_EXTRACTOR_CAP.map(
              (entry) =>
                [`Extractors at farming level ${entry.level}`, entry.max] as [
                  string,
                  number,
                ],
            ),
          ],
        ),
      ];
    case "pets":
      return [
        table(
          "pet-support",
          "Supporter collection and daily choices",
          ["Tier", "Extra collection slots", "Daily choices"],
          C.FederalStatuses.map((tier) => [
            tier,
            C.PET_FED_COLLECTION_SLOTS[tier],
            C.PET_OPTION_COUNTS[tier],
          ]),
        ),
        table(
          "pet-odds",
          "Rarity weights for additional tier choices (%)",
          ["Tier", ...C.PetRarities],
          C.FederalStatuses.map((tier) => [
            tier,
            ...C.PetRarities.map(
              (rarity) => C.PET_SPECIES_RARITY_WEIGHTS[tier][rarity] / 100,
            ),
          ]),
        ),
        table(
          "pet-feeding",
          "Meal experience",
          ["Meal rarity", "Companion XP"],
          entries(C.PET_FEED_EXPERIENCE_BY_RARITY),
        ),
        table(
          "pet-abilities",
          "Ability slots",
          ["Pet rarity", "Slots"],
          entries(C.PET_ABILITY_SLOTS_BY_RARITY),
        ),
        table(
          "pet-progression",
          "Companion ranks",
          ["Rank", "Minimum owner rank", "Assigned XP required", "Level cap"],
          C.PET_RANKS.map((rank) => [
            rank.name,
            rank.minUserRank,
            rank.experienceRequired,
            rank.levelCap,
          ]),
        ),
        table(
          "pet-potential",
          "Companion potential",
          ["Potential", "Training ceiling multiplier"],
          C.PET_POTENTIAL_TIERS.map((tier) => [tier.title, tier.capMultiplier]),
        ),
        table(
          "pet-costs",
          "Collection, feeding and transfers",
          ["Rule", "Value"],
          [
            ["Additional adoption (reputation)", C.PET_REPLACEMENT_COST],
            ["Permanent slot (reputation)", C.PET_COLLECTION_SLOT_COST],
            ["Adoption or slot (Seichi Silver)", C.PET_SEICHI_SILVER_COST],
            ["Maximum permanent slots", C.PET_MAX_COLLECTION_SLOTS],
            ["Feeding cooldown (hours)", C.PET_FEED_COOLDOWN_HOURS],
            ["Same-species XP transfer (ryo)", C.PET_EXPERIENCE_TRANSFER_COST],
            [
              "Maximum assigned XP transferred (%)",
              C.PET_EXPERIENCE_TRANSFER_MAX_PERCENT,
            ],
          ],
        ),
      ];
    case "bracket-system":
      return [
        table(
          "pvp-brackets",
          "Combat brackets",
          ["Bracket", "Minimum XP", "Maximum XP / rank"],
          [
            [0, "Any", C.RANKS_RESTRICTED_FROM_PVP.join(" / ")],
            ...C.XP_BRACKETS.map((bracket) => [
              bracket.bracket,
              bracket.min,
              Number.isFinite(bracket.max) ? bracket.max : "No XP ceiling",
            ]),
            [C.ELITE_JONIN_BRACKET, "Any", "ELITE JONIN"],
          ],
        ),
        table(
          "pvp-eligibility",
          "Ordinary bracket eligibility before exemptions",
          ["Attacker bracket", "Eligible target brackets"],
          Array.from({ length: C.MAX_PVP_BRACKET }, (_, i) => i + 1).map((attacker) => [
            attacker,
            Array.from({ length: C.MAX_PVP_BRACKET }, (_, i) => i + 1)
              .filter((target) => canAttackBracket(attacker, target))
              .join(", "),
          ]),
        ),
        table(
          "pvp-timers",
          "PvP exposure and war participation",
          ["Rule", "Seconds"],
          [
            ["Bracket immunity lifted", C.BRACKET_IMMUNITY_LIFT_SECS],
            ["War participation", C.WAR_PARTICIPANT_SECS],
          ],
        ),
      ];
    case "combat-tags":
      return [
        table(
          "combat-glossary",
          "Supported combat effect tags",
          ["Tag", "Description"],
          tagTypes
            .filter(
              (type) =>
                !isActivityBonus({ type }) &&
                !type.startsWith("noncombat") &&
                ![
                  "unknown",
                  "increaseregeneration",
                  "rollbloodline",
                  "rollsagemode",
                  "removebloodline",
                  "repair",
                  "marriageslotincrease",
                  "increasejutsuslots",
                  "increasepetslots",
                  "unlockitemvariant",
                  "unlockrecipe",
                ].includes(type),
            )
            .map((type) => {
              const description = getTagSchema(
                type as ZodAllTags["type"],
              ).shape.description.safeParse(undefined);
              return [
                type,
                description.success ? htmlToPlainText(description.data) : type,
              ];
            }),
        ),
      ];
    case "cleansable-tags":
    case "clearable-tags": {
      const positive = slug === "clearable-tags";
      const types = positive ? POSITIVE_USER_EFFECT_TYPES : NEGATIVE_USER_EFFECT_TYPES;
      return [
        table(
          positive ? "clear-tags" : "cleanse-tags",
          positive
            ? "Positive effect classification"
            : "Negative effect classification",
          ["Tag"],
          tagTypes.filter((type) => types.has(type)).map((type) => [type]),
        ),
      ];
    }
    case "prevent-tags":
      return [
        table(
          "prevention",
          "Effect prevention",
          ["Effect", "Prevent checked"],
          Object.entries(COMBAT_EFFECT_PREVENTS)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([type, prevent]) => [type, prevent ?? ""]),
        ),
      ];
    case "combat-tag-priority":
      return [
        table(
          "effect-order",
          "Effect ordering within resolution phases",
          ["Position", "Tag"],
          EFFECT_SORT_ORDER.map((type, index) => [index + 1, type]),
        ),
      ];
    default:
      return [];
  }
};
