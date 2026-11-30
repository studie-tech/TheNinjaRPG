ALTER TABLE `GameAsset` RENAME COLUMN `lpcConfig` TO `characterConfig`;
ALTER TABLE `Item` RENAME COLUMN `lpcProfile` TO `characterProfile`;
ALTER TABLE `Item` RENAME COLUMN `lpcColor` TO `characterColor`;
ALTER TABLE `Item` RENAME COLUMN `lpcMaterialColors` TO `characterMaterialColors`;
ALTER TABLE `ItemVariant` RENAME COLUMN `lpcProfile` TO `characterProfile`;
ALTER TABLE `ItemVariant` RENAME COLUMN `lpcColor` TO `characterColor`;
ALTER TABLE `ItemVariant` RENAME COLUMN `lpcMaterialColors` TO `characterMaterialColors`;
ALTER TABLE `GameAsset` MODIFY COLUMN `type` enum('STATIC','ANIMATION','SCENE_BACKGROUND','SCENE_CHARACTER','SFX','MUSIC','LPC','CHARACTER') NOT NULL;
UPDATE `GameAsset` SET `type` = 'CHARACTER' WHERE `type` = 'LPC';
ALTER TABLE `GameAsset` MODIFY COLUMN `type` enum('STATIC','ANIMATION','SCENE_BACKGROUND','SCENE_CHARACTER','SFX','MUSIC','CHARACTER') NOT NULL;
ALTER TABLE `GameAsset` ADD `characterManifest` json;
ALTER TABLE `UserData` ADD `spriteWardrobe` json;
ALTER TABLE `UserData` DROP COLUMN `spriteBodyStyle`;
UPDATE `GameAsset` SET `characterConfig` = JSON_REMOVE(`characterConfig`, '$.attributions', '$.sourceUrl', '$.upstream'), `url` = '', `licenseDetails` = '' WHERE `type` = 'CHARACTER';

UPDATE `UserData` AS u
JOIN (
  SELECT `userId`, MAX(LOWER(`attribute`) = 'hat') AS eyeWrap,
    MAX(LOWER(`attribute`) = 'glasses') AS glasses,
    MAX(LOWER(`attribute`) = 'piercing') AS piercing
  FROM `UserAttribute`
  WHERE LOWER(`attribute`) IN ('hat', 'glasses', 'piercing')
  GROUP BY `userId`
) AS accessories ON accessories.userId = u.userId
SET u.spriteWardrobe = JSON_OBJECT(
  'clothing', JSON_OBJECT('top', 'black', 'trousers', 'black', 'footwear', 'brown'),
  'accessories', JSON_OBJECT(
    'eyeWrap', JSON_EXTRACT(IF(accessories.eyeWrap, 'true', 'false'), '$'),
    'glasses', JSON_EXTRACT(IF(accessories.glasses, 'true', 'false'), '$'),
    'piercing', JSON_EXTRACT(IF(accessories.piercing, 'true', 'false'), '$')
  )
);
DELETE FROM `UserAttribute` WHERE LOWER(`attribute`) IN ('hat', 'glasses', 'piercing');
