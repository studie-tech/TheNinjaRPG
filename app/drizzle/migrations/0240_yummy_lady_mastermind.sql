CREATE TABLE `Trial` (
	`id` varchar(191) NOT NULL,
	`name` varchar(191) NOT NULL,
	`description` text NOT NULL,
	`image` varchar(191) NOT NULL DEFAULT 'https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp',
	`status` enum('ACTIVE','HISTORY','HIDDEN') NOT NULL DEFAULT 'HIDDEN',
	`activeSlot` tinyint,
	`startsAt` datetime(3),
	`endsAt` datetime(3),
	`statScalingPercent` double NOT NULL DEFAULT 10,
	`tagScalingPercent` double NOT NULL DEFAULT 10,
	`bosses` json NOT NULL,
	`levelReward` json NOT NULL,
	`completionReward` json NOT NULL,
	`leaderboardRewards` json NOT NULL,
	`revision` int NOT NULL DEFAULT 1,
	`createdAt` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	`updatedAt` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `Trial_id` PRIMARY KEY(`id`),
	CONSTRAINT `Trial_activeSlot_key` UNIQUE(`activeSlot`)
);

CREATE TABLE `TrialClearReceipt` (
	`battleId` varchar(191) NOT NULL,
	`trialId` varchar(191) NOT NULL,
	`userId` varchar(191) NOT NULL,
	`bossIndex` tinyint NOT NULL,
	`level` tinyint NOT NULL,
	`isFinalBoss` boolean NOT NULL DEFAULT false,
	`trialRevision` int NOT NULL,
	`startedAt` datetime(3) NOT NULL,
	`completedAt` datetime(3) NOT NULL,
	`elapsedMs` int NOT NULL,
	CONSTRAINT `TrialClearReceipt_battleId` PRIMARY KEY(`battleId`)
);

CREATE TABLE `UserTrialProgress` (
	`trialId` varchar(191) NOT NULL,
	`userId` varchar(191) NOT NULL,
	`unlockedBossIndex` tinyint NOT NULL DEFAULT 0,
	`unlockedLevel` tinyint NOT NULL DEFAULT 1,
	`clearedLevels` json NOT NULL,
	`claimedLevels` json NOT NULL,
	`completedAt` datetime(3),
	`completionRewardClaimed` boolean NOT NULL DEFAULT false,
	`bestFinalBossMs` int,
	`bestFinalBossAt` datetime(3),
	`leaderboardRewardClaimed` boolean NOT NULL DEFAULT false,
	`version` int NOT NULL DEFAULT 0,
	`updatedAt` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `UserTrialProgress_trialId_userId_pk` PRIMARY KEY(`trialId`,`userId`)
);

ALTER TABLE `Battle` MODIFY COLUMN `battleType` enum('ARENA','COMBAT','SPARRING','KAGE_AI','KAGE_PVP','CLAN_CHALLENGE','CLAN_BATTLE','SHRINE_WAR','TERRITORY_WAR','TOURNAMENT','QUEST','RANDOM_ENCOUNTER','VILLAGE_PROTECTOR','TRAINING','RANKED_PVP','RANKED_SPARRING','RAID','OVERWORLD','HUNTING','CARAVAN','QUICK_PVP','TRIAL') NOT NULL;
ALTER TABLE `BattleHistory` MODIFY COLUMN `battleType` enum('ARENA','COMBAT','SPARRING','KAGE_AI','KAGE_PVP','CLAN_CHALLENGE','CLAN_BATTLE','SHRINE_WAR','TERRITORY_WAR','TOURNAMENT','QUEST','RANDOM_ENCOUNTER','VILLAGE_PROTECTOR','TRAINING','RANKED_PVP','RANKED_SPARRING','RAID','OVERWORLD','HUNTING','CARAVAN','QUICK_PVP','TRIAL');
ALTER TABLE `ContentProposalBasis` MODIFY COLUMN `entityType` enum('JUTSU','ITEM','BLOODLINE','QUEST','BADGE','TITLE','GAME_ASSET','AI','SPLASH','TRIAL') NOT NULL;
ALTER TABLE `ContentProposalChange` MODIFY COLUMN `entityType` enum('JUTSU','ITEM','BLOODLINE','QUEST','BADGE','TITLE','GAME_ASSET','AI','SPLASH','TRIAL') NOT NULL;
ALTER TABLE `DataBattleAction` MODIFY COLUMN `battleType` enum('ARENA','COMBAT','SPARRING','KAGE_AI','KAGE_PVP','CLAN_CHALLENGE','CLAN_BATTLE','SHRINE_WAR','TERRITORY_WAR','TOURNAMENT','QUEST','RANDOM_ENCOUNTER','VILLAGE_PROTECTOR','TRAINING','RANKED_PVP','RANKED_SPARRING','RAID','OVERWORLD','HUNTING','CARAVAN','QUICK_PVP','TRIAL') NOT NULL;
ALTER TABLE `DataBattleTurnOrder` MODIFY COLUMN `battleType` enum('ARENA','COMBAT','SPARRING','KAGE_AI','KAGE_PVP','CLAN_CHALLENGE','CLAN_BATTLE','SHRINE_WAR','TERRITORY_WAR','TOURNAMENT','QUEST','RANDOM_ENCOUNTER','VILLAGE_PROTECTOR','TRAINING','RANKED_PVP','RANKED_SPARRING','RAID','OVERWORLD','HUNTING','CARAVAN','QUICK_PVP','TRIAL') NOT NULL;
ALTER TABLE `LogTimeDurations` MODIFY COLUMN `battleType` enum('ARENA','COMBAT','SPARRING','KAGE_AI','KAGE_PVP','CLAN_CHALLENGE','CLAN_BATTLE','SHRINE_WAR','TERRITORY_WAR','TOURNAMENT','QUEST','RANDOM_ENCOUNTER','VILLAGE_PROTECTOR','TRAINING','RANKED_PVP','RANKED_SPARRING','RAID','OVERWORLD','HUNTING','CARAVAN','QUICK_PVP','TRIAL') NOT NULL;
ALTER TABLE `LogRankedPicks` MODIFY COLUMN `battleType` enum('ARENA','COMBAT','SPARRING','KAGE_AI','KAGE_PVP','CLAN_CHALLENGE','CLAN_BATTLE','SHRINE_WAR','TERRITORY_WAR','TOURNAMENT','QUEST','RANDOM_ENCOUNTER','VILLAGE_PROTECTOR','TRAINING','RANKED_PVP','RANKED_SPARRING','RAID','OVERWORLD','HUNTING','CARAVAN','QUICK_PVP','TRIAL') NOT NULL;
CREATE INDEX `Trial_status_idx` ON `Trial` (`status`);
CREATE INDEX `TrialClearReceipt_trial_final_idx` ON `TrialClearReceipt` (`trialId`,`isFinalBoss`,`elapsedMs`,`completedAt`);
CREATE INDEX `TrialClearReceipt_userId_idx` ON `TrialClearReceipt` (`userId`);
CREATE INDEX `UserTrialProgress_userId_idx` ON `UserTrialProgress` (`userId`);
CREATE INDEX `UserTrialProgress_leaderboard_idx` ON `UserTrialProgress` (`trialId`,`bestFinalBossMs`,`bestFinalBossAt`,`userId`);