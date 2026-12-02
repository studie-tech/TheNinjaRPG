CREATE TABLE `KessenGauntlet` (
	`id` varchar(191) NOT NULL,
	`revision` int unsigned NOT NULL DEFAULT 1,
	`configuration` json NOT NULL,
	CONSTRAINT `KessenGauntlet_id` PRIMARY KEY(`id`)
);

ALTER TABLE `UserData` ADD `isGauntlet` boolean DEFAULT false NOT NULL;