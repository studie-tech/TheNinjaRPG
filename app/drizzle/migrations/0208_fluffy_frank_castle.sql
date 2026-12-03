ALTER TABLE `UserVote` ADD `webGameCharts` boolean DEFAULT false NOT NULL;
ALTER TABLE `UserVote` ADD `webGameChartsVoteId` varchar(128);
ALTER TABLE `UserVote` ADD `webGameChartsVotedAt` datetime(3);