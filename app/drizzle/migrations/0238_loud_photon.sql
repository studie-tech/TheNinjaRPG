-- Chapter 8's first task asks for a single errand. Attempts under way keep their tracker,
-- which counts the player's errands, and `updatedAt` stays because attempts are matched to
-- the version of the quest they started on.
UPDATE `Quest` AS q
JOIN JSON_TABLE(q.`content`, '$.objectives[*]' COLUMNS (
  position FOR ORDINALITY,
  objectiveId VARCHAR(191) PATH '$.id',
  task VARCHAR(191) PATH '$.task',
  target INT PATH '$.value'
)) AS objective
  ON objective.objectiveId = 'c1' AND objective.task = 'errands_total'
SET q.`content` = JSON_SET(
  q.`content`,
  CONCAT('$.objectives[', objective.position - 1, '].value'),
  1
)
WHERE q.`id` = 'fBl8FVD4ZRDsFiNk4kSC6'
  AND objective.target = 3;

-- Use singular wording only for a one-errand target, preserving staff edits.
UPDATE `Quest` AS q
JOIN JSON_TABLE(q.`content`, '$.objectives[*]' COLUMNS (
  position FOR ORDINALITY,
  objectiveId VARCHAR(191) PATH '$.id',
  description TEXT PATH '$.description'
)) AS objective
  ON objective.objectiveId = 'd1'
SET q.`content` = JSON_SET(
  q.`content`,
  CONCAT('$.objectives[', objective.position - 1, '].description'),
  REPLACE(
    objective.description,
    'so run <b>errands</b> at the Mission Hall',
    'so run an <b>errand</b> at the Mission Hall'
  )
)
WHERE q.`id` = 'fBl8FVD4ZRDsFiNk4kSC6'
  AND JSON_CONTAINS(q.`content`, '{"id":"c1","task":"errands_total","value":1}', '$.objectives')
  AND objective.description LIKE '%so run <b>errands</b> at the Mission Hall%';

UPDATE `Quest` AS q
JOIN JSON_TABLE(q.`content`, '$.objectives[*]' COLUMNS (
  position FOR ORDINALITY,
  objectiveId VARCHAR(191) PATH '$.id',
  description TEXT PATH '$.description'
)) AS objective
  ON objective.objectiveId = 'c1'
SET q.`content` = JSON_SET(
  q.`content`,
  CONCAT('$.objectives[', objective.position - 1, '].description'),
  REPLACE(
    REPLACE(objective.description, 'Each one marks the spots', 'It marks the spots'),
    ' Do 3.',
    ''
  )
)
WHERE q.`id` = 'fBl8FVD4ZRDsFiNk4kSC6'
  AND JSON_CONTAINS(q.`content`, '{"id":"c1","task":"errands_total","value":1}', '$.objectives')
  AND objective.description LIKE '% Do 3.';

UPDATE `Quest` AS q
JOIN JSON_TABLE(q.`content`, '$.objectives[*]' COLUMNS (
  position FOR ORDINALITY,
  objectiveId VARCHAR(191) PATH '$.id',
  description TEXT PATH '$.description'
)) AS objective
  ON objective.objectiveId = 'd2'
SET q.`content` = JSON_SET(
  q.`content`,
  CONCAT('$.objectives[', objective.position - 1, '].description'),
  REPLACE(
    objective.description,
    'Your errand slips came back countersigned, and one ledger page',
    'Your errand slip came back countersigned, and one ledger page'
  )
)
WHERE q.`id` = 'fBl8FVD4ZRDsFiNk4kSC6'
  AND JSON_CONTAINS(q.`content`, '{"id":"c1","task":"errands_total","value":1}', '$.objectives')
  AND objective.description LIKE '%Your errand slips came back countersigned, and one ledger page%';
