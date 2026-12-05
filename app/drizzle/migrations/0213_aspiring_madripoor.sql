ALTER TABLE `Notification` ADD `invitationWarId` varchar(191);
ALTER TABLE `Notification` ADD `territoryWarId` varchar(191);
ALTER TABLE `Notification` ADD `expiresAt` datetime(3);
ALTER TABLE `UserData` ADD `unreadNotificationIds` json DEFAULT (JSON_ARRAY()) NOT NULL;