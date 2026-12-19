CREATE TABLE `EconomyDaily` (
	`day` varchar(10) NOT NULL,
	`source` varchar(32) NOT NULL,
	`userId` varchar(191) NOT NULL,
	`reps` double NOT NULL,
	`silver` double NOT NULL,
	`events` int NOT NULL DEFAULT 1,
	CONSTRAINT `EconomyDaily_day_source_userId_pk` PRIMARY KEY(`day`,`source`,`userId`)
);

CREATE INDEX `EconomyDaily_user_idx` ON `EconomyDaily` (`userId`);