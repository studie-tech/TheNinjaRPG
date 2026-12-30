import type { LucideIcon } from "lucide-react";
import {
  Biohazard,
  ChevronsUp,
  Coins,
  Footprints,
  HandFist,
  Link,
  Shield,
  Sparkles,
  Sword,
  Swords,
  TriangleAlert,
  Users,
  Wind,
} from "lucide-react";
import type { StatType } from "@/drizzle/constants";
import type { JutsuEffectMark } from "@/libs/jutsuDisplay";

/** What stands for each kind of effect, in the details and in the filters. */
export const JUTSU_MARK_ICONS: Record<JutsuEffectMark, LucideIcon> = {
  Damage: Swords,
  Guard: Shield,
  Boost: ChevronsUp,
  Weaken: Biohazard,
  Control: Link,
  Summon: Users,
  Move: Footprints,
  Ryo: Coins,
  Drawback: TriangleAlert,
};

/** What stands for each class, at the side of the list and in the filters. */
export const JUTSU_CLASS_ICONS: Record<Exclude<StatType, "None">, LucideIcon> = {
  Ninjutsu: Wind,
  Genjutsu: Sparkles,
  Taijutsu: HandFist,
  Bukijutsu: Sword,
};
