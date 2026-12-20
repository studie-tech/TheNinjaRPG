ALTER TABLE `UserData` ADD `supplyRequestCount` tinyint unsigned DEFAULT 1 NOT NULL;
ALTER TABLE `UserData` ADD `professionTaskTargets` json;
ALTER TABLE `UserData` ADD `professionTaskAt` datetime(3);