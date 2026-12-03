-- An Elder appointment is independent of the character's shinobi progression.
ALTER TABLE `UserData` ADD `isElder` boolean DEFAULT false NOT NULL;
UPDATE `UserData` SET `isElder` = true, `rank` = 'JONIN' WHERE `rank` = 'ELDER';
UPDATE `Jutsu` SET `requiredRank` = 'JONIN', `updatedAt` = CURRENT_TIMESTAMP(3) WHERE `requiredRank` = 'ELDER';

-- Combine former Elder cohorts with Jonin without colliding with an existing analytics key.
INSERT INTO `DataBattleAction` (`type`, `periodStart`, `userLevel`, `userRank`, `turnOrder`, `contentId`, `relatedBloodlineId`, `battleType`, `createdAt`, `updatedAt`, `battleWon`, `count`)
SELECT former.`type`, former.`periodStart`, former.`userLevel`, 'JONIN', former.`turnOrder`, former.`contentId`, former.`relatedBloodlineId`, former.`battleType`, former.`createdAt`, former.`updatedAt`, former.`battleWon`, former.`count` FROM `DataBattleAction` AS former WHERE former.`userRank` = 'ELDER'
ON DUPLICATE KEY UPDATE `count` = `DataBattleAction`.`count` + VALUES(`count`);
DELETE FROM `DataBattleAction` WHERE `userRank` = 'ELDER';
UPDATE `DataBattleTurnOrder` SET `firstRank` = 'JONIN' WHERE `firstRank` = 'ELDER';
UPDATE `DataBattleTurnOrder` SET `secondRank` = 'JONIN' WHERE `secondRank` = 'ELDER';

-- MySQL serializes JSON members with canonical spacing. Match rank members only,
-- preserving prose, names and identifiers even when their entire value is ELDER.
-- Saved content and accepted reward choices retain their Jonin progression requirements.
UPDATE `ActivityStreakReward` SET `rewards` = CAST(REPLACE(REPLACE(REPLACE(CAST(`rewards` AS CHAR), '"rank": "ELDER"', '"rank": "JONIN"'), '"requiredRank": "ELDER"', '"requiredRank": "JONIN"'), '"reward_rank": "ELDER"', '"reward_rank": "JONIN"') AS JSON), `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE JSON_SEARCH(`rewards`, 'one', 'ELDER', NULL, '$**.rank', '$**.requiredRank', '$**.reward_rank') IS NOT NULL;
UPDATE `Dungeon` SET `content` = CAST(REPLACE(REPLACE(REPLACE(CAST(`content` AS CHAR), '"rank": "ELDER"', '"rank": "JONIN"'), '"requiredRank": "ELDER"', '"requiredRank": "JONIN"'), '"reward_rank": "ELDER"', '"reward_rank": "JONIN"') AS JSON), `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE JSON_SEARCH(`content`, 'one', 'ELDER', NULL, '$**.rank', '$**.requiredRank', '$**.reward_rank') IS NOT NULL;
UPDATE `DungeonRun` SET `content` = CAST(REPLACE(REPLACE(REPLACE(CAST(`content` AS CHAR), '"rank": "ELDER"', '"rank": "JONIN"'), '"requiredRank": "ELDER"', '"requiredRank": "JONIN"'), '"reward_rank": "ELDER"', '"reward_rank": "JONIN"') AS JSON)
WHERE JSON_SEARCH(`content`, 'one', 'ELDER', NULL, '$**.rank', '$**.requiredRank', '$**.reward_rank') IS NOT NULL;
UPDATE `HuntingHabitat` SET `content` = CAST(REPLACE(REPLACE(REPLACE(CAST(`content` AS CHAR), '"rank": "ELDER"', '"rank": "JONIN"'), '"requiredRank": "ELDER"', '"requiredRank": "JONIN"'), '"reward_rank": "ELDER"', '"reward_rank": "JONIN"') AS JSON), `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE JSON_SEARCH(`content`, 'one', 'ELDER', NULL, '$**.rank', '$**.requiredRank', '$**.reward_rank') IS NOT NULL;
UPDATE `HuntingSession` SET `content` = CAST(REPLACE(REPLACE(REPLACE(CAST(`content` AS CHAR), '"rank": "ELDER"', '"rank": "JONIN"'), '"requiredRank": "ELDER"', '"requiredRank": "JONIN"'), '"reward_rank": "ELDER"', '"reward_rank": "JONIN"') AS JSON)
WHERE JSON_SEARCH(`content`, 'one', 'ELDER', NULL, '$**.rank', '$**.requiredRank', '$**.reward_rank') IS NOT NULL;
UPDATE `Quest` SET `content` = CAST(REPLACE(REPLACE(REPLACE(CAST(`content` AS CHAR), '"rank": "ELDER"', '"rank": "JONIN"'), '"requiredRank": "ELDER"', '"requiredRank": "JONIN"'), '"reward_rank": "ELDER"', '"reward_rank": "JONIN"') AS JSON), `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE JSON_SEARCH(`content`, 'one', 'ELDER', NULL, '$**.rank', '$**.requiredRank', '$**.reward_rank') IS NOT NULL;
UPDATE `QuestHistory` SET `pendingRewardChoice` = CAST(REPLACE(REPLACE(REPLACE(CAST(`pendingRewardChoice` AS CHAR), '"rank": "ELDER"', '"rank": "JONIN"'), '"requiredRank": "ELDER"', '"requiredRank": "JONIN"'), '"reward_rank": "ELDER"', '"reward_rank": "JONIN"') AS JSON)
WHERE JSON_SEARCH(`pendingRewardChoice`, 'one', 'ELDER', NULL, '$**.rank', '$**.requiredRank', '$**.reward_rank') IS NOT NULL;
UPDATE `RaidDamageThreshold` SET `rewards` = CAST(REPLACE(REPLACE(REPLACE(CAST(`rewards` AS CHAR), '"rank": "ELDER"', '"rank": "JONIN"'), '"requiredRank": "ELDER"', '"requiredRank": "JONIN"'), '"reward_rank": "ELDER"', '"reward_rank": "JONIN"') AS JSON)
WHERE JSON_SEARCH(`rewards`, 'one', 'ELDER', NULL, '$**.rank', '$**.requiredRank', '$**.reward_rank') IS NOT NULL;
UPDATE `RewardPackage` SET `rewards` = CAST(REPLACE(REPLACE(REPLACE(CAST(`rewards` AS CHAR), '"rank": "ELDER"', '"rank": "JONIN"'), '"requiredRank": "ELDER"', '"requiredRank": "JONIN"'), '"reward_rank": "ELDER"', '"reward_rank": "JONIN"') AS JSON), `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE JSON_SEARCH(`rewards`, 'one', 'ELDER', NULL, '$**.rank', '$**.requiredRank', '$**.reward_rank') IS NOT NULL;
UPDATE `Tournament` SET `rewards` = CAST(REPLACE(REPLACE(REPLACE(CAST(`rewards` AS CHAR), '"rank": "ELDER"', '"rank": "JONIN"'), '"requiredRank": "ELDER"', '"requiredRank": "JONIN"'), '"reward_rank": "ELDER"', '"reward_rank": "JONIN"') AS JSON)
WHERE JSON_SEARCH(`rewards`, 'one', 'ELDER', NULL, '$**.rank', '$**.requiredRank', '$**.reward_rank') IS NOT NULL;
UPDATE `TournamentRecord` SET `rewards` = CAST(REPLACE(REPLACE(REPLACE(CAST(`rewards` AS CHAR), '"rank": "ELDER"', '"rank": "JONIN"'), '"requiredRank": "ELDER"', '"requiredRank": "JONIN"'), '"reward_rank": "ELDER"', '"reward_rank": "JONIN"') AS JSON)
WHERE JSON_SEARCH(`rewards`, 'one', 'ELDER', NULL, '$**.rank', '$**.requiredRank', '$**.reward_rank') IS NOT NULL;

-- Proposal payloads are replayed by approval and reversion through the entity validators.
UPDATE `ContentProposalChange` SET `before` = CAST(REPLACE(REPLACE(REPLACE(CAST(`before` AS CHAR), '"rank": "ELDER"', '"rank": "JONIN"'), '"requiredRank": "ELDER"', '"requiredRank": "JONIN"'), '"reward_rank": "ELDER"', '"reward_rank": "JONIN"') AS JSON)
WHERE JSON_SEARCH(`before`, 'one', 'ELDER', NULL, '$**.rank', '$**.requiredRank', '$**.reward_rank') IS NOT NULL;
UPDATE `ContentProposalChange` SET `after` = CAST(REPLACE(REPLACE(REPLACE(CAST(`after` AS CHAR), '"rank": "ELDER"', '"rank": "JONIN"'), '"requiredRank": "ELDER"', '"requiredRank": "JONIN"'), '"reward_rank": "ELDER"', '"reward_rank": "JONIN"') AS JSON)
WHERE JSON_SEARCH(`after`, 'one', 'ELDER', NULL, '$**.rank', '$**.requiredRank', '$**.reward_rank') IS NOT NULL;
UPDATE `ContentProposalChange` SET `applied` = CAST(REPLACE(REPLACE(REPLACE(CAST(`applied` AS CHAR), '"rank": "ELDER"', '"rank": "JONIN"'), '"requiredRank": "ELDER"', '"requiredRank": "JONIN"'), '"reward_rank": "ELDER"', '"reward_rank": "JONIN"') AS JSON)
WHERE JSON_SEARCH(`applied`, 'one', 'ELDER', NULL, '$**.rank', '$**.requiredRank', '$**.reward_rank') IS NOT NULL;

-- Active battles retain their captured Elder privileges without an extra combat database read.
UPDATE `Battle` SET `usersState` = CAST(REPLACE(CAST(`usersState` AS CHAR),
  '"rank": "ELDER"', '"rank": "JONIN", "isElder": true') AS JSON)
WHERE JSON_SEARCH(`usersState`, 'one', 'ELDER', NULL, '$[*].rank') IS NOT NULL;

ALTER TABLE `DataBattleAction` MODIFY COLUMN `userRank` enum('STUDENT','GENIN','CHUNIN','JONIN','ELITE JONIN','NONE') NOT NULL DEFAULT 'NONE';
ALTER TABLE `DataBattleTurnOrder` MODIFY COLUMN `firstRank` enum('STUDENT','GENIN','CHUNIN','JONIN','ELITE JONIN','NONE') NOT NULL DEFAULT 'NONE';
ALTER TABLE `DataBattleTurnOrder` MODIFY COLUMN `secondRank` enum('STUDENT','GENIN','CHUNIN','JONIN','ELITE JONIN','NONE') NOT NULL DEFAULT 'NONE';
ALTER TABLE `Jutsu` MODIFY COLUMN `requiredRank` enum('STUDENT','GENIN','CHUNIN','JONIN','ELITE JONIN','NONE') NOT NULL;
ALTER TABLE `UserData` MODIFY COLUMN `rank` enum('STUDENT','GENIN','CHUNIN','JONIN','ELITE JONIN','NONE') NOT NULL DEFAULT 'STUDENT';

-- Frozen battle catalogs and analytics participants use the same shinobi rank contract.
UPDATE `Battle` SET `extraState` = CAST(REPLACE(REPLACE(REPLACE(CAST(`extraState` AS CHAR), '"rank": "ELDER"', '"rank": "JONIN"'), '"requiredRank": "ELDER"', '"requiredRank": "JONIN"'), '"reward_rank": "ELDER"', '"reward_rank": "JONIN"') AS JSON)
WHERE JSON_SEARCH(`extraState`, 'one', 'ELDER', NULL, '$**.rank', '$**.requiredRank', '$**.reward_rank') IS NOT NULL;
UPDATE `AiProfile` SET `rules` = CAST(REPLACE(REPLACE(REPLACE(CAST(`rules` AS CHAR), '"rank": "ELDER"', '"rank": "JONIN"'), '"requiredRank": "ELDER"', '"requiredRank": "JONIN"'), '"reward_rank": "ELDER"', '"reward_rank": "JONIN"') AS JSON)
WHERE JSON_SEARCH(`rules`, 'one', 'ELDER', NULL, '$**.rank', '$**.requiredRank', '$**.reward_rank') IS NOT NULL;
UPDATE `Bloodline` SET `effects` = CAST(REPLACE(REPLACE(REPLACE(CAST(`effects` AS CHAR), '"rank": "ELDER"', '"rank": "JONIN"'), '"requiredRank": "ELDER"', '"requiredRank": "JONIN"'), '"reward_rank": "ELDER"', '"reward_rank": "JONIN"') AS JSON), `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE JSON_SEARCH(`effects`, 'one', 'ELDER', NULL, '$**.rank', '$**.requiredRank', '$**.reward_rank') IS NOT NULL;
UPDATE `Item` SET `effects` = CAST(REPLACE(REPLACE(REPLACE(CAST(`effects` AS CHAR), '"rank": "ELDER"', '"rank": "JONIN"'), '"requiredRank": "ELDER"', '"requiredRank": "JONIN"'), '"reward_rank": "ELDER"', '"reward_rank": "JONIN"') AS JSON), `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE JSON_SEARCH(`effects`, 'one', 'ELDER', NULL, '$**.rank', '$**.requiredRank', '$**.reward_rank') IS NOT NULL;
UPDATE `Jutsu` SET `effects` = CAST(REPLACE(REPLACE(REPLACE(CAST(`effects` AS CHAR), '"rank": "ELDER"', '"rank": "JONIN"'), '"requiredRank": "ELDER"', '"requiredRank": "JONIN"'), '"reward_rank": "ELDER"', '"reward_rank": "JONIN"') AS JSON), `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE JSON_SEARCH(`effects`, 'one', 'ELDER', NULL, '$**.rank', '$**.requiredRank', '$**.reward_rank') IS NOT NULL;
UPDATE `PetSpecies` SET `effects` = CAST(REPLACE(REPLACE(REPLACE(CAST(`effects` AS CHAR), '"rank": "ELDER"', '"rank": "JONIN"'), '"requiredRank": "ELDER"', '"requiredRank": "JONIN"'), '"reward_rank": "ELDER"', '"reward_rank": "JONIN"') AS JSON), `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE JSON_SEARCH(`effects`, 'one', 'ELDER', NULL, '$**.rank', '$**.requiredRank', '$**.reward_rank') IS NOT NULL;
UPDATE `RaidDamageThreshold` SET `effects` = CAST(REPLACE(REPLACE(REPLACE(CAST(`effects` AS CHAR), '"rank": "ELDER"', '"rank": "JONIN"'), '"requiredRank": "ELDER"', '"requiredRank": "JONIN"'), '"reward_rank": "ELDER"', '"reward_rank": "JONIN"') AS JSON)
WHERE JSON_SEARCH(`effects`, 'one', 'ELDER', NULL, '$**.rank', '$**.requiredRank', '$**.reward_rank') IS NOT NULL;
UPDATE `SageMode` SET `effects` = CAST(REPLACE(REPLACE(REPLACE(CAST(`effects` AS CHAR), '"rank": "ELDER"', '"rank": "JONIN"'), '"requiredRank": "ELDER"', '"requiredRank": "JONIN"'), '"reward_rank": "ELDER"', '"reward_rank": "JONIN"') AS JSON), `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE JSON_SEARCH(`effects`, 'one', 'ELDER', NULL, '$**.rank', '$**.requiredRank', '$**.reward_rank') IS NOT NULL;
UPDATE `SageMode` SET `afterEffects` = CAST(REPLACE(REPLACE(REPLACE(CAST(`afterEffects` AS CHAR), '"rank": "ELDER"', '"rank": "JONIN"'), '"requiredRank": "ELDER"', '"requiredRank": "JONIN"'), '"reward_rank": "ELDER"', '"reward_rank": "JONIN"') AS JSON), `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE JSON_SEARCH(`afterEffects`, 'one', 'ELDER', NULL, '$**.rank', '$**.requiredRank', '$**.reward_rank') IS NOT NULL;
UPDATE `SageMode` SET `level2Effects` = CAST(REPLACE(REPLACE(REPLACE(CAST(`level2Effects` AS CHAR), '"rank": "ELDER"', '"rank": "JONIN"'), '"requiredRank": "ELDER"', '"requiredRank": "JONIN"'), '"reward_rank": "ELDER"', '"reward_rank": "JONIN"') AS JSON), `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE JSON_SEARCH(`level2Effects`, 'one', 'ELDER', NULL, '$**.rank', '$**.requiredRank', '$**.reward_rank') IS NOT NULL;
UPDATE `SkillTree` SET `effects` = CAST(REPLACE(REPLACE(REPLACE(CAST(`effects` AS CHAR), '"rank": "ELDER"', '"rank": "JONIN"'), '"requiredRank": "ELDER"', '"requiredRank": "JONIN"'), '"reward_rank": "ELDER"', '"reward_rank": "JONIN"') AS JSON), `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE JSON_SEARCH(`effects`, 'one', 'ELDER', NULL, '$**.rank', '$**.requiredRank', '$**.reward_rank') IS NOT NULL;
UPDATE `Title` SET `effects` = CAST(REPLACE(REPLACE(REPLACE(CAST(`effects` AS CHAR), '"rank": "ELDER"', '"rank": "JONIN"'), '"requiredRank": "ELDER"', '"requiredRank": "JONIN"'), '"reward_rank": "ELDER"', '"reward_rank": "JONIN"') AS JSON), `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE JSON_SEARCH(`effects`, 'one', 'ELDER', NULL, '$**.rank', '$**.requiredRank', '$**.reward_rank') IS NOT NULL;
UPDATE `UserData` SET `effects` = CAST(REPLACE(REPLACE(REPLACE(CAST(`effects` AS CHAR), '"rank": "ELDER"', '"rank": "JONIN"'), '"requiredRank": "ELDER"', '"requiredRank": "JONIN"'), '"reward_rank": "ELDER"', '"reward_rank": "JONIN"') AS JSON), `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE JSON_SEARCH(`effects`, 'one', 'ELDER', NULL, '$**.rank', '$**.requiredRank', '$**.reward_rank') IS NOT NULL;
UPDATE `UserRaidBuff` SET `effects` = CAST(REPLACE(REPLACE(REPLACE(CAST(`effects` AS CHAR), '"rank": "ELDER"', '"rank": "JONIN"'), '"requiredRank": "ELDER"', '"requiredRank": "JONIN"'), '"reward_rank": "ELDER"', '"reward_rank": "JONIN"') AS JSON)
WHERE JSON_SEARCH(`effects`, 'one', 'ELDER', NULL, '$**.rank', '$**.requiredRank', '$**.reward_rank') IS NOT NULL;
UPDATE `UserTitle` SET `effects` = CAST(REPLACE(REPLACE(REPLACE(CAST(`effects` AS CHAR), '"rank": "ELDER"', '"rank": "JONIN"'), '"requiredRank": "ELDER"', '"requiredRank": "JONIN"'), '"reward_rank": "ELDER"', '"reward_rank": "JONIN"') AS JSON)
WHERE JSON_SEARCH(`effects`, 'one', 'ELDER', NULL, '$**.rank', '$**.requiredRank', '$**.reward_rank') IS NOT NULL;
UPDATE `War` SET `rules` = CAST(REPLACE(REPLACE(REPLACE(CAST(`rules` AS CHAR), '"rank": "ELDER"', '"rank": "JONIN"'), '"requiredRank": "ELDER"', '"requiredRank": "JONIN"'), '"reward_rank": "ELDER"', '"reward_rank": "JONIN"') AS JSON)
WHERE JSON_SEARCH(`rules`, 'one', 'ELDER', NULL, '$**.rank', '$**.requiredRank', '$**.reward_rank') IS NOT NULL;
CREATE INDEX `UserData_isElder_idx` ON `UserData` (`isElder`);
