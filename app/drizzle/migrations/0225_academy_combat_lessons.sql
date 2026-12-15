INSERT INTO UserData (userId, username, gender, avatar, isAi, status, `rank`, level)
VALUES ('academy-instructor', 'AcademyInstructor', 'Other', 'https://uploadthing.b-cdn.net/f/content-NBVEXpYD8aRhwFof6jq45.webp', 1, 'AWAKE', 'GENIN', 10);

INSERT INTO Quest (id, name, description, successDescription, questType, image, hidden, maxAttempts, maxCompletes, prerequisiteQuestId, content)
SELECT lessons.id, lessons.title, CONCAT(lessons.goal, ' Finish in ', lessons.rounds, IF(lessons.rounds=1,' round',' rounds'), '. Practice uses borrowed stats and equipment. Your inventory and health are safe.'), lessons.tip,
 'starter', 'https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ5kYqQv797jl4ubX8xrRqTZasyMp2WA5eLGUP.webp', 0, -1, 1, lessons.prerequisite,
 JSON_SET('{"sceneBackground":"","sceneCharacters":["UxcxyMdvZoae6zaSMZklT"],"objectives":[{"structureAssetId":"","locationName":"","locationDescription":"","structureScale":1,"id":"practice","description":"Practice","successDescription":"","sceneBackground":"","sceneCharacters":[],"opponent_scaled_to_user":false,"completionOutcome":"Win","failDescription":"Try again with a fresh practice setup.","fleeDescription":"Return to the Academy to try again.","drawDescription":"The battle ended in a draw","scaleGains":0,"keepOriginalPools":true,"applyBuffs":[],"applyDebuffs":[],"task":"start_battle","allyAIs":[],"opponentAIs":[{"ids":["academy-instructor"],"number":1,"quantity":1}],"reward_hunter_items":false,"reward_hunter_items_ids":[],"reward_gathering_items":false,"reward_gathering_items_ids":[],"reward_seichi_silver":0,"reward_money":0,"reward_clanpoints":0,"reward_anbupoints":0,"reward_exp":0,"reward_tokens":0,"reward_prestige":0,"reward_reputation":0,"reward_skillpoints":0,"reward_rank":"NONE","reward_village_membership":"NONE","reward_items":[],"reward_jutsus":[],"reward_bloodlines":[],"reward_sage_modes":[],"reward_badges":[],"reward_titles":[],"reward_medical_experience":0,"reward_hunting_experience":0,"reward_crafting_experience":0,"reward_gathering_experience":0,"reward_sage_mastery_experience":0,"reward_war_damage":0,"reward_war_healing":0}],"reward":{"reward_hunter_items":false,"reward_hunter_items_ids":[],"reward_gathering_items":false,"reward_gathering_items_ids":[],"reward_seichi_silver":0,"reward_money":0,"reward_clanpoints":0,"reward_anbupoints":0,"reward_exp":0,"reward_tokens":0,"reward_prestige":0,"reward_reputation":0,"reward_skillpoints":0,"reward_rank":"NONE","reward_village_membership":"NONE","reward_items":[],"reward_jutsus":[],"reward_bloodlines":[],"reward_sage_modes":[],"reward_badges":[],"reward_titles":[],"reward_medical_experience":0,"reward_hunting_experience":0,"reward_crafting_experience":0,"reward_gathering_experience":0,"reward_sage_mastery_experience":0,"reward_war_damage":0,"reward_war_healing":0}}', '$.objectives[0].combatLesson', lessons.preset, '$.objectives[0].description', lessons.goal)
