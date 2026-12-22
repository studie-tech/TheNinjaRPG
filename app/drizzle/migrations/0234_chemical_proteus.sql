CREATE TABLE `UserCraftingRecipe` (
	`userId` varchar(191) NOT NULL,
	`itemId` varchar(191) NOT NULL,
	`createdAt` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `UserCraftingRecipe_userId_itemId_pk` PRIMARY KEY(`userId`,`itemId`)
);

ALTER TABLE `Item` ADD `requiresRecipe` boolean DEFAULT false NOT NULL;
CREATE INDEX `UserCraftingRecipe_itemId_idx` ON `UserCraftingRecipe` (`itemId`);