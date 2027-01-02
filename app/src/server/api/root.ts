import { bloodrightRouter } from "@/server/api/routers/bloodright";
import { rewardPackagesRouter } from "@/server/api/routers/rewardPackages";
import { accountDeletionRouter } from "./routers/accountDeletion";
import { activityStreakRouter } from "./routers/activityStreak";
import { aiRouter } from "./routers/ai";
import { anbuRouter } from "./routers/anbu";
import { applicationsRouter } from "./routers/applications";
import { gameAssetRouter } from "./routers/asset";
import { auctionRouter } from "./routers/auction";
import { audioRouter } from "./routers/audio";
import { avatarRouter } from "./routers/avatar";
import { badgeRouter } from "./routers/badge";
import { bankRouter } from "./routers/bank";
import { blackMarketRouter } from "./routers/blackmarket";
import { bloodlineRouter } from "./routers/bloodline";
import { bountyRouter } from "./routers/bounty";
import { caravanRouter } from "./routers/caravan";
import { caravanOpsRouter } from "./routers/caravanOps";
import { chakraStormRouter } from "./routers/chakraStorm";
import { clanRouter } from "./routers/clan";
import { combatRouter } from "./routers/combat";
import { commentsRouter } from "./routers/comments";
import { conceptartRouter } from "./routers/conceptart";
import { contentReviewRouter } from "./routers/contentReview";
import { coopRouter } from "./routers/coop";
import { cosmeticRouter } from "./routers/cosmetic";
import { dataRouter } from "./routers/data";
import { discordRouter } from "./routers/discord";
import { farmingRouter } from "./routers/farming";
import { forumRouter } from "./routers/forum";
import { gatheringRouter } from "./routers/gathering";
import { guideRouter } from "./routers/guide";
import { homeRouter } from "./routers/home";
import { hospitalRouter } from "./routers/hospital";
import { huntingRouter } from "./routers/hunting";
import { itemRouter } from "./routers/item";
import { jutsuRouter } from "./routers/jutsu";
import { kageRouter } from "./routers/kage";
import { kessenRouter } from "./routers/kessen";
import { kessenCollectionRouter } from "./routers/kessenCollection";
import { kessenGauntletRouter } from "./routers/kessenGauntlet";
import { kessenPvpRouter } from "./routers/kessenPvp";
import { linkPromotionRouter } from "./routers/linkpromotion";
import { logsRouter } from "./routers/logs";
import { mapAssetRouter } from "./routers/mapAsset";
import { mapTerrainRouter } from "./routers/mapTerrain";
import { marriageRouter } from "./routers/marriage";
import { merchRouter } from "./routers/merch";
import { metaRouter } from "./routers/meta";
import { minigameRouter } from "./routers/minigame";
import { miscRouter } from "./routers/misc";
import { nativeAuthRouter } from "./routers/nativeAuth";
import { occupationRouter } from "./routers/occupation";
import { generativeAiRouter } from "./routers/openai";
import { overworldAiRouter } from "./routers/overworldAi";
import { parentalControlsRouter } from "./routers/parentalControls";
import { paypalRouter } from "./routers/paypal";
import { petSpeciesRouter } from "./routers/petSpecies";
import { petsRouter } from "./routers/pets";
import { pollRouter } from "./routers/poll";
import { profileRouter } from "./routers/profile";
import { purchasesRouter } from "./routers/purchases";
import { pushRouter } from "./routers/push";
import { pvpRankRouter } from "./routers/pvprank";
import { questsRouter } from "./routers/quests";
import { quickPvpRouter } from "./routers/quickPvp";
import { raidsRouter } from "./routers/raids";
import { registerRouter } from "./routers/register";
import { reportsRouter } from "./routers/reports";
import { resourceSilosRouter } from "./routers/resourceSilos";
import { sageModeRouter } from "./routers/sageMode";
import { senseiRouter } from "./routers/sensei";
import { shrineRouter } from "./routers/shrine";
import { silentBladeRouter } from "./routers/silentBlade";
import { simulatorRouter } from "./routers/simulator";
import { skillTreeRouter } from "./routers/skillTree";
import { sparringRouter } from "./routers/sparring";
import { splashRouter } from "./routers/splash";
import { spriteAnimationRouter } from "./routers/spriteAnimation";
import { spriteStudioRouter } from "./routers/spriteStudio";
import { staffRouter } from "./routers/staff";
import { staffAuditRouter } from "./routers/staffAudit";
import { stealthRouter } from "./routers/stealth";
import { stripeRouter } from "./routers/stripe";
import { supportRouter } from "./routers/support";
import { surveyRouter } from "./routers/survey";
import { territoryWarRouter } from "./routers/territoryWar";
import { titleRouter } from "./routers/title";
import { tournamentRouter } from "./routers/tournament";
import { towerDefenseRouter } from "./routers/towerDefense";
import { tradeRouteRouter } from "./routers/tradeRoute";
import { trainRouter } from "./routers/train";
import { travelRouter } from "./routers/travel";
import { uploadRouter } from "./routers/upload";
import { villageRouter } from "./routers/village";
import { villageDutyRouter } from "./routers/villageDuty";
import { villageMissionRouter } from "./routers/villageMission";
import { warRouter } from "./routers/war";
import { warehouseRouter } from "./routers/warehouse";
import { worldMapRouter } from "./routers/worldMap";
import { createTRPCRouter } from "./trpc";

/**
 * This is the primary router for your server.
 *
 * All routers added in /api/routers should be manually added here
 */
export const appRouter = createTRPCRouter({
  staffAudit: staffAuditRouter,
  meta: metaRouter,
  cosmetic: cosmeticRouter,
  splash: splashRouter,
  accountDeletion: accountDeletionRouter,
  upload: uploadRouter,
  activityStreak: activityStreakRouter,
  ai: aiRouter,
  spriteAnimation: spriteAnimationRouter,
  spriteStudio: spriteStudioRouter,
  anbu: anbuRouter,
  avatar: avatarRouter,
  audio: audioRouter,
  badge: badgeRouter,
  title: titleRouter,
  bank: bankRouter,
  blackmarket: blackMarketRouter,
  bloodline: bloodlineRouter,
  combat: combatRouter,
  territoryWar: territoryWarRouter,
  comments: commentsRouter,
  conceptart: conceptartRouter,
  contentReview: contentReviewRouter,
  clan: clanRouter,
  data: dataRouter,
  discord: discordRouter,
  coop: coopRouter,
  forum: forumRouter,
  gameAsset: gameAssetRouter,
  guide: guideRouter,
  home: homeRouter,
  gathering: gatheringRouter,
  hunting: huntingRouter,
  hospital: hospitalRouter,
  item: itemRouter,
  jutsu: jutsuRouter,
  kage: kageRouter,
  kessenCollection: kessenCollectionRouter,
  kessenPvp: kessenPvpRouter,
  logs: logsRouter,
  mapAsset: mapAssetRouter,
  mapTerrain: mapTerrainRouter,
  misc: miscRouter,
  minigame: minigameRouter,
  merch: merchRouter,
  generativeAi: generativeAiRouter,
  paypal: paypalRouter,
  stripe: stripeRouter,
  parentalControls: parentalControlsRouter,

  poll: pollRouter,
  survey: surveyRouter,
  profile: profileRouter,
  pets: petsRouter,
  petSpecies: petSpeciesRouter,
  push: pushRouter,
  nativeAuth: nativeAuthRouter,
  purchases: purchasesRouter,
  quests: questsRouter,
  rewardPackages: rewardPackagesRouter,
  register: registerRouter,
  reports: reportsRouter,
  sensei: senseiRouter,
  simulator: simulatorRouter,
  sparring: sparringRouter,
  travel: travelRouter,
  train: trainRouter,
  tournament: tournamentRouter,
  village: villageRouter,
  villageMission: villageMissionRouter,
  villageDuty: villageDutyRouter,
  marriage: marriageRouter,
  staff: staffRouter,
  linkPromotion: linkPromotionRouter,
  war: warRouter,
  shrine: shrineRouter,
  resourceSilos: resourceSilosRouter,
  caravan: caravanRouter,
  caravanOps: caravanOpsRouter,
  tradeRoute: tradeRouteRouter,
  warehouse: warehouseRouter,
  quickPvp: quickPvpRouter,
  pvpRank: pvpRankRouter,
  bounty: bountyRouter,
  skillTree: skillTreeRouter,
  bloodright: bloodrightRouter,
  occupation: occupationRouter,
  farming: farmingRouter,
  auction: auctionRouter,
  support: supportRouter,
  applications: applicationsRouter,
  towerDefense: towerDefenseRouter,
  chakraStorm: chakraStormRouter,
  silentBlade: silentBladeRouter,
  kessen: kessenRouter,
  kessenGauntlet: kessenGauntletRouter,
  stealth: stealthRouter,
  overworldAi: overworldAiRouter,
  raids: raidsRouter,
  worldMap: worldMapRouter,
  sageMode: sageModeRouter,
});

// export type definition of API
export type AppRouter = typeof appRouter;
