ALTER TABLE `UserItem` ADD `receivedAt` datetime(3) DEFAULT (CURRENT_TIMESTAMP(3)) NOT NULL;

-- Pending crafts are received when they finish.
UPDATE `UserItem` SET `receivedAt` = `craftingFinishedAt` WHERE `craftingFinishedAt` > CURRENT_TIMESTAMP(3);
