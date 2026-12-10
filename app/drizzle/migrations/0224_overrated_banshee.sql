-- Preserve committed audit facts in the existing action log before retiring the separate ledger.
INSERT INTO `ActionLog` (`id`, `userId`, `createdAt`, `tableName`, `relatedId`, `relatedText`, `changes`)
SELECT CONCAT('staff-audit:', SHA2(s.id, 256)), s.actorId, s.appliedAt, 'staffAudit', s.targetId, 'Recorded staff activity',
  JSON_OBJECT('staffAudit', JSON_OBJECT(
    'id', s.id, 'correlationId', s.correlationId, 'kind', s.kind, 'sourceId', s.sourceId,
    'actorId', s.actorId, 'targetId', s.targetId, 'actorName', s.actorName, 'targetName', s.targetName,
    'actorRole', s.actorRole, 'targetRole', s.targetRole,
    'actorStaffAccount', s.actorStaffAccount, 'targetStaffAccount', s.targetStaffAccount,
    'isPublic', s.isPublic, 'policyVersion', s.policyVersion, 'changes', s.changes, 'assets', s.assets,
    'privateReason', s.privateReason, 'createdAt', s.createdAt, 'appliedAt', s.appliedAt))
FROM `StaffAudit` s WHERE s.appliedAt IS NOT NULL
ON DUPLICATE KEY UPDATE id = `ActionLog`.id;

-- Pending transfer rows were intents; only completed transfers belong in the retained history.
DELETE FROM `BankTransfers` WHERE `receiptId` IS NOT NULL AND `completedAt` IS NULL;

DROP TABLE `StaffAudit`;
ALTER TABLE `BankTransfers` DROP INDEX `BankTransfers_receiptId_key`;
DROP INDEX `UserData_staffAuditTracked_idx` ON `UserData`;
ALTER TABLE `BankTransfers` DROP COLUMN `receiptId`;
ALTER TABLE `BankTransfers` DROP COLUMN `completedAt`;
ALTER TABLE `UserData` DROP COLUMN `staffAuditTracked`;
