/**
 * Vercel BotID configuration shared by the browser (`instrumentation-client.ts`) and the
 * tRPC server (`@/server/utils/botid`).
 *
 * Protected procedures use the Basic check level, which is free on every plan. Account
 * creation (`BOTID_DEEP_ANALYSIS_PROCEDURES`) uses Deep Analysis, which is billed per
 * `checkBotId()` call ($1 per 1,000 on Pro); at ~5,000 sign-ups a month that is ~$5. The
 * level must be identical on the client protect entry and on the server call, or
 * verification fails, so both sides derive it from here. A per-route `checkLevel` takes
 * precedence over the project setting, so keep Deep Analysis disabled in the Vercel
 * dashboard to avoid paying for it anywhere else.
 */
export type BotIdCheckLevel = "basic" | "deepAnalysis";
export const BOTID_CHECK_LEVEL: BotIdCheckLevel = "basic";

/** Protected procedures that get Deep Analysis instead of Basic: account creation only. */
export const BOTID_DEEP_ANALYSIS_PROCEDURES = ["register.createCharacter"] as const;

const deepAnalysisProcedures: ReadonlySet<string> = new Set(
  BOTID_DEEP_ANALYSIS_PROCEDURES,
);

/**
 * The check level for a request naming `paths`. A batch that includes a Deep Analysis
 * procedure is checked at that level as a whole, matching the client, which attaches the
 * challenge of the first protect entry that matches (Deep Analysis entries come first).
 */
export const botIdCheckLevelForPaths = (paths: readonly string[]): BotIdCheckLevel =>
  paths.some((path) => deepAnalysisProcedures.has(path))
    ? "deepAnalysis"
    : BOTID_CHECK_LEVEL;

/**
 * The only tRPC mutations BotID guards. Each check is a ~150-350 ms round trip to
 * api.vercel.com that the mutation waits for, so the list is limited to high-value
 * targets that a player triggers rarely: grind-loop starts, reward claims, value
 * transfers, account creation and the merch cart. Frequent actions (combat moves,
 * movement, equipping, chat) are deliberately left out.
 */
export const BOTID_PROTECTED_PROCEDURES = [
  // Training and grind loops
  "train.startTraining",
  "train.updateEnergyTrainingQueue",
  "train.startMasteryTraining",
  "train.updateMasteryTrainingQueue",
  "jutsu.startTraining",
  "stealth.trainCovert",
  "war.startWarMission",
  "war.completeWarMission",
  "war.attackWarCamp",
  "war.decryptCypherHunt",
  "war.startCypherBattle",
  "territoryWar.startBattle",
  "war.convertWarPoints",
  "quests.startQuest",
  "quests.startPetTask",
  "quests.startRandom",
  "coop.quest.create",
  "coop.quest.join",
  "quickPvp.join",
  "combat.startArenaBattle",
  "trial.startBattle",
  "kessen.startMatch",
  "kessen.startLesson",
  "kessenPvp.joinRankedQueue",
  "hunting.start",
  "farming.harvestPlot",
  "farming.harvestAll",
  "caravanOps.startOperation",
  // Daily and once-per-period rewards
  "profile.claimVotes",
  "survey.submit",
  "activityStreak.claimStreakDay",
  "resourceSilos.claim",
  "bank.claimInterest",
  "occupation.submitSupplyRequest",
  "raids.claimDamageReward",
  "quests.collectPetTask",
  "coop.dungeon.claim",
  "trial.claimRewards",
  "trial.claimLeaderboardReward",
  "pvpRank.claimSeasonRewards",
  "towerDefense.claimRun",
  "chakraStorm.claimRun",
  "silentBlade.claimRun",
  "warehouse.withdraw",
  "caravanOps.claimLoot",
  "kessenCollection.chooseStarter",
  "kessen.claimFirstWinChoice",
  // Account creation and value transfer
  "register.createCharacter",
  "pets.acquirePet",
  "pets.generateAppearance",
  "bank.transfer",
  "blackmarket.createOffer",
  "blackmarket.takeOffer",
  "auction.createAuctionListing",
  "auction.placeBid",
  "auction.createAuctionOffer",
  "auction.acceptAuctionOffer",
  "occupation.submitServiceRequest",
  "occupation.respondToServiceRequest",
  // Merch cart
  "merch.addToCart",
  "merch.updateCart",
  "merch.checkout",
] as const;

const protectedProcedures: ReadonlySet<string> = new Set(BOTID_PROTECTED_PROCEDURES);

/** Whether a tRPC procedure path is one BotID guards. */
export const isBotIdProtectedProcedure = (path: string) =>
  protectedProcedures.has(path);

/**
 * Request header the BotID client sets on every request it protects. A protected
 * mutation without it comes from a page that never attached a challenge: a tab still
 * running a bundle from before the procedure was protected, or a script.
 */
export const BOTID_CHALLENGE_HEADER = "x-is-human";

/**
 * Requests the BotID client attaches its challenge headers to: one entry per protected
 * procedure.
 *
 * httpBatchLink sends every mutation as a POST to `/api/trpc/<path>[,<path>...]?batch=1`
 * and every query as a GET (no `methodOverride` is configured). BotID matches the
 * pathname only, escapes the dots, and turns `*` into `.*`, so `/api/trpc/*<procedure>*`
 * also matches a batch that carries the procedure alongside others (with `,` or `%2C`
 * between them). No procedure name contains another one, so nothing else matches.
 */
export const BOTID_PROTECTED_ROUTES = [...BOTID_PROTECTED_PROCEDURES]
  // botid uses the first matching entry, so Deep Analysis entries must come first.
  .sort(
    (a, b) =>
      Number(deepAnalysisProcedures.has(b)) - Number(deepAnalysisProcedures.has(a)),
  )
  .map((procedure) => ({
    path: `/api/trpc/*${procedure}*`,
    method: "POST",
    advancedOptions: { checkLevel: botIdCheckLevelForPaths([procedure]) },
  }));

/**
 * Shown when a protected mutation arrives without a BotID challenge. Either the page is
 * out of date, or the BotID client script or its headers were blocked (ad or privacy
 * blockers, script blocking, some VPNs), so the copy points at both fixes.
 */
export const BOTID_RELOAD_REQUIRED_MESSAGE =
  "Our security check didn't load. Please reload the page. If this keeps happening, allow this site in your ad or privacy blocker and turn off any VPN.";

/** Shown to a player whose mutation BotID classified as automated. */
export const BOTID_BLOCKED_MESSAGE =
  "Your browser was flagged as automated. Turn off VPNs, privacy or ad-blocking extensions and auto-clickers for this site, or try a private window or another browser, then reload. Contact support if this keeps happening.";
