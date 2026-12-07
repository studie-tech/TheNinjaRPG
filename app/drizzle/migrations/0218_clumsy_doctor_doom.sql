ALTER TABLE `Quest` ADD `revision` varchar(64) GENERATED ALWAYS AS (SHA2(JSON_ARRAY(
        `name`, `image`, `description`, `successDescription`, `questRank`,
        `medicalRank`, `huntingRank`, `gatheringRank`, `petTaskMinutes`,
        `requiredLevel`, `requiredFarmingLevel`, `prerequisiteQuestId`,
        `tierLevel`, `questType`, `content`, `hidden`,
        `consecutiveObjectives`, `teamEnabled`, `teamMaxPlayers`,
        `publicLocations`, `requiredVillage`, `requiredBloodlineId`,
        `requiredSageModeId`, `requiredSageRank`, `requiredNinjutsuMastery`,
        `requiredGenjutsuMastery`, `requiredTaijutsuMastery`,
        `requiredBukijutsuMastery`, `requiredBloodlineMastery`,
        `requiredSageMastery`, `maxLevel`, `maxAttempts`, `maxCompletes`,
        `retryDelay`, `attemptDelay`, `createdAt`, `updatedAt`, `endsAt`,
        `startsAt`, `raidMaxPlayers`, `raidBossMaxHealth`
      ), 256)) STORED NOT NULL;