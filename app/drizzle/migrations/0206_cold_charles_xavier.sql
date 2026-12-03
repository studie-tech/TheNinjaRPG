ALTER TABLE `UserVote` ADD `shinobiRank` boolean DEFAULT false NOT NULL;
ALTER TABLE `UserVote` ADD `shinobiRankVoteId` varchar(128);
ALTER TABLE `UserVote` ADD `shinobiRankVotedAt` datetime(3);