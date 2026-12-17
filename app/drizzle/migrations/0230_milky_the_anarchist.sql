CREATE TABLE `WarCampScore` (
	`campId` varchar(191) NOT NULL,
	`villageId` varchar(191) NOT NULL,
	`score` int NOT NULL DEFAULT 0,
	CONSTRAINT `WarCampScore_campId_villageId_pk` PRIMARY KEY(`campId`,`villageId`)
);

CREATE TABLE `WarCypherHunt` (
	`id` varchar(191) NOT NULL,
	`warId` varchar(191) NOT NULL,
	`startsAt` datetime(3) NOT NULL,
	`endsAt` datetime(3) NOT NULL,
	`attackerSector` smallint NOT NULL DEFAULT 0,
	`defenderSector` smallint NOT NULL DEFAULT 0,
	`attackerBossId` varchar(191) NOT NULL DEFAULT '',
	`defenderBossId` varchar(191) NOT NULL DEFAULT '',
	`attackerBossMaxHealth` int NOT NULL DEFAULT 0,
	`attackerBossCurrentHealth` int NOT NULL DEFAULT 0,
	`defenderBossMaxHealth` int NOT NULL DEFAULT 0,
	`defenderBossCurrentHealth` int NOT NULL DEFAULT 0,
	`attackerProgress` int NOT NULL DEFAULT 0,
	`defenderProgress` int NOT NULL DEFAULT 0,
	`attackerDecryptedAt` datetime(3),
	`defenderDecryptedAt` datetime(3),
	`winnerVillageId` varchar(191),
	`resolvedAt` datetime(3),
	CONSTRAINT `WarCypherHunt_id` PRIMARY KEY(`id`)
);

CREATE TABLE `WarCypherHuntParticipant` (
	`huntId` varchar(191) NOT NULL,
	`villageId` varchar(191) NOT NULL,
	`sector` smallint NOT NULL,
	`bossId` varchar(191) NOT NULL,
	`bossMaxHealth` int NOT NULL,
	`bossCurrentHealth` int NOT NULL,
	`progress` int NOT NULL DEFAULT 0,
	`decryptedAt` datetime(3),
	CONSTRAINT `WarCypherHuntParticipant_huntId_villageId_pk` PRIMARY KEY(`huntId`,`villageId`)
);

CREATE TABLE `WarObjective` (
	`warId` varchar(191) NOT NULL,
	`sector` smallint NOT NULL,
	`villageId` varchar(191) NOT NULL,
	`hp` int NOT NULL,
	`maxHp` int NOT NULL,
	`isReserve` boolean NOT NULL DEFAULT false,
	`isTemporary` boolean NOT NULL DEFAULT false,
	`destroyed` boolean NOT NULL DEFAULT false,
	CONSTRAINT `WarObjective_warId_sector_pk` PRIMARY KEY(`warId`,`sector`)
);

CREATE TABLE `WarParticipant` (
	`id` varchar(191) NOT NULL,
	`warId` varchar(191) NOT NULL,
	`villageId` varchar(191) NOT NULL,
	`warHealth` int NOT NULL,
	`warHealthMax` int NOT NULL,
	`espionage` int NOT NULL DEFAULT 0,
	`eliminatedAt` datetime(3),
	`penaltyAppliedAt` datetime(3),
	`placement` smallint,
	CONSTRAINT `WarParticipant_id` PRIMARY KEY(`id`),
	CONSTRAINT `WarParticipant_warId_villageId_key` UNIQUE(`warId`,`villageId`)
);

ALTER TABLE `MpvpBattleQueue` MODIFY COLUMN `battleType` enum('TERRITORY_WAR','CLAN_BATTLE','SHRINE_BATTLE','RAID_BATTLE','CYPHER_HUNT') NOT NULL DEFAULT 'CLAN_BATTLE';
ALTER TABLE `VillageElderVote` MODIFY COLUMN `warType` enum('VILLAGE_WAR','SECTOR_WAR','WAR_RAID','WORLD_WAR');
ALTER TABLE `War` MODIFY COLUMN `attackerVillageId` varchar(191) NOT NULL DEFAULT '';
ALTER TABLE `War` MODIFY COLUMN `defenderVillageId` varchar(191) NOT NULL DEFAULT '';
ALTER TABLE `War` MODIFY COLUMN `status` enum('ACTIVE','ATTACKER_VICTORY','DEFENDER_VICTORY','DRAW','COMPLETED','CANCELLED') NOT NULL;
ALTER TABLE `War` MODIFY COLUMN `type` enum('VILLAGE_WAR','SECTOR_WAR','WAR_RAID','WORLD_WAR') NOT NULL;
ALTER TABLE `UserData` ADD `isCypherBoss` boolean DEFAULT false NOT NULL;
ALTER TABLE `VillageStructure` ADD `temporaryLevelCap` tinyint;
ALTER TABLE `War` ADD `winnerVillageId` varchar(191);
ALTER TABLE `WarActionReceipt` ADD `actingVillageId` varchar(191);
ALTER TABLE `WarActionReceipt` ADD `targetVillageId` varchar(191);
CREATE INDEX `WarCampScore_campId_score_idx` ON `WarCampScore` (`campId`,`score`);
CREATE INDEX `WarCypherHunt_warId_idx` ON `WarCypherHunt` (`warId`);
CREATE INDEX `WarCypherHunt_unresolved_idx` ON `WarCypherHunt` (`resolvedAt`,`endsAt`);
CREATE INDEX `WarCypherHuntParticipant_huntId_idx` ON `WarCypherHuntParticipant` (`huntId`);
CREATE INDEX `WarObjective_sector_destroyed_idx` ON `WarObjective` (`sector`,`destroyed`);
CREATE INDEX `WarObjective_warId_villageId_idx` ON `WarObjective` (`warId`,`villageId`);
CREATE INDEX `WarParticipant_villageId_idx` ON `WarParticipant` (`villageId`);
CREATE INDEX `WarParticipant_warId_eliminatedAt_idx` ON `WarParticipant` (`warId`,`eliminatedAt`);
CREATE INDEX `WarKill_warId_killedAt_killerVillageId_idx` ON `WarKill` (`warId`,`killedAt`,`killerVillageId`);