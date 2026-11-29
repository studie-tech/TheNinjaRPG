CREATE TABLE `WarCypherHunt` (
	`id` varchar(191) NOT NULL,
	`warId` varchar(191) NOT NULL,
	`startsAt` datetime(3) NOT NULL,
	`endsAt` datetime(3) NOT NULL,
	`attackerSector` smallint NOT NULL,
	`defenderSector` smallint NOT NULL,
	`attackerBossId` varchar(191) NOT NULL,
	`defenderBossId` varchar(191) NOT NULL,
	`attackerBossMaxHealth` int NOT NULL,
	`attackerBossCurrentHealth` int NOT NULL,
	`defenderBossMaxHealth` int NOT NULL,
	`defenderBossCurrentHealth` int NOT NULL,
	`attackerProgress` int NOT NULL DEFAULT 0,
	`defenderProgress` int NOT NULL DEFAULT 0,
	`attackerDecryptedAt` datetime(3),
	`defenderDecryptedAt` datetime(3),
	`winnerVillageId` varchar(191),
	`resolvedAt` datetime(3),
	CONSTRAINT `WarCypherHunt_id` PRIMARY KEY(`id`)
);

ALTER TABLE `MpvpBattleQueue` MODIFY COLUMN `battleType` enum('TERRITORY_WAR','CLAN_BATTLE','SHRINE_BATTLE','RAID_BATTLE','CYPHER_HUNT') NOT NULL DEFAULT 'CLAN_BATTLE';
ALTER TABLE `UserData` ADD `isCypherBoss` boolean DEFAULT false NOT NULL;
CREATE INDEX `WarCypherHunt_warId_idx` ON `WarCypherHunt` (`warId`);
CREATE INDEX `WarCypherHunt_unresolved_idx` ON `WarCypherHunt` (`resolvedAt`,`endsAt`);