-- The battle pouch holds five items besides the accessory. Players wearing six get the one
-- in their last slot back in the backpack; accessories and AI gear stay as they are.

-- Auto equip never saved the active loadout. Save what these players wear, as their next
-- equip would, so the Items page can tell which item was taken off.
UPDATE `ItemLoadout` AS loadout
JOIN `UserData` AS u ON u.`itemLoadout` = loadout.`id` AND u.`userId` = loadout.`userId`
JOIN (
  SELECT
    ui.`userId`,
    JSON_ARRAYAGG(
      JSON_OBJECT('userItemId', ui.`id`, 'itemId', ui.`itemId`, 'slot', ui.`equipped`)
    ) AS itemData
  FROM `UserItem` AS ui
  JOIN `Item` AS i ON i.`id` = ui.`itemId`
  WHERE ui.`equipped` <> 'NONE' AND ui.`quantity` > 0 AND i.`hidden` = 0
  GROUP BY ui.`userId`
  HAVING SUM(
    ui.`equipped` IN ('ITEM_1', 'ITEM_2', 'ITEM_3', 'ITEM_4', 'ITEM_5', 'ITEM_6')
    AND i.`itemType` <> 'ACCESSORY'
  ) > 5
) AS worn ON worn.`userId` = u.`userId`
SET loadout.`itemData` = worn.itemData
WHERE u.`isAi` = 0;

UPDATE `UserItem` AS worn
JOIN (
  SELECT
    ui.`id`,
    ROW_NUMBER() OVER (PARTITION BY ui.`userId` ORDER BY ui.`equipped`, ui.`id`) AS place
  FROM `UserItem` AS ui
  JOIN `Item` AS i ON i.`id` = ui.`itemId`
  JOIN `UserData` AS u ON u.`userId` = ui.`userId`
  WHERE ui.`equipped` IN ('ITEM_1', 'ITEM_2', 'ITEM_3', 'ITEM_4', 'ITEM_5', 'ITEM_6')
    AND ui.`quantity` > 0
    AND i.`itemType` <> 'ACCESSORY'
    AND i.`hidden` = 0
    AND u.`isAi` = 0
) AS pouch ON pouch.`id` = worn.`id`
SET worn.`equipped` = 'NONE',
  worn.`updatedAt` = GREATEST(NOW(3), TIMESTAMPADD(MICROSECOND, 1000, worn.`updatedAt`))
WHERE pouch.place > 5;
