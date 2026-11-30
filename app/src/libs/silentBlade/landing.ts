/**
 * Copy for the public Silent Blade page: the lobby renders it and the route's structured
 * data repeats the FAQ, so search results and the page always agree.
 */
import {
  SB_CONTRACTS,
  SB_HEAT_LEVELS,
  SB_REGION_INFO,
  SB_REGIONS,
  SB_TRAINING,
} from "@/libs/silentBlade/content";

/** The public page's title for search results and the browser tab. */
export const SB_LANDING_TITLE = "Silent Blade: Free Ninja Stealth Game";

/** The search snippet: what the game is and that it is free, within about 155 characters. */
export const SB_LANDING_DESCRIPTION =
  "Play a free ninja stealth game in your browser. Slip past guards' vision cones, hide in the bushes and take down marked outlaws unseen. New contract daily.";

/** Questions a new player asks before their first contract, answered for the page and search. */
export const SB_LANDING_FAQ = [
  {
    question: "Is Silent Blade free to play?",
    answer:
      "Yes. It runs in your browser on desktop and mobile, with nothing to download and nothing to buy.",
  },
  {
    question: "How do I play?",
    answer:
      "Walk with WASD, the arrow keys or by dragging anywhere on the camp. Every outlaw watches along a cone of sight: stay out of it, or hide still in a bush. Reach a marked outlaw from outside its cone and you take it down on your own. Take down every marked target to clear the contract.",
  },
  {
    question: "What happens if I am seen?",
    answer:
      "An outlaw who glimpses you grows suspicious, and its cone fills. If it fills completely the outlaw raises the alarm, calls its comrades and throws kunai. Break its line of sight behind a hut or a tree, or throw a smoke bomb, and the camp goes back to searching.",
  },
  {
    question: "How are stars earned?",
    answer:
      "Each contract has three stars: one for clearing it, one for clearing it as a ghost without anyone raising the alarm, and one for beating its par time. Stars pay marks, which buy new techniques in the Shadow Den.",
  },
  {
    question: "How many contracts are there?",
    answer: `${SB_REGIONS.length * SB_CONTRACTS} contracts across ${SB_REGIONS.length} regions of Seichi: ${SB_REGIONS.map((region) => SB_REGION_INFO[region].name).join(", ")}. Each region ends with its captain, who can only be taken from behind, and then opens ${SB_HEAT_LEVELS} heat levels that add a harsher rule each. A shared daily contract adds a new camp every day.`,
  },
  {
    question: "What is the elusive contract?",
    answer:
      "Every Monday a new elusive contract opens: one well-guarded captain in a camp with two extra rules, the same for everyone that week. You get one attempt, and the captain flees the moment anyone raises the alarm. Clearing it pays triple marks, and signed-in players earn a bounty.",
  },
  {
    question: "Is there a leaderboard?",
    answer:
      "Yes. Everyone plays the same daily contract and the same weekly elusive contract. Signed-in players' verified clears rank by stars and then by time, and every clear scores for the player's village in the weekly village standings.",
  },
  {
    question: "Do I need an account?",
    answer:
      "No. Press Play and your first contract starts at once. Your marks, techniques and stars are kept on your device.",
  },
  {
    question: "What is TheNinja-RPG?",
    answer:
      "TheNinja-RPG is a free online ninja role-playing game set in the land of Seichi, with villages, bloodlines, missions and battles against other players. Silent Blade is one of its minigames.",
  },
] as const;

/** Numbers the landing quotes. */
export const SB_LANDING_STATS = {
  contracts: SB_REGIONS.length * SB_CONTRACTS,
  regions: SB_REGIONS.length,
  techniques: SB_TRAINING.length,
} as const;