FROM (
  SELECT 'academy-combat-01' AS id, '01 - Genin - Your First Spar' AS title, 'Move into range, strike, defend and defeat your sparring partner.' AS goal, 'Watch the AP bar reset after your opponent answers. History records the damage and effects.' AS tip, 4 AS rounds, '' AS prerequisite, 'First Spar' AS preset
  UNION ALL
  SELECT 'academy-combat-02', '02 - Genin - Over the Barrier', 'Jump past the barrier, move one more tile and strike.', 'Replacement Technique crosses several tiles. Save AP for a short move and an adjacent strike.', 4, 'academy-combat-01', 'Crossing'
  UNION ALL
  SELECT 'academy-combat-03', '03 - Genin - Hold the Ground', 'Cast Cinder Field on the occupied tile, then strike.', 'Ground effects stay on a tile. A fighter can escape by moving. A residual effect on a fighter follows them.', 4, 'academy-combat-02', 'Ground'
  UNION ALL
  SELECT 'academy-combat-04', '04 - Genin - The Second Move', 'Let the faster rival act, then defend and counterattack.', 'Acting first lets you set the pace. Acting second lets you see what needs a response.', 4, 'academy-combat-03', 'Initiative'
  UNION ALL
  SELECT 'academy-combat-05', '05 - Genin - One Tonic Left', 'Spend your only tonic, then use Chakra Wave and a basic strike.', 'Compare AP with the blue chakra and green stamina bars. The tonic is consumed. Wave costs chakra and has a cooldown. A basic attack uses stamina.', 4, 'academy-combat-04', 'Supplies'
  UNION ALL
  SELECT 'academy-combat-06', '06 - Genin - A Turn Ahead', 'Take Offensive Stance, end the turn and attack after it activates.', 'Check the stance in History. Its bonus takes effect next turn. Spending the remaining AP now would miss that timing.', 4, 'academy-combat-05', 'Timing'
  UNION ALL
  SELECT 'academy-combat-07', '07 - Genin - After the Clear', 'Let the rival clear your opening buff. Expose their defense and rebuild your stance before striking.', 'The rival clears on odd rounds. Apply your stance after the wipe so it can improve your next strike.', 4, 'academy-combat-06', 'Layering'
  UNION ALL
  SELECT 'academy-combat-08', '08 - Genin - Make Every Hit Count', 'Expose the target, take Offensive Stance and land the finishing blow by round two.', 'Damage increases matter most before a strong hit. Combine a vulnerability on the target with your own bonus.', 2, 'academy-combat-07', 'Offense'
  UNION ALL
  SELECT 'academy-combat-09', '09 - Genin - Enough Armor', 'Clear the rival''s damage increase, take Defensive Stance and survive to counter.', 'Stacking reductions leaves less damage for the next layer to reduce. Strip the biggest threat and save AP for your reply.', 4, 'academy-combat-08', 'Defense'
  UNION ALL
  SELECT 'academy-combat-10', '10 - Genin - Room to Breathe', 'Heal now, apply regeneration and move away before the reply.', 'Immediate healing keeps you alive through the next blow. Regeneration needs time. Retreat to make the rival spend AP closing the gap.', 4, 'academy-combat-09', 'Recovery'
  UNION ALL
  SELECT 'academy-combat-11', '11 - Genin - Steal a Turn', 'Stun the rival, end your turn and follow with a strike.', 'Bind reduces the next turn''s AP. Watch the timeline for the skipped attack. Prevention can stop a stun.', 4, 'academy-combat-10', 'Control'
  UNION ALL
  SELECT 'academy-combat-12', '12 - Genin - Whose Effect Is It?', 'Cleanse your damage penalty and clear the rival''s defense, then strike.', 'Cleanse removes eligible negative effects on you. Clear removes eligible positive effects on your opponent. Each costs most of a turn.', 4, 'academy-combat-11', 'Removal'
  UNION ALL
  SELECT 'academy-combat-13', '13 - Genin - An Opening in the Ward', 'Use Immunity to block Buff Prevent, then take a stance and strike.', 'The rival has Stun Prevent. Your ward blocks Buff Prevent specifically. Choose a boost instead of trying to stun.', 4, 'academy-combat-12', 'Prevention'
  UNION ALL
  SELECT 'academy-combat-14', '14 - Genin - In the Same Turn', 'Use Flash Focus and strike before ending this turn.', 'Flash Focus grants instant damage increase. A normal stance takes effect later. Order matters when only one turn remains.', 1, 'academy-combat-13', 'Instant'
  UNION ALL
  SELECT 'academy-combat-15', '15 - Genin - Through the Guard', 'Test a basic strike against damage reduction, then use Pierce.', 'Compare both hits in History. Pierce bypasses damage reduction. It still needs a valid target and does not erase defensive effects.', 4, 'academy-combat-14', 'Pierce'
  UNION ALL
  SELECT 'academy-combat-16', '16 - Genin - Turn Damage into Sustain', 'Apply Feast, then use Ember Fang on the rival.', 'Lifesteal heals from damage dealt. Consume converts eligible direct damage into a shield. Vamp heals from this cast. Afterburn adds damage based on incoming damage.', 4, 'academy-combat-15', 'Conversion'
  UNION ALL
  SELECT 'academy-combat-17', '17 - Genin - Return the Pressure', 'Prepare Siphon and Mirror Guard. Take the reply and counter.', 'Siphon builds a shield after damage. Absorb converts damage to pools. Reflect returns damage to the attacker. Recoil hurts the attacker using the risky strike.', 4, 'academy-combat-16', 'Counters'
  UNION ALL
  SELECT 'academy-combat-18', '18 - Genin - Damage That Lingers', 'Place a field under the rival, drain their pools and inflict a wound.', 'Static damage uses a set amount. Drain ticks against pools. A wound scales with damage dealt. Residual damage follows a target while the field stays put.', 4, 'academy-combat-17', 'Attrition'
  UNION ALL
  SELECT 'academy-combat-19', '19 - Genin - Look Before You Strike', 'Read the rival''s counter effects. Clear Reflect before attacking.', 'An attack into Reflect can cost more health than it removes. Spending AP to clear the counter first is safer.', 4, 'academy-combat-18', 'Patience'
  UNION ALL
  SELECT 'academy-combat-20', '20 - Chunin - Breaking Tinman''s Defense', 'Remove Tinman''s defense and defeat him.', 'Clear strips a benefit from Tinman. Cleanse removes a penalty from you.', 3, 'academy-combat-19', 'Tinman'
  UNION ALL
  SELECT 'academy-combat-21', '21 - Chunin - Nanu''s Second Wind', 'Stop Nanu''s healing before landing two strikes.', 'Set Heal Prevent and end the turn. Strike in rounds two and three while the seal blocks recovery.', 3, 'academy-combat-20', 'Nanu'
  UNION ALL
  SELECT 'academy-combat-22', '22 - Chunin - Dauntless and the Mirror', 'Remove Reflect and Absorb. Finish with a safe strike, avoiding recoil.', 'Clear the counter effects first. Reckless Strike carries recoil even after the mirror is gone.', 3, 'academy-combat-21', 'Dauntless'
  UNION ALL
  SELECT 'academy-combat-23', '23 - Chunin - Wait Out the Guard', 'Stun the rival after Stun Prevent expires, then punish the opening.', 'Defend through the protected turn. Bind after prevention wears off.', 3, 'academy-combat-22', 'Interruption'
  UNION ALL
  SELECT 'academy-combat-24', '24 - Chunin - A Narrow Window', 'Remove your weakness before the second volley. Restore health and counter.', 'Cleanse yourself first. A tonic is fast enough to fit alongside it.', 2, 'academy-combat-23', 'Purify'
  UNION ALL
  SELECT 'academy-combat-25', '25 - Chunin - Order of Operations', 'Break the guard and deliver an instantly boosted attack in one turn.', 'Clear, Flash Focus and a basic strike use the entire AP budget. Avoid the delayed stance.', 1, 'academy-combat-24', 'Sequence'
  UNION ALL
  SELECT 'academy-combat-26', '26 - Jonin - Raccoon''s Feint', 'Survive the opener, deny recovery and counter the exposed rival.', 'Raccoon attacks first, heals on round two and raises a guard on round three. Heal before the first exchange ends and deny the recovery.', 3, 'academy-combat-25', 'Raccoon'
  UNION ALL
  SELECT 'academy-combat-27', '27 - Jonin - The Final Examination', 'Cross the gap, survive the return hit and strip the late guard before finishing.', 'Use Replacement Technique to close. Defend while the rival changes tactics. Clear the new guard, then close with a basic strike.', 3, 'academy-combat-26', 'Adaptation'
) AS lessons;
