CREATE TABLE `StaffAudit` (
	`id` varchar(191) NOT NULL,
	`correlationId` varchar(191) NOT NULL,
	`kind` varchar(64) NOT NULL,
	`sourceId` varchar(191),
	`actorId` varchar(191),
	`targetId` varchar(191),
	`actorName` varchar(191) NOT NULL,
	`targetName` varchar(191) NOT NULL,
	`actorRole` enum('USER','OWNER','CODING-ADMIN','CONTENT-ADMIN','EVENT-ADMIN','MODERATOR-ADMIN','HEAD_MODERATOR','MODERATOR','JR_MODERATOR','HEAD_CONTENT','HEAD_BALANCE','CONTENT','BALANCE','HEAD_EVENT','EVENT','CODER') NOT NULL,
	`targetRole` enum('USER','OWNER','CODING-ADMIN','CONTENT-ADMIN','EVENT-ADMIN','MODERATOR-ADMIN','HEAD_MODERATOR','MODERATOR','JR_MODERATOR','HEAD_CONTENT','HEAD_BALANCE','CONTENT','BALANCE','HEAD_EVENT','EVENT','CODER'),
	`actorStaffAccount` boolean NOT NULL,
	`targetStaffAccount` boolean NOT NULL,
	`isPublic` boolean NOT NULL,
	`policyVersion` varchar(32) NOT NULL DEFAULT 'staff-audit-v1',
	`changes` json NOT NULL,
	`assets` json NOT NULL,
	`privateReason` text NOT NULL,
	`createdAt` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	`appliedAt` datetime(3),
	CONSTRAINT `StaffAudit_id` PRIMARY KEY(`id`)
);

ALTER TABLE `BankTransfers` ADD `receiptId` varchar(191);
ALTER TABLE `BankTransfers` ADD `completedAt` datetime(3);
ALTER TABLE `BankTransfers` ADD CONSTRAINT `BankTransfers_receiptId_key` UNIQUE(`receiptId`);
CREATE INDEX `StaffAudit_public_applied_id_idx` ON `StaffAudit` (`isPublic`,`appliedAt`,`id`);
CREATE INDEX `StaffAudit_actor_applied_idx` ON `StaffAudit` (`actorId`,`appliedAt`);
CREATE INDEX `StaffAudit_target_applied_idx` ON `StaffAudit` (`targetId`,`appliedAt`);
CREATE INDEX `StaffAudit_correlation_idx` ON `StaffAudit` (`correlationId`);
CREATE INDEX `StaffAudit_source_idx` ON `StaffAudit` (`sourceId`);