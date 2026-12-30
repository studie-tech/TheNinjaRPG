CREATE TABLE `MetaDeletion` (
	`code` varchar(64) NOT NULL,
	`encryptedId` varchar(191),
	`issuedAt` datetime(3) NOT NULL,
	`nextAttemptAt` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	`leaseId` varchar(32),
	`attempts` int NOT NULL DEFAULT 0,
	`completedAt` datetime(3),
	CONSTRAINT `MetaDeletion_code` PRIMARY KEY(`code`)
);

CREATE INDEX `MetaDeletion_pending_idx` ON `MetaDeletion` (`completedAt`,`nextAttemptAt`);
CREATE INDEX `EmailReminder_secret_idx` ON `EmailReminder` (`secret`);