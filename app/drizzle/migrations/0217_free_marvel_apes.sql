-- Element discovery follows automatic Genin awakening, without changing quest progress.
UPDATE `Quest` AS q
JOIN JSON_TABLE(q.`content`, '$.objectives[*]' COLUMNS (
  position FOR ORDINALITY,
  objectiveId VARCHAR(191) PATH '$.id',
  task VARCHAR(191) PATH '$.task',
  description TEXT PATH '$.description'
)) AS objective
  ON objective.objectiveId = 'c2' AND objective.task = 'roll_element'
SET q.`content` = JSON_SET(
  q.`content`,
  CONCAT('$.objectives[', objective.position - 1, '].description'),
  'Your primary element awakens automatically when you become a Genin. If you are still a Student, finish your Genin exam first, then check your profile. No paid re-roll is needed.'
)
WHERE q.`id` = 'khBAD-GDRwvU2q9_UjQ4H'
  AND objective.description = 'Reveal your primary element at your village''s Black Market; it shows on your profile.';
