import { LetterRanks } from "@/drizzle/constants";

export const statFilters = [
  "Highest",
  "Ninjutsu",
  "Genjutsu",
  "Taijutsu",
  "Bukijutsu",
  "Strength",
  "Intelligence",
  "Willpower",
  "Speed",
] as const;
export const rarities = ["ALL", ...LetterRanks] as const;

export type StatGenType = (typeof statFilters)[number];
