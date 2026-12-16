CREATE TABLE `PvpArchive` (
	`digest` varchar(64) NOT NULL,
	`firstAt` datetime(3) NOT NULL,
	`lastAt` datetime(3) NOT NULL,
	`createdAt` datetime(3) NOT NULL,
	`verifiedAt` datetime(3),
	`battles` int NOT NULL,
	`bytes` int NOT NULL,
	`fileKey` varchar(255),
	`payload` MEDIUMBLOB,
	CONSTRAINT `PvpArchive_digest` PRIMARY KEY(`digest`)
);

CREATE TABLE `PvpArchiveOpening` (
	`battleId` varchar(191) NOT NULL,
	`version` int NOT NULL,
	`snapshot` MEDIUMBLOB NOT NULL,
	`createdAt` datetime(3) NOT NULL,
	`dueAt` datetime(3) NOT NULL,
	CONSTRAINT `PvpArchiveOpening_battleId` PRIMARY KEY(`battleId`)
);

CREATE INDEX `PvpArchive_pending` ON `PvpArchive` (`verifiedAt`,`createdAt`);
CREATE INDEX `PvpArchive_dates` ON `PvpArchive` (`firstAt`);
CREATE INDEX `PvpArchiveOpening_due` ON `PvpArchiveOpening` (`dueAt`);
CREATE INDEX `PvpArchiveOpening_age` ON `PvpArchiveOpening` (`createdAt`);