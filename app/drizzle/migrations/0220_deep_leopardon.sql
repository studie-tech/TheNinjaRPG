CREATE TABLE `ModerationReview` (
	`id` varchar(191) NOT NULL,
	`reportId` varchar(191) NOT NULL,
	`reviewerId` varchar(191) NOT NULL,
	`evidenceHash` varchar(64) NOT NULL,
	`policyVersion` varchar(64) NOT NULL,
	`outcome` enum('VIOLATION','NO_VIOLATION','HANDLED_ELSEWHERE','INSUFFICIENT_EVIDENCE') NOT NULL,
	`rule` enum('HARASSMENT','THREATS','HATE','SEXUAL','DOXXING','MALICIOUS_LINKS','PUBLIC_TOPICS','IMPERSONATION','LANGUAGE','TROLLING','ACCOUNT_ABUSE','EXPLOIT','OTHER','NONE') NOT NULL,
	`rationale` text NOT NULL,
	`createdAt` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `ModerationReview_id` PRIMARY KEY(`id`),
	CONSTRAINT `ModerationReview_report_hash_reviewer_key` UNIQUE(`reportId`,`evidenceHash`,`policyVersion`,`reviewerId`)
);

CREATE TABLE `ModerationShadow` (
	`id` varchar(191) NOT NULL,
	`reportId` varchar(191) NOT NULL,
	`requestedById` varchar(191) NOT NULL,
	`evidenceHash` varchar(64) NOT NULL,
	`policyVersion` varchar(64) NOT NULL,
	`model` varchar(191) NOT NULL,
	`state` enum('PENDING','COMPLETE','ERROR') NOT NULL DEFAULT 'PENDING',
	`disposition` enum('REVIEW','CLEAR','ABSTAIN'),
	`rule` varchar(64),
	`reasoning` text,
	`createdAt` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	`completedAt` datetime(3),
	CONSTRAINT `ModerationShadow_id` PRIMARY KEY(`id`),
	CONSTRAINT `ModerationShadow_report_hash_policy_key` UNIQUE(`reportId`,`evidenceHash`,`policyVersion`,`model`)
);

CREATE INDEX `ModerationReview_reviewer_idx` ON `ModerationReview` (`reviewerId`);
CREATE INDEX `ModerationReview_created_idx` ON `ModerationReview` (`createdAt`);
CREATE INDEX `ModerationShadow_requester_created_idx` ON `ModerationShadow` (`requestedById`,`createdAt`);