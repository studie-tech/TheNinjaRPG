/** Match the displayed transcript across rich text, map speech and lesson markup.
 * Edited lines stay silent until a corresponding take is available. */
function transcript(text: string) {
  return text
    .replace(/<[^>]+>/g, " ")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .replace(/ ([.,!?;:])/g, "$1")
    .trim();
}

/** Resolve one published voice clip without fetching audio for any other branch. */
export const dialogueKey = (text: string) => recordings.get(transcript(text));

const takes: [string, string][] = [
  // Academy Trials and Road to Genin
  [
    "Welcome to Horizon! I’m Lemu, your instructor. I’ll show you the way to the Academy. Stay close.",
    "Hzww9EQvYURJhpUCoeMfUBdnwAX5LTajlNc4mrgzi0RJtqpM",
  ],
  [
    "The courier left a smoke double to block us. I’ll cover you. Take it down!",
    "Hzww9EQvYURJ4hxs3d0lYIif5CL8BKvMsOh2ZnmS7yHt0jTD",
  ],
  [
    "Easy. It's only smoke, but it hits like the real thing, two tiles away on this grid. Pick an action below the field, then tap a tile to use it.",
    "Hzww9EQvYURJhPdCBpMfUBdnwAX5LTajlNc4mrgzi0RJtqpM",
  ],
  [
    "Every move costs Action Points from this bar: you get 100 a turn, a step costs 10 and a strike 20. There's no clock, and I'll call your first moves.",
    "Hzww9EQvYURJCJMLuH26OYrIJuNP1pvSyz29edFtKbngjRcA",
  ],
  ["Strike until it breaks apart.", "Hzww9EQvYURJQwnHitjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  [
    "I drove it back, but it's circling round. Get next to it, and spend every Action Point striking before you end your turn.",
    "Hzww9EQvYURJOHzjXDVHevxIThUauQkGJEBY3D2cPqy8f5sp",
  ],
  [
    "Only smoke... and the masked one is long gone. Still, you held your ground, and that earns a reward. Your logbook keeps your quests, and their rewards until you claim them.",
    "Hzww9EQvYURJ6etL3R1DfT5pyNCaUruzhPtAJqb8Kj9mc1nl",
  ],
  [
    "That fight taught you something. Experience goes into the stats you choose, and new experience always shows up here.",
    "Hzww9EQvYURJPCPDetpKeUGyX2kj6u45AOQiSa1zYH0mqZoc",
  ],
  [
    "How do you want to fight? Each path raises Offence (harder hits) and Defence (softer blows), plus two of the stats your techniques draw on. Advanced lets you place each point yourself later.",
    "Hzww9EQvYURJe10eO4yV3OvUJQExAi0bGoIZDF74LqSnHRdp",
  ],
  [
    "That's enough for level 2, and more health, chakra and stamina with it. You'll need them.",
    "Hzww9EQvYURJjGbDad4XzPI8f1v96qBot0Q3wsUp2nxu7SMb",
  ],
  [
    "Every building in Horizon has its use. Yours today is the academy.",
    "Hzww9EQvYURJERXBduLfKL5D7TAFe29bymSaPCIQ846MdzGg",
  ],
  [
    "You’ve earned your first reward. Your logbook tracks the Academy Trials from here.",
    "Hzww9EQvYURJxnoiTxWZsq9k0Von5rUfP6OgQ2TyptCKHS4u",
  ],
  [
    "Shinobi grow a little every day, and the training grounds are where it happens.",
    "Hzww9EQvYURJyEeIP9ukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp",
  ],
  [
    "Training costs Energy (EP). This bar shows yours, and it refills by itself over time.",
    "Hzww9EQvYURJI00Kd8xfOewksxBoS1HQCihpL7c42Ky9uUFv",
  ],
  [
    "Training spends Energy. Max uses all of it. Start with Offence to hit harder.",
    "Hzww9EQvYURJQK3Xw4jhzBPya1rwfCIqOTU0cV5xgsMeo3u2",
  ],
  [
    "All spent! It refills over time, even while you're away, and in Queue mode you decide now what it trains next.",
    "Hzww9EQvYURJVNIMRZF2veAXohUuE59nTQHRJIYjtiG18aF4",
  ],
  [
    "There's your Energy queue. It trains Defence by itself as soon as your Energy refills, even while you sleep, so you never wait for it here. Remove an entry any time.",
    "Hzww9EQvYURJCTeWxH26OYrIJuNP1pvSyz29edFtKbngjRcA",
  ],
  [
    "Defence will train as your Energy refills. Spend a little ryo to learn Sonic Slash, a ranged strike.",
    "Hzww9EQvYURJryuBahuJPmdY8zI2ptZXAoEj1c6BMKvrQOxS",
  ],
  [
    "Sonic Slash is in your training queue and finishes there by itself. A new jutsu is equipped at once, so you can already use it in battle.",
    "Hzww9EQvYURJHddpvkQvYURJhgs76VZtf9wxpMa13Cq0iOnr",
  ],
  [
    "Sonic Slash is equipped. You can use it while it trains. Collect your reward here.",
    "Hzww9EQvYURJdb0gFKUP62PI3ciLaYzgVX8FopBADxSrGmvQ",
  ],
  [
    "Your trial paid out in experience, and it waits under Assign XP in the game menu. Your call this time: a specialization again, or Advanced to place each point yourself.",
    "Hzww9EQvYURJH4sXeqmQvYURJhgs76VZtf9wxpMa13Cq0iOn",
  ],
  [
    "Level 3 already! A Level up button shows on your profile and the experience page whenever you've earned one.",
    "Hzww9EQvYURJuwT3gCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8bI",
  ],
  [
    "Ninja tools let you strike from a distance, and the item shop keeps them.",
    "Hzww9EQvYURJujwRlRCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b",
  ],
  [
    "Shuriken hit from a distance. Each throw uses one. They go straight into a free battle slot.",
    "Hzww9EQvYURJrttyQBPhuJPmdY8zI2ptZXAoEj1c6BMKvrQO",
  ],
  [
    "The Battle Arena has training opponents, as often as you like.",
    "Hzww9EQvYURJbMq10PAtYUndMi56GkX19q0A4PzyeIloBrEa",
  ],
  [
    "I've picked the Academy Dummy for you in Arena. Auto combat stays off while you train with me: you strike with your own hands.",
    "Hzww9EQvYURJSyEkib3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH",
  ],
  [
    "Show the dummy what Sonic Slash can do.",
    "Hzww9EQvYURJefzH5nyV3OvUJQExAi0bGoIZDF74LqSnHRdp",
  ],
  [
    "A small bowl costs a few ryo and restores some Stamina and Chakra. Remember this counter after a hard fight.",
    "Hzww9EQvYURJUqQJy2ILCIhwPniJ69VxpvAbTDWkOyGzS8rM",
  ],
  [
    "The scout found the pup. Take the mission and we’ll go after him.",
    "Hzww9EQvYURJyahRCWukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp",
  ],
  [
    "The ridge lies beyond the walls, out in the wide world of Seichi. Your travel map shows this sector and the whole globe; its header menu holds the rest.",
    "Hzww9EQvYURJTDHgVc5IU29dZYJPoOKSh5vmlqatMub3EigH",
  ],
  [
    "I've marked the ridge on the Global map, which opens turned towards it. Trips take a moment: watch the timer while you travel. I'm right behind you.",
    "Hzww9EQvYURJWIL5PAvszvj71yaSYC0MDOmbko5q9JAGuLHf",
  ],
  [
    "Two yelps! There’s the pup. The masked courier will fight when you reach them.",
    "Hzww9EQvYURJQq7VPSjhzBPya1rwfCIqOTU0cV5xgsMeo3u2",
  ],
  [
    "Easy, little one. You’re safe. His collar’s scorched violet, just like the metal the courier dropped. Let’s get him home.",
    "Hzww9EQvYURJoemWOfZ9MPZpHJ7VliuEWDfATdxhv62SXnm4",
  ],
  [
    "Your first mission paid well. No pointers this time: spend your experience as you see fit and take level 4. One more after that, and you're ready for the Genin exam.",
    "Hzww9EQvYURJHwPYmaQvYURJhgs76VZtf9wxpMa13Cq0iOnr",
  ],
  [
    "Its tag says Wake Island, a short trip from here: neutral ground every village shares, and where your Genin exam is held.",
    "Hzww9EQvYURJgFVJKKcU9cpECTimBdjaqbNn7vQsxGR1wLk4",
  ],
  [
    "Wake Island! Smell that sea air? You can explore its buildings just like at home.",
    "Hzww9EQvYURJnoWjIemojJ0EqeDCvBrNmZaXVdY97gSpOWiA",
  ],
  [
    "The Bondkeepers care for the island's creatures, and pair them with shinobi they trust. The pup already knows the way.",
    "Hzww9EQvYURJpokyyP5bKBAOsGCHyl3Sk0mZFrgWPUdjMJ75",
  ],
  [
    "I know that tag. Come here, little one. Let’s see whether you remember my whistle.",
    "Hzww9EQvYURJAX4e1poZUC4muiGcQNzjfEndY5y1w20B8hTW",
  ],
  [
    "Our hounds yelp twice when they want you to follow. Your first bond is free.",
    "Hzww9EQvYURJjrEfQIr4XzPI8f1v96qBot0Q3wsUp2nxu7SM",
  ],
  [
    "I asked you to get between them. You stayed until he was home. You’ve passed all three trials. Keep quiet about this sliver. I’ll take it to the archives myself.",
    "Hzww9EQvYURJgMuTtzcU9cpECTimBdjaqbNn7vQsxGR1wLk4",
  ],
  [
    "The Genin exam asks for level 5. Spend your experience on the stats you want, then take the levels it covers.",
    "Hzww9EQvYURJyF4Gk7ukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp",
  ],
  [
    "The fight starts at the  marker.",
    "Hzww9EQvYURJr9c1PdhuJPmdY8zI2ptZXAoEj1c6BMKvrQOx",
  ],
  [
    "Take your time. You can use anything on your action bar. I know you can do this.",
    "Hzww9EQvYURJunlUj2RCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8",
  ],
  [
    "The clone took this round; every Genin has lost one. Spend all your Action Points each turn and use your strongest move when it's ready. Running low? Have some ramen first.",
    "Hzww9EQvYURJPKUCrlpKeUGyX2kj6u45AOQiSa1zYH0mqZoc",
  ],
  [
    "You passed. The proctor’s handing you the pen.",
    "Hzww9EQvYURJWL5SfOQvszvj71yaSYC0MDOmbko5q9JAGuLH",
  ],
  [
    "Think about who you’d like beside you on a mission. You can also choose by the setting or the elements a village bloodline boosts.",
    "Hzww9EQvYURJWDPqCvszvj71yaSYC0MDOmbko5q9JAGuLHf8",
  ],
  [
    "Take your slip from the proctor and I’ll show you the way.",
    "Hzww9EQvYURJe6gtBbyV3OvUJQExAi0bGoIZDF74LqSnHRdp",
  ],
  [
    "Every new Genin reports to their village's mission hall, at the  marker.",
    "Hzww9EQvYURJRSsTbY0udmODoNtpa0FMcwI4k2Eq7nJhyvjl",
  ],
  [
    "The captain has your headband. Claim your Genin rank and I’ll tie it for you.",
    "Hzww9EQvYURJzoaKhcemvaQu94EYJs8HpxVzofny6iPtbgCZ",
  ],
  ["Congratulations, Genin!", "Hzww9EQvYURJ5DmC66797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  ["Here's what tomorrow brings.", "Hzww9EQvYURJeo3rzmyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  [
    "This Dashboard is home base: Right now lists everything waiting for you today. Check your daily streak here.",
    "Hzww9EQvYURJgtVICZcU9cpECTimBdjaqbNn7vQsxGR1wLk4",
  ],
  // Overworld encounters and alternate routes
  [
    "Watch out! Something’s chasing that pup!",
    "Hzww9EQvYURJTZ3DFO5IU29dZYJPoOKSh5vmlqatMub3EigH",
  ],
  ["Yip! Yip!", "Hzww9EQvYURJy2xRNKBukVH2MI5Lo4ehEfAXvZdcmtWqPg7r"],
  ["Hold them here.", "Hzww9EQvYURJUu0Hf3ILCIhwPniJ69VxpvAbTDWkOyGzS8rM"],
  [
    "A pup just ran past with a masked courier on its heels. Break his smoke double so we can follow!",
    "Hzww9EQvYURJqwgFtndkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn",
  ],
  [
    "That was a smoke double. You earned this for breaking it.",
    "Hzww9EQvYURJzuMRgdgemvaQu94EYJs8HpxVzofny6iPtbgC",
  ],
  [
    "You held your ground. Did you hear those two yelps? I’ll send a scout after the pup while we get you ready.",
    "Hzww9EQvYURJTqS6Vg5IU29dZYJPoOKSh5vmlqatMub3EigH",
  ],
  [
    "You held your ground. The courier got away. I’ll send a scout after the pup. Your quest reward is extra XP.",
    "Hzww9EQvYURJukX0oqCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b",
  ],
  [
    "Your new experience is ready to put into your stats.",
    "Hzww9EQvYURJVvRUrZF2veAXohUuE59nTQHRJIYjtiG18aF4",
  ],
  [
    "That's the fight done. Let's carry on where we left off.",
    "Hzww9EQvYURJIdEhInxfOewksxBoS1HQCihpL7c42Ky9uUFv",
  ],
  [
    "Two short yelps… Why did he stop at two? While the scout follows his tracks, you have three trials. Learn a jutsu, win an arena bout, then take a field mission. Let’s start at the Training Grounds.",
    "Hzww9EQvYURJpuMrtybKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D",
  ],
  [
    "The scout heard those same two yelps on the eastern ridge. The pup’s cornered, and the masked hunter is closing in. This is your last trial. Get between them.",
    "Hzww9EQvYURJqpAut4pdkOZgJQ8mGRcdx3SsWvPelyYFTt5V",
  ],
  [
    "That’s the courier we saw in Horizon, and the pup is cornered behind them. Whoever sent this courier, they won't get it. Drive them off!",
    "Hzww9EQvYURJI2qcadxfOewksxBoS1HQCihpL7c42Ky9uUFv",
  ],
  [
    "The courier blocks your path. Get between them and the pup.",
    "Hzww9EQvYURJwCy9ruT2j854CWbaITZyegfXimvd7s16cO0h",
  ],
  [
    "I know that tag. Our hounds yelp twice when they want you to follow. You understood him! Come here, little one.",
    "Hzww9EQvYURJlMxmQOZrWYxAsuC7ofQn9pM45OD0ERqkdBXJ",
  ],
  [
    "Ready? Step up to face my clone.",
    "Hzww9EQvYURJeC4gvrAyV3OvUJQExAi0bGoIZDF74LqSnHRd",
  ],
  [
    "I’ll keep your slip here. Face my clone when you’re ready.",
    "Hzww9EQvYURJtfAOKkUYJDfpFXWm3nrcPluEtIZqyLkaSV1j",
  ],
  [
    "Take your time. Which village will you call home?",
    "Hzww9EQvYURJyD5FAkukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp",
  ],
  [
    "Welcome home! Your captain’s by the mission hall. Walk to the marker to report for duty.",
    "Hzww9EQvYURJ7v3bhIXKPBOUWGyFuM4DlL1v5HNTZhkte0z6",
  ],
  [
    "You’re ready, Genin. I left a letter at the Academy. Look for Chapter 8 on your Dashboard.",
    "Hzww9EQvYURJHwpYe9QvYURJhgs76VZtf9wxpMa13Cq0iOnr",
  ],
  [
    "Let’s finish our walk to the Academy. I’ll show you how to train while the scout follows the trail.",
    "Hzww9EQvYURJQlhAVXMjhzBPya1rwfCIqOTU0cV5xgsMeo3u",
  ],
  [
    "Courage got you through one fight. Skill will get you through the rest. Head back to the village for the training grounds.",
    "Hzww9EQvYURJhBkVbbMfUBdnwAX5LTajlNc4mrgzi0RJtqpM",
  ],
  [
    "Jutsu aren't your only weapons. The village shop has the rest, and you know the way by now.",
    "Hzww9EQvYURJC1mEYy26OYrIJuNP1pvSyz29edFtKbngjRcA",
  ],
  [
    "That double took a lot of small hits. Let's see what a jutsu does! The village arena is the place to try.",
    "Hzww9EQvYURJ1wbh106bo95WClq4K0wxZUmJcvThgdVenO3P",
  ],
  [
    "Well fought! Fights spend Stamina on strikes and Chakra on jutsu. Both recover slowly by themselves. Ramen restores some of each right away.",
    "Hzww9EQvYURJxbASOpWZsq9k0Von5rUfP6OgQ2TyptCKHS4u",
  ],
  [
    "A scout just ran into the academy. Someone has seen the pup!",
    "Hzww9EQvYURJqfeCHKdkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn",
  ],
  [
    "Look at its collar tag: it's from the Bondkeeper Sanctuary on Wake Island. Open your map, and let's take it home.",
    "Hzww9EQvYURJMIEGMXYtsO4cexqW2RDgkE3zZbNXSFGitmna",
  ],
  [
    "Level 5! The proctor’s waiting on Wake Island. Your map marks the exam hall.",
    "Hzww9EQvYURJg3IN7BcU9cpECTimBdjaqbNn7vQsxGR1wLk4",
  ],
  [
    "One last stop: the Dashboard on your profile, which gathers everything waiting for you each day.",
    "Hzww9EQvYURJRmIunr0udmODoNtpa0FMcwI4k2Eq7nJhyvjl",
  ],
  [
    "Only smoke... and the masked one is long gone, after the pup. Still, you held your ground on your very first day. That earns a reward: it waits in the logbook on your profile.",
    "Hzww9EQvYURJv4I78jEmSnXwslYEpV1yOeNL8gMtqhjPdf36",
  ],
  // Quest conversations and proctor handoffs
  [
    "Tap, tap. The pen comes to rest on the empty line. Every village sends shinobi to Wake. I still remember the first time someone saw my headband and ran to me for help. Which one will you wear?",
    "Hzww9EQvYURJnxdGPmojJ0EqeDCvBrNmZaXVdY97gSpOWiAU",
  ],
  [
    "Akikaze. Fold your slip twice and tuck it up your sleeve. Captain Kaede’s had quite enough of chasing paperwork across the rooftops.",
    "Hzww9EQvYURJePM6gbyV3OvUJQExAi0bGoIZDF74LqSnHRdp",
  ],
  [
    "Hyorin. Give the ink a moment. Captain Fuyu once had to read a graduate’s name backwards off the palm of a glove.",
    "Hzww9EQvYURJyJXS5UukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp",
  ],
  [
    "Akasumi. Here, wrap your slip in this oilcloth. Captain Daigo sent it over with strict orders to keep the new names dry.",
    "Hzww9EQvYURJ79V6R0XKPBOUWGyFuM4DlL1v5HNTZhkte0z6",
  ],
  [
    "Shirohana. Shake out your sandals before you go in. Captain Saburo keeps a broom by the door, and he’ll hand it to you.",
    "Hzww9EQvYURJuiRcubCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b",
  ],
  [
    "Tsukimori. Knock softly at the mission hall. Captain Shino’s got half the night patrol asleep upstairs.",
    "Hzww9EQvYURJHrXTVeQvYURJhgs76VZtf9wxpMa13Cq0iOnr",
  ],
  [
    "“Two short yelps,” Lemu says. “That hunter was right on his heels. Why stop at two? I’ve sent a scout to follow his tracks. Three trials before you graduate. Learn a jutsu, win a bout in the arena, then take a field mission. Let’s get you ready.”",
    "Hzww9EQvYURJ3999zUl8pYHJX5rdkUTfOKtvu2eGIELmSWqB",
  ],
  [
    "A scout stops in the Academy doorway, gasping. “Two little yelps. Then I saw him, cornered on the eastern ridge. The masked one’s almost there.” Lemu turns to you. “Your last trial. Get between them.”",
    "Hzww9EQvYURJzdRICuemvaQu94EYJs8HpxVzofny6iPtbgCZ",
  ],
  [
    "The elder whistles two short notes. “It’s how we ask someone to follow us. You knew what he meant.” The pup bounds after her. “I asked you to get between them,” Lemu says. “You stayed until he was home. You’ve passed all three trials.” She folds the sliver into a scrap of paper. “Keep this quiet. I’ll take it to the archives myself.”",
    "Hzww9EQvYURJCMSy3y26OYrIJuNP1pvSyz29edFtKbngjRcA",
  ],
  // Mission Hall captains
  [
    "You held on to your slip all the way here? I lost mine twice between the gate and this desk.",
    "Hzww9EQvYURJAPDJFGoZUC4muiGcQNzjfEndY5y1w20B8hTW",
  ],
  [
    "Just a moment. I’m warming the plate between my hands. I still remember the jolt I got from mine.",
    "Hzww9EQvYURJmY4WKnHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap",
  ],
  [
    "I can read every stroke. Must be my oilcloth. Here’s what I wrapped in the other half.",
    "Hzww9EQvYURJ1Zwik46bo95WClq4K0wxZUmJcvThgdVenO3P",
  ],
  [
    "You left the sand outside, did you? Good. Now tell me how it got in here.",
    "Hzww9EQvYURJc9LNXESnxBpQqGNDcTHbLmYz8uXAl3oa54ti",
  ],
  [
    "I promised the night patrol I’d keep it down. Come closer. I only get to say this once.",
    "Hzww9EQvYURJeqXK2RyV3OvUJQExAi0bGoIZDF74LqSnHRdp",
  ],
  // Companion design and alternative lesson instructions
  [
    "Your new experience waits under Assign XP in the game menu.",
    "Hzww9EQvYURJVR8iN6fF2veAXohUuE59nTQHRJIYjtiG18aF",
  ],
  [
    "Your trial paid out in experience, and it waits under Assign XP, in the Notifications at the top of the right sidebar. Your call this time: a specialization again, or Advanced to place each point yourself.",
    "Hzww9EQvYURJtOac4FUYJDfpFXWm3nrcPluEtIZqyLkaSV1j",
  ],
  [
    "Your call this time: a specialization again, or Advanced to place each point yourself.",
    "Hzww9EQvYURJunh0KFQCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8",
  ],
  [
    "Let me show you the way once more: spend your experience under Assign XP, then take level 4 with the Level up button.",
    "Hzww9EQvYURJAF4DT1oZUC4muiGcQNzjfEndY5y1w20B8hTW",
  ],
  [
    "Your experience waits under Assign XP in the game menu.",
    "Hzww9EQvYURJ2ijMTgnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8",
  ],
  [
    "Let me show you the way once more: your experience waits under Assign XP, in the Notifications at the top of the right sidebar. Spend it, then take level 4.",
    "Hzww9EQvYURJCmlfjJD26OYrIJuNP1pvSyz29edFtKbngjRc",
  ],
  [
    "Spend your experience as you see fit: a specialization, or Advanced to place each point yourself. Then take level 4.",
    "Hzww9EQvYURJzvJLHWemvaQu94EYJs8HpxVzofny6iPtbgCZ",
  ],
  [
    "Experience spent. Let's take level 4.",
    "Hzww9EQvYURJbZSJcXVAtYUndMi56GkX19q0A4PzyeIloBrE",
  ],
  [
    "A companion of your own, then! First, its species. It decides how far your companion can grow: some have a fixed potential, others reveal theirs once you are bonded.",
    "Hzww9EQvYURJxMOwt6WZsq9k0Von5rUfP6OgQ2TyptCKHS4u",
  ],
  [
    "Now its colours. From here on you only decide how it looks, so pick what you like.",
    "Hzww9EQvYURJPcZ6szpKeUGyX2kj6u45AOQiSa1zYH0mqZoc",
  ],
  [
    "Every companion has something you know it by. What is yours known for?",
    "Hzww9EQvYURJ6g5oaADfT5pyNCaUruzhPtAJqb8Kj9mc1nlH",
  ],
  [
    "Last of its looks, its aura: the light that follows it.",
    "Hzww9EQvYURJgZbL99cU9cpECTimBdjaqbNn7vQsxGR1wLk4",
  ],
  ["A fine choice.", "Hzww9EQvYURJnrThhTmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  [
    "I can picture it already. What will you call it, and is it male or female? Its portrait will show it.",
    "Hzww9EQvYURJpoa5T1nbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75",
  ],
  [
    "Then it is ready to meet you. The bond is free, and its portrait is painted while you go on.",
    "Hzww9EQvYURJCmhI9t26OYrIJuNP1pvSyz29edFtKbngjRcA",
  ],
  [
    "The Genin exam asks for level 5. Your experience waits under Assign XP in the game menu.",
    "Hzww9EQvYURJ4cScc6lYIif5CL8BKvMsOh2ZnmS7yHt0jTD3",
  ],
  [
    "The Genin exam asks for level 5. Your experience waits under Assign XP, in the Notifications at the top of the right sidebar: spend it on the stats you want, then take the levels it covers.",
    "Hzww9EQvYURJGnNxTHRfoVrha0LP4mAS5KM7wtiZbUNXJxdC",
  ],
  [
    "The Genin exam asks for level 5. Spend your experience first: a specialization, or Advanced to place each point yourself. Then tap Level up for each level.",
    "Hzww9EQvYURJMpNo9ntsO4cexqW2RDgkE3zZbNXSFGitmnar",
  ],
  [
    "Experience spent. On to level 5!",
    "Hzww9EQvYURJ5kkJbQ797jl4ubX8xrRqTZasyMp2WA5eLGUP",
  ],
  // Illustrated encounters and the exam briefing
  [
    "The proctor sets down a pen and raises two fingers. A clone steps out of the smoke. “Beat my clone and you pass.”",
    "Hzww9EQvYURJScUFon3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH",
  ],
  [
    "Once you confirm, you can’t change your choice during the exam. Joining a village doesn’t grant its bloodline. The five great villages of Seichi, their gods and their bloodlines Akikaze, Hidden Wind · Fujin · Aerathiel (dust) Hyorin, Hidden Ice · Okami · Hyouga Yui (ice) Akasumi, Hidden Storm · Watatsumi · Arashima (storm) Shirohana, Sun Village of the desert · Amaterasu · Taiyo Kami (scorch) Tsukimori, Moon Forest · Tsukiyomi · Shinseina Ki (wood)",
    "Hzww9EQvYURJemqPHAyV3OvUJQExAi0bGoIZDF74LqSnHRdp",
  ],
  [
    "A violet flash lights the eastern ridge. “Stay close!” calls your instructor, Lemu. A pup darts past your knees. “Yip! Yip!” A masked figure opens one hand. Smoke spills out and takes the shape of another fighter. “Hold them here.” The hunter races after the pup.",
    "Hzww9EQvYURJWLiBlygvszvj71yaSYC0MDOmbko5q9JAGuLH",
  ],
  [
    "The brass tag on the pup’s collar reads “Bondkeeper Sanctuary, Wake Island.” He pricks up his ears when you read it aloud.",
    "Hzww9EQvYURJ3FwXLw8pYHJX5rdkUTfOKtvu2eGIELmSWqBx",
  ],
];
const recordings = new Map(takes.map(([line, key]) => [transcript(line), key]));
