import type { LucideIcon } from "lucide-react";
import {
  Biohazard,
  ChevronsUp,
  Coins,
  Footprints,
  Link,
  Shield,
  Swords,
  TriangleAlert,
  Users,
} from "lucide-react";
import type { JutsuEffectMark } from "@/libs/jutsuDisplay";

/** What stands for each kind of effect, on tiles, in the details and in the filters. */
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
