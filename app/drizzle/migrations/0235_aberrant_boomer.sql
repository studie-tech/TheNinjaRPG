CREATE TABLE `ItemHistory` (
	`id` varchar(21) NOT NULL,
	`createdAt` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	`itemId` varchar(191) NOT NULL,
	`userId` varchar(191) NOT NULL,
	`otherUserId` varchar(191),
	`questId` varchar(191),
	`referenceId` varchar(191),
	`kind` enum('ROLL_MISS','OFFER','GRANT','REWARD','CONSUME','AUCTION','TRADE','SALE','DELETE','PURCHASE','ADJUST','STAFF_GRANT') NOT NULL,
	`quantity` int NOT NULL,
	`chance` double,
	`roll` double,
	`detail` varchar(255),
	CONSTRAINT `ItemHistory_id` PRIMARY KEY(`id`)
);

ALTER TABLE `Item` ADD `trackHistory` boolean DEFAULT false NOT NULL;
CREATE INDEX `ItemHistory_item_time` ON `ItemHistory` (`itemId`,`createdAt`,`id`);
CREATE INDEX `ItemHistory_user_time` ON `ItemHistory` (`userId`,`createdAt`,`id`);
CREATE INDEX `ItemHistory_other_time` ON `ItemHistory` (`otherUserId`,`createdAt`,`id`);
CREATE INDEX `ItemHistory_quest_time` ON `ItemHistory` (`questId`,`createdAt`,`id`);
CREATE INDEX `ItemHistory_time` ON `ItemHistory` (`createdAt`);