DROP INDEX `UserReview_authorUserId_idx` ON `UserReview`;
CREATE INDEX `UserReview_authorTargetCreatedAt_idx` ON `UserReview` (`authorUserId`,`targetUserId`,`createdAt`);