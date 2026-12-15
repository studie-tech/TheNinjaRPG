INSERT INTO Badge (id, name, image, description) VALUES
  ('academy-combat-foundations', 'Combat Academy Apprentice', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJH4IP96cQvYURJhgs76VZtf9wxpMa13Cq0iOn', 'Completed all 19 Genin lessons at the Combat Academy.'),
  ('academy-combat-tactics', 'Combat Academy Tactician', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJxEJ4RjkWZsq9k0Von5rUfP6OgQ2TyptCKHS4', 'Completed the Genin lessons and all six Chunin puzzles at the Combat Academy.'),
  ('academy-combat-graduate', 'Combat Academy Graduate', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJCoCBcK26OYrIJuNP1pvSyz29edFtKbngjRcA', 'Completed all 27 Combat Academy lessons, including both Jonin challenges.')
ON DUPLICATE KEY UPDATE id = Badge.id;

-- Append to the completion reward so existing rewards survive and practice cannot pay.
UPDATE Quest q
JOIN (
  SELECT 'academy-combat-19' AS questId, 'academy-combat-foundations' AS badgeId
  UNION ALL SELECT 'academy-combat-25', 'academy-combat-tactics'
  UNION ALL SELECT 'academy-combat-27', 'academy-combat-graduate'
) AS milestone ON milestone.questId = q.id
SET q.content = JSON_SET(q.content, '$.reward.reward_badges',
  JSON_ARRAY_APPEND(COALESCE(JSON_EXTRACT(q.content, '$.reward.reward_badges'), JSON_ARRAY()), '$', milestone.badgeId)),
  q.updatedAt = CURRENT_TIMESTAMP(3)
WHERE q.questType = 'starter'
  AND NOT JSON_CONTAINS(COALESCE(JSON_EXTRACT(q.content, '$.reward.reward_badges'), JSON_ARRAY()), JSON_QUOTE(milestone.badgeId));

-- Credit completed chapters without running quest rewards or restoring Energy again.
INSERT INTO UserBadge (userId, badgeId)
SELECT history.userId, milestone.badgeId
FROM (
  SELECT 'academy-combat-19' AS lastQuest, 19 AS requiredCount, 'academy-combat-foundations' AS badgeId
  UNION ALL SELECT 'academy-combat-25', 25, 'academy-combat-tactics'
  UNION ALL SELECT 'academy-combat-27', 27, 'academy-combat-graduate'
) AS milestone
JOIN QuestHistory history ON history.questId <= milestone.lastQuest
JOIN UserData player ON player.userId = history.userId
LEFT JOIN UserBadge owned ON owned.userId = history.userId AND owned.badgeId = milestone.badgeId
WHERE history.questId BETWEEN 'academy-combat-01' AND 'academy-combat-27'
  AND history.questId REGEXP '^academy-combat-[0-9]{2}$'
  AND history.completed = 1 AND owned.userId IS NULL
GROUP BY history.userId, milestone.badgeId, milestone.requiredCount
HAVING COUNT(DISTINCT history.questId) = milestone.requiredCount;
