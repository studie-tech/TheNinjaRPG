import { dialogueText } from "@/utils/nodeText";

/** Match the displayed transcript across rich text, map speech and lesson markup.
 * Edited lines stay silent until a corresponding take is available. */
function transcript(text: string) {
  return dialogueText(text).replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
}

/** Resolve one published voice clip without fetching audio for any other branch. */
export const dialogueKey = (text: string) => recordings.get(transcript(text));

const takes: [string, string][] = [
  // Directions during the Academy Trials
  [
    "Every shinobi loses a fight now and then. Wait for the timer to run out and you’ll be discharged for free, or pay a little ryo to heal now.",
    "Hzww9EQvYURJmOfZsBHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap",
  ],
  [
    "Open Alerts, then choose Assign XP.",
    "Hzww9EQvYURJ8BeFLU3kkp45TvAnoIBa0rtCf1lbyXYjVKQ2",
  ],
  [
    "You need to reach level 5 before you can take the exam. Open Alerts, then choose Assign XP.",
    "Hzww9EQvYURJbB1aYTAtYUndMi56GkX19q0A4PzyeIloBrEa",
  ],
  [
    "Follow the marker to the ridge. Stay close. We’ll need to get the pup away from the courier.",
    "Hzww9EQvYURJ7d0PW2VXKPBOUWGyFuM4DlL1v5HNTZhkte0z",
  ],
  [
    "I’ll show you how to level up. Open Alerts, then choose Assign XP.",
    "Hzww9EQvYURJg9xLQpcU9cpECTimBdjaqbNn7vQsxGR1wLk4",
  ],
  [
    "Choose a path that suits you. You can compare them before you tap Assign.",
    "Hzww9EQvYURJdaDNZdP62PI3ciLaYzgVX8FopBADxSrGmvQl",
  ],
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
    "That smoke double can still hurt you. Pick an action below the field, then tap a tile to use it.",
    "Hzww9EQvYURJQE1V7OjhzBPya1rwfCIqOTU0cV5xgsMeo3u2",
  ],
  [
    "You get 100 Action Points each turn. A step costs 10 and a strike costs 20. Take your time. I’ll talk you through it.",
    "Hzww9EQvYURJH4sltqXQvYURJhgs76VZtf9wxpMa13Cq0iOn",
  ],
  ["Strike until it breaks apart.", "Hzww9EQvYURJQwnHitjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
  [
    "The double’s coming back. Stay close to it this time. Keep striking until you run out of Action Points.",
    "Hzww9EQvYURJ56uQNW797jl4ubX8xrRqTZasyMp2WA5eLGUP",
  ],
  [
    "You held your ground. The courier got away, but a scout is tracking the pup. Claim your reward in the logbook.",
    "Hzww9EQvYURJmjl5yn8HE4IMO5Goa7cgLxPJ0VC6lU8vbt1A",
  ],
  [
    "You earned experience in that fight. Choose Assign XP to spend it on your stats.",
    "Hzww9EQvYURJrtKlSvhuJPmdY8zI2ptZXAoEj1c6BMKvrQOx",
  ],
  [
    "Pick a path to see which stats it raises, or open Advanced to assign each point yourself. Offence makes you hit harder. Defence helps you take a hit.",
    "Hzww9EQvYURJIvnwnAxfOewksxBoS1HQCihpL7c42Ky9uUFv",
  ],
  [
    "Open the Academy. I’ll explain your three trials there.",
    "Hzww9EQvYURJ1xi19z6bo95WClq4K0wxZUmJcvThgdVenO3P",
  ],
  [
    "You’ve earned your first reward. Your logbook tracks the Academy Trials from here.",
    "Hzww9EQvYURJxnoiTxWZsq9k0Von5rUfP6OgQ2TyptCKHS4u",
  ],
  [
    "Choose the Training Grounds. Your first trial is to learn a jutsu.",
    "Hzww9EQvYURJopU7ckZ9MPZpHJ7VliuEWDfATdxhv62SXnm4",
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
    "Your Energy refills over time. Switch to Queue and choose Defence to plan your next training session.",
    "Hzww9EQvYURJjrh7oc54XzPI8f1v96qBot0Q3wsUp2nxu7SM",
  ],
  [
    "Defence is in your Energy queue. You can leave it running while we work on your first jutsu.",
    "Hzww9EQvYURJTXZvMEd5IU29dZYJPoOKSh5vmlqatMub3Eig",
  ],
  [
    "Open Jutsu and choose Sonic Slash. It costs a little ryo to learn, and you can hit an enemy from a distance.",
    "Hzww9EQvYURJe4Mp62yV3OvUJQExAi0bGoIZDF74LqSnHRdp",
  ],
  [
    "You can use Sonic Slash right away. It’ll keep improving in your training queue.",
    "Hzww9EQvYURJ51SGba797jl4ubX8xrRqTZasyMp2WA5eLGUP",
  ],
  [
    "That’s your first trial done! Open Quests to claim your training reward.",
    "Hzww9EQvYURJXRHNwQqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv",
  ],
  [
    "You earned more experience. Choose Assign XP in the game menu. You can pick a path or use Advanced to assign each point yourself.",
    "Hzww9EQvYURJrvLEYfhuJPmdY8zI2ptZXAoEj1c6BMKvrQOx",
  ],
  [
    "Choose the Item Shop. We’ll pick up shuriken for your next trial.",
    "Hzww9EQvYURJ2YupFLnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8",
  ],
  [
    "Buy 3 shuriken. Each throw uses one, so make them count.",
    "Hzww9EQvYURJhp0Ha5MfUBdnwAX5LTajlNc4mrgzi0RJtqpM",
  ],
  [
    "Choose the Battle Arena. You’ll be facing a training dummy.",
    "Hzww9EQvYURJHoVuNKQvYURJhgs76VZtf9wxpMa13Cq0iOnr",
  ],
  [
    "Your second trial is to beat the Academy Dummy. You’ll choose each move yourself. Try Sonic Slash.",
    "Hzww9EQvYURJgdOJB2cU9cpECTimBdjaqbNn7vQsxGR1wLk4",
  ],
  [
    "Show the dummy what Sonic Slash can do.",
    "Hzww9EQvYURJefzH5nyV3OvUJQExAi0bGoIZDF74LqSnHRdp",
  ],
  [
    "A small bowl of ramen restores Stamina and Chakra. A few ryo here can save you a long wait after a fight.",
    "Hzww9EQvYURJhdyDetMfUBdnwAX5LTajlNc4mrgzi0RJtqpM",
  ],
  [
    "Our scout found the pup on the ridge outside Horizon. The courier’s still after him. Your last trial is to bring him home. I’m coming with you.",
    "Hzww9EQvYURJFepA58G2iOewJtjGzvNcmEX3TBnoSfMDZPH4",
  ],
  [
    "The ridge is outside Horizon. Open Travel and I’ll show you where the scout saw the pup.",
    "Hzww9EQvYURJndIXJgmojJ0EqeDCvBrNmZaXVdY97gSpOWiA",
  ],
  [
    "Open the Global map and choose the marked sector. Confirm the trip, then wait for the travel timer.",
    "Hzww9EQvYURJpkpe2dbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D",
  ],
  [
    "There’s the pup! The masked courier’s blocking the path. Get ready to fight.",
    "Hzww9EQvYURJDyDQs8zEwoh0WXMnscL279N8ayVQUCbRzS3p",
  ],
  [
    "You’re safe now, little one. Look at this metal shard the courier dropped. It glows the same violet as the burn on his collar.",
    "Hzww9EQvYURJhUUBvc9MfUBdnwAX5LTajlNc4mrgzi0RJtqp",
  ],
  [
    "His tag says Bondkeeper Sanctuary, Wake Island. Let’s take him home. Your Genin exam is on the island, too.",
    "Hzww9EQvYURJPiEqympKeUGyX2kj6u45AOQiSa1zYH0mqZoc",
  ],
  [
    "Welcome to Wake Island! Let’s find the Bondkeeper Sanctuary and get this pup home.",
    "Hzww9EQvYURJ8lJHOzkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q",
  ],
  [
    "Look for the Bondkeeper Sanctuary. The elder there will know who this pup belongs to.",
    "Hzww9EQvYURJ58XMmw797jl4ubX8xrRqTZasyMp2WA5eLGUP",
  ],
  [
    "There you are, little one! I’d know that collar anywhere. Thank you for bringing him back.",
    "Hzww9EQvYURJuXzBp9CyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b",
  ],
  [
    "Our hounds yelp twice when they want you to follow. Your first bond is free. You can adopt this pup or choose another companion.",
    "Hzww9EQvYURJC1AdpW26OYrIJuNP1pvSyz29edFtKbngjRcA",
  ],
  [
    "You brought the pup home. That’s all three trials passed! I’ll take the courier’s shard to the archives. You’ve got a Genin exam to prepare for.",
    "Hzww9EQvYURJHUBhdiQvYURJhgs76VZtf9wxpMa13Cq0iOnr",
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
    "The clone won this round. If you’re low on stamina, get some ramen. Then come back and try again.",
    "Hzww9EQvYURJy2nqKIRukVH2MI5Lo4ehEfAXvZdcmtWqPg7r",
  ],
  [
    "You passed! Now the proctor needs to know which village you want to join.",
    "Hzww9EQvYURJOhAOLgVHevxIThUauQkGJEBY3D2cPqy8f5sp",
  ],
  [
    "Take your time choosing a village. Think about where you’d like to live and who you’d like to train with.",
    "Hzww9EQvYURJ1qrogF6bo95WClq4K0wxZUmJcvThgdVenO3P",
  ],
  [
    "Take your exam slip. You’ll need it when you report to your new village.",
    "Hzww9EQvYURJOPSJdjVHevxIThUauQkGJEBY3D2cPqy8f5sp",
  ],
  [
    "Take your exam slip to your new village. Your captain will meet you at the Mission Hall.",
    "Hzww9EQvYURJeHQEn8yV3OvUJQExAi0bGoIZDF74LqSnHRdp",
  ],
  [
    "There’s your headband. Come here, I’ll tie it for you.",
    "Hzww9EQvYURJFSZ0XDG2iOewJtjGzvNcmEX3TBnoSfMDZPH4",
  ],
  ["Congratulations, Genin!", "Hzww9EQvYURJ5DmC66797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  ["Here's what tomorrow brings.", "Hzww9EQvYURJeo3rzmyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
  [
    "Your Dashboard shows what’s ready today. Check your daily streak here.",
    "Hzww9EQvYURJQEmhVUjhzBPya1rwfCIqOTU0cV5xgsMeo3u2",
  ],
  // Overworld encounters and alternate routes
  [
    "Watch out! Something’s chasing that pup!",
    "Hzww9EQvYURJTZ3DFO5IU29dZYJPoOKSh5vmlqatMub3EigH",
  ],
  ["Yip! Yip!", "Hzww9EQvYURJy2xRNKBukVH2MI5Lo4ehEfAXvZdcmtWqPg7r"],
  ["Hold them here.", "Hzww9EQvYURJUu0Hf3ILCIhwPniJ69VxpvAbTDWkOyGzS8rM"],
  [
    "A masked courier just chased a pup past the gate. That’s a smoke double blocking our way. Take it down!",
    "Hzww9EQvYURJmTtwGCHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap",
  ],
  [
    "You broke the smoke double. Go ahead and claim your reward.",
    "Hzww9EQvYURJnMoGfqmojJ0EqeDCvBrNmZaXVdY97gSpOWiA",
  ],
  [
    "You held your ground. I’ll send a scout after the pup. While we wait for news, let’s put that experience to use.",
    "Hzww9EQvYURJp8zYTObKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D",
  ],
  [
    "You held your ground. I’ll send a scout after the pup. Claim your reward to collect your experience.",
    "Hzww9EQvYURJvmpx7fEmSnXwslYEpV1yOeNL8gMtqhjPdf36",
  ],
  [
    "Let’s use the experience you earned to improve your stats.",
    "Hzww9EQvYURJqaYBnidkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn",
  ],
  [
    "That's the fight done. Let's carry on where we left off.",
    "Hzww9EQvYURJIdEhInxfOewksxBoS1HQCihpL7c42Ky9uUFv",
  ],
  [
    "Three trials before you graduate. Learn a jutsu, win an arena bout, then take a field mission. Let’s start at the Training Grounds.",
    "Hzww9EQvYURJSnqzjE3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH",
  ],
  [
    "It’s the courier from Horizon! Drive him back before he can grab the pup.",
    "Hzww9EQvYURJt5zZIqUYJDfpFXWm3nrcPluEtIZqyLkaSV1j",
  ],
  [
    "The courier stands between you and the pup. You’ll have to fight to get past.",
    "Hzww9EQvYURJw7ZX6wjT2j854CWbaITZyegfXimvd7s16cO0",
  ],
  [
    "There you are! I’d know that collar anywhere. Our hounds yelp twice when they want you to follow. I’m glad you heard him.",
    "Hzww9EQvYURJpzqUQrbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D",
  ],
  [
    "Ready? Step up to face my clone.",
    "Hzww9EQvYURJeC4gvrAyV3OvUJQExAi0bGoIZDF74LqSnHRd",
  ],
  [
    "You can try again. Step up when you’re ready to face my clone.",
    "Hzww9EQvYURJTZdK495IU29dZYJPoOKSh5vmlqatMub3EigH",
  ],
  [
    "Choose carefully. Once I write a village on your slip, I can’t change it during the exam.",
    "Hzww9EQvYURJczlAvOSnxBpQqGNDcTHbLmYz8uXAl3oa54ti",
  ],
  [
    "Welcome home! Look for the marker by the Mission Hall. Give your exam slip to the captain there.",
    "Hzww9EQvYURJEpIgdnLfKL5D7TAFe29bymSaPCIQ846MdzGg",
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
    "Let’s head to the Training Grounds. I’ll show you how to train your stats before you learn your first jutsu.",
    "Hzww9EQvYURJ6pLy4cDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH",
  ],
  [
    "Let’s pick up some shuriken at the Item Shop. They’ll give you another way to strike from a distance.",
    "Hzww9EQvYURJxUKLQQWZsq9k0Von5rUfP6OgQ2TyptCKHS4u",
  ],
  [
    "Time for your second trial. Let’s try Sonic Slash against a training dummy at the Battle Arena.",
    "Hzww9EQvYURJOGDag7jVHevxIThUauQkGJEBY3D2cPqy8f5s",
  ],
  [
    "Two trials down! Let’s stop at the Ramen Shop. A bowl of ramen will help you recover after that fight.",
    "Hzww9EQvYURJj8H3Pz4XzPI8f1v96qBot0Q3wsUp2nxu7SMb",
  ],
  [
    "Our scout’s back with news about the pup. Let’s go to the Academy!",
    "Hzww9EQvYURJr8FuXLhuJPmdY8zI2ptZXAoEj1c6BMKvrQOx",
  ],
  [
    "Open your map and look for Wake Island. That’s where the pup’s sanctuary is.",
    "Hzww9EQvYURJWrk5r3vszvj71yaSYC0MDOmbko5q9JAGuLHf",
  ],
  [
    "You’re ready for the Genin exam. Follow the marker to the proctor on Wake Island.",
    "Hzww9EQvYURJlMIlU18rWYxAsuC7ofQn9pM45OD0ERqkdBXJ",
  ],
  [
    "Open your profile and choose Dashboard. That’s where you’ll find your daily rewards.",
    "Hzww9EQvYURJnEo8UrmojJ0EqeDCvBrNmZaXVdY97gSpOWiA",
  ],
  [
    "You earned a reward for beating the smoke double. Open your profile and look in the logbook.",
    "Hzww9EQvYURJcVAvdKSnxBpQqGNDcTHbLmYz8uXAl3oa54ti",
  ],
  // Quest conversations and proctor handoffs
  [
    "You passed. There’s one line left on your exam slip. Which village should I write down?",
    "Hzww9EQvYURJP8NweSpKeUGyX2kj6u45AOQiSa1zYH0mqZoc",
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
  // Mission Hall captains
  [
    "Your slip’s still in one piece! I lost mine twice between the gate and this desk. Here’s your headband. Tie it tight.",
    "Hzww9EQvYURJ2HlBZbdnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b",
  ],
  [
    "Give me a moment to warm your headband. That metal gets cold here in Hyorin. There. Try it on.",
    "Hzww9EQvYURJHFjcONQvYURJhgs76VZtf9wxpMa13Cq0iOnr",
  ],
  [
    "I can read every stroke on your slip. That oilcloth did its job! Here’s your headband, wrapped in the other half.",
    "Hzww9EQvYURJZkAFhJaYQrBIUTu69nkMxWmS4ah0O7LVCp8b",
  ],
  [
    "I just swept this floor, and there’s sand on it again. Ah, it’s in your headband! Here, let me brush it off.",
    "Hzww9EQvYURJH5gVnHQvYURJhgs76VZtf9wxpMa13Cq0iOnr",
  ],
  [
    "Keep your voice down. The night patrol’s asleep upstairs. Here’s your headband. Welcome to Tsukimori, shinobi.",
    "Hzww9EQvYURJQRlL3BjhzBPya1rwfCIqOTU0cV5xgsMeo3u2",
  ],
  // Companion design and alternative lesson instructions
  [
    "You earned more experience. Open Notifications in the right sidebar and choose Assign XP.",
    "Hzww9EQvYURJv69uXmEmSnXwslYEpV1yOeNL8gMtqhjPdf36",
  ],
  [
    "Pick a path, or use Advanced to assign each point yourself.",
    "Hzww9EQvYURJzAaRmkemvaQu94EYJs8HpxVzofny6iPtbgCZ",
  ],
  [
    "Open the game menu and choose Assign XP to spend your experience.",
    "Hzww9EQvYURJO6pYJ2VHevxIThUauQkGJEBY3D2cPqy8f5sp",
  ],
  [
    "Let’s find you a companion. Start by choosing a species.",
    "Hzww9EQvYURJaVUvLDYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk",
  ],
  ["Which colours would you like?", "Hzww9EQvYURJ5G1omp797jl4ubX8xrRqTZasyMp2WA5eLGUP"],
  [
    "What makes your companion stand out?",
    "Hzww9EQvYURJScGVsL3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH",
  ],
  [
    "Now choose an aura. That’s the glow around your companion.",
    "Hzww9EQvYURJIY9FVixfOewksxBoS1HQCihpL7c42Ky9uUFv",
  ],
  ["A fine choice.", "Hzww9EQvYURJnrThhTmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
  [
    "What will you call your companion? Choose a name and a gender.",
    "Hzww9EQvYURJyRvZtoukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp",
  ],
  [
    "It’s a match! You can head out while we finish the portrait.",
    "Hzww9EQvYURJOqars2VHevxIThUauQkGJEBY3D2cPqy8f5sp",
  ],
  [
    "You need to reach level 5 before you can take the exam. Open the game menu and choose Assign XP.",
    "Hzww9EQvYURJdbZlyVIP62PI3ciLaYzgVX8FopBADxSrGmvQ",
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
    "A pup races past the village gate with a masked courier close behind. There’s a violet flash. The courier vanishes, leaving a double made of smoke in your path.",
    "Hzww9EQvYURJbSqZgIAtYUndMi56GkX19q0A4PzyeIloBrEa",
  ],
  [
    "The brass tag on the pup’s collar reads “Bondkeeper Sanctuary, Wake Island.” He pricks up his ears when you read it aloud.",
    "Hzww9EQvYURJ3FwXLw8pYHJX5rdkUTfOKtvu2eGIELmSWqBx",
  ],
];
const recordings = new Map(takes.map(([line, key]) => [transcript(line), key]));
