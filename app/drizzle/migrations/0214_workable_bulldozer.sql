CREATE TABLE `Survey` (
	`id` varchar(191) NOT NULL,
	`title` varchar(255) NOT NULL,
	`description` text NOT NULL,
	`reputationReward` int unsigned NOT NULL DEFAULT 0,
	`isActive` boolean NOT NULL DEFAULT true,
	`createdAt` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `Survey_id` PRIMARY KEY(`id`)
);

CREATE TABLE `SurveyResponse` (
	`id` varchar(191) NOT NULL,
	`surveyId` varchar(191) NOT NULL,
	`score` tinyint unsigned NOT NULL,
	`description` text NOT NULL,
	CONSTRAINT `SurveyResponse_id` PRIMARY KEY(`id`)
);

CREATE TABLE `UserSurveyParticipation` (
	`userId` varchar(191) NOT NULL,
	`surveyId` varchar(191) NOT NULL,
	CONSTRAINT `UserSurveyParticipation_userId_surveyId_pk` PRIMARY KEY(`userId`,`surveyId`)
);

CREATE INDEX `Survey_isActive_idx` ON `Survey` (`isActive`);
CREATE INDEX `SurveyResponse_surveyId_idx` ON `SurveyResponse` (`surveyId`);