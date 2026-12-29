/** Stable preset names in quest objectives and combat snapshots. */
export const CombatLessons = [
  "First Spar",
  "Crossing",
  "Ground",
  "Initiative",
  "Supplies",
  "Timing",
  "Layering",
  "Offense",
  "Defense",
  "Recovery",
  "Control",
  "Removal",
  "Prevention",
  "Instant",
  "Pierce",
  "Conversion",
  "Counters",
  "Attrition",
  "Patience",
  "Tinman",
  "Nanu",
  "Dauntless",
  "Interruption",
  "Purify",
  "Sequence",
  "Raccoon",
  "Adaptation",
] as const;
export type CombatLesson = (typeof CombatLessons)[number];

export type LessonMove =
  | "basicAttack"
  | "move"
  | "replacementTechnique"
  | "defensiveStance"
  | "offensiveStance"
  | "clear"
  | "cleanse"
  | "basicHeal"
  | "wait"
  | "field"
  | "tonic"
  | "wave"
  | "expose"
  | "renew"
  | "bind"
  | "ward"
  | "flash"
  | "pierce"
  | "ember"
  | "feast"
  | "mirror"
  | "siphon"
  | "wound"
  | "drain"
  | "seal"
  | "guard"
  | "strike";

export interface LessonPlan {
  chapter: "Genin" | "Chunin" | "Jonin";
  title: string;
  goal: string;
  tip: string;
  /** Guidance for attempts where the closing tip assumes a demonstration already happened. */
  practiceTip?: string;
  steps: readonly LessonStep[];
  challenge?: string;
  choices?: readonly LessonMove[];
  rounds: number;
  /** The finishing strike must land during the stance, optionally while the rival is exposed. */
  stanceFinish?: "boost" | "overlap";
  replayApproach?: boolean;
  second?: boolean;
  /** Starting health measured in unmodified basic hits from the sparring partner. */
  startingHealthInHits?: number;
  distance?: number;
  /** A spar continues to a knockout. Drills stop on a demonstrated interaction. */
  knockout?: boolean;
}

type LessonStep = [move: LessonMove, explanation: string];

const genin = (
  title: string,
  goal: string,
  tip: string,
  steps: LessonStep[],
  options: Partial<LessonPlan> = {},
): LessonPlan => ({
  title,
  goal,
  tip,
  steps,
  chapter: "Genin",
  rounds: 4,
  ...options,
});
const puzzle = (
  title: string,
  goal: string,
  tip: string,
  challenge: string,
  steps: LessonStep[],
  choices: LessonMove[],
  options: Partial<LessonPlan> = {},
): LessonPlan => ({
  title,
  goal,
  tip,
  steps,
  challenge,
  choices,
  chapter: "Chunin",
  rounds: 3,
  ...options,
});

/** Ordered demonstrations for beginners and independent tactics checks for advanced players. */
export const curriculum: Record<CombatLesson, LessonPlan> = {
  "First Spar": genin(
    "Your First Spar",
    "Move into range, strike, defend and defeat your sparring partner.",
    "Watch the AP bar reset after your opponent answers. History records the damage and effects.",
    [
      [
        "move",
        "You win by knocking me out. Basic Attack only reaches a neighboring hex. Move one step toward me and watch the action points (AP) you spend.",
      ],
      [
        "basicAttack",
        "Now we’re neighbors. Look at my red health bar before you strike. Your green stamina bar pays for this hit along with AP.",
      ],
      [
        "defensiveStance",
        "I’m still standing, and your strike needs time to recover. While you have AP left, prepare for my reply. A stance targets your own fighter.",
      ],
      [
        "wait",
        "End Turn gives me a chance to act. Watch your red bar when I hit you, then check whether your AP and Basic Attack are ready again.",
      ],
      [
        "basicAttack",
        "Your AP refilled and your strike is ready again. Compare my remaining health with the damage from your first hit. One more should finish our spar.",
      ],
    ],
    { distance: 2, knockout: true },
  ),
  Crossing: genin(
    "Over the Barrier",
    "Jump past the barrier, move one more tile and strike.",
    "Replacement Technique crosses several tiles. Save AP for a short move and an adjacent strike.",
    [
      [
        "replacementTechnique",
        "The barricade blocks a direct walk. Replacement Technique can land beyond it. Aim for open ground close to me so you have AP left to attack.",
      ],
      [
        "move",
        "You cleared the wood, but there’s still a gap. A regular move is enough now. Land next to me so your short-range strike can reach.",
      ],
      [
        "basicAttack",
        "That last step put me within reach. Check that you have enough AP for a strike. Land it to finish this movement drill.",
      ],
    ],
    { distance: 7 },
  ),
  Ground: genin(
    "Hold the Ground",
    "Cast Cinder Field on the occupied tile, then strike.",
    "Ground effects stay on a tile. A fighter can escape by moving. A residual effect on a fighter follows them.",
    [
      [
        "field",
        "Cinder Field sets a hex on fire. Aim under my feet so it hurts me immediately. An empty hex would burn without hitting anyone.",
      ],
      [
        "basicAttack",
        "See the lava under me? The fire belongs to that hex. I could escape by moving, so hit me while I’m still standing in it.",
      ],
    ],
  ),
  Initiative: genin(
    "The Second Move",
    "Let the faster rival act, then defend and counterattack.",
    "Acting first lets you set the pace. Acting second lets you see what needs a response.",
    [
      [
        "defensiveStance",
        "I went first. Check your red health bar. Another hit like that will knock you out, and one strike won’t finish me. Prepare to survive my next hit.",
      ],
      [
        "wait",
        "Your guard is ready for next round. End your turn so it activates before my next hit. Compare my two hits on the action timeline.",
      ],
      [
        "basicAttack",
        "You survived my second hit. Guard cut just enough damage to buy you this turn. Land a counter to finish the drill, even though I still have health.",
      ],
    ],
    // Survive a full hit and a guarded one, but not two full hits.
    { second: true, startingHealthInHits: 1.92 },
  ),
  Supplies: genin(
    "One Tonic Left",
    "Spend your only tonic, then use Chakra Wave and a basic strike.",
    "Compare AP with the blue chakra and green stamina bars. The tonic is consumed. Wave costs chakra and has a cooldown. A basic attack uses stamina.",
    [
      [
        "tonic",
        "I’m two hexes away, but I can move and hit you in one turn. Your red bar is too low to survive that. Your single tonic restores health right away.",
      ],
      [
        "wave",
        "Your health rose and the tonic is gone. Basic Attack can’t reach me yet. Spend your last blue chakra on a ranged hit with Chakra Wave.",
      ],
      [
        "wait",
        "Your chakra is empty. Save your stamina and let me spend AP coming to you. Watch how much health the tonic leaves you after my hit.",
      ],
      [
        "basicAttack",
        "You survived, and I’m next to you now. The turn restored AP but your chakra is empty. Basic Attack uses green stamina instead. Finish the fight.",
      ],
    ],
    { startingHealthInHits: 0.7, knockout: true, distance: 2 },
  ),
  Timing: genin(
    "A Turn Ahead",
    "Take Offensive Stance, end the turn and attack after it activates.",
    "Check the stance in History. Its bonus takes effect next turn. Spending the remaining AP now would miss that timing.",
    [
      [
        "offensiveStance",
        "The goal is to land one boosted hit. Offensive Stance takes a round to prepare, so start it before you need the extra damage.",
      ],
      [
        "wait",
        "See “next round” beside your boost? A strike now would use up your attack before the bonus arrives. Give the stance time to activate.",
      ],
      [
        "basicAttack",
        "The boost is active now. Hit me while it lasts. In a real fight, prepare your stance one turn before your strongest attack.",
      ],
    ],
    { stanceFinish: "boost" },
  ),
  Layering: genin(
    "After the Clear",
    "Let the rival clear your opening buff. Expose their defense and rebuild your stance before striking.",
    "The rival clears on odd rounds. Apply your stance after the wipe so it can improve your next strike.",
    [
      [
        "wait",
        "You already have an attack boost. I use Clear on odd rounds to strip away your bonuses. Let me act once and watch what disappears.",
      ],
      [
        "expose",
        "Your opening bonus is gone. Expose puts a weakness on me, so clearing benefits from you won’t remove it.",
      ],
      [
        "offensiveStance",
        "I’m exposed. Now build a boost on yourself. My next reply won’t clear it, so both effects can help the same hit.",
      ],
      [
        "wait",
        "Expose is already on me, but your stance is still preparing. Give it a round to catch up.",
      ],
      [
        "basicAttack",
        "Check both rows. Your boost increases what you deal and Exposed increases what I take. Strike before I clear your boost again.",
      ],
    ],
    { stanceFinish: "overlap" },
  ),
  Offense: genin(
    "Make Every Hit Count",
    "Expose the target, take Offensive Stance and land the finishing blow by round two.",
    "Damage increases matter most before a strong hit. Combine a vulnerability on the target with your own bonus.",
    [
      [
        "expose",
        "You have two rounds to knock me out. A regular strike falls short. First make me take more damage by putting Expose on me.",
      ],
      [
        "offensiveStance",
        "My defense is open. Add a second advantage on your side with Offensive Stance so both bonuses apply to your finishing hit.",
      ],
      [
        "wait",
        "Wait for your stance. Even a knockout won’t count until both effects are active. Choose End Turn.",
      ],
      [
        "basicAttack",
        "This is your last round. Look for Attack boost on you and Exposed on me. Use the overlap to finish with one strike.",
      ],
    ],
    { rounds: 2, knockout: true, stanceFinish: "overlap" },
  ),
  Defense: genin(
    "Enough Armor",
    "Clear the rival's damage increase, take Defensive Stance and survive to counter.",
    "Stacking reductions leaves less damage for the next layer to reduce. Strip the biggest threat and save AP for your reply.",
    [
      [
        "clear",
        "My attack boost makes each hit harder. Use Clear on me to take it away.",
      ],
      [
        "defensiveStance",
        "The boost is gone. Take Defensive Stance on yourself. Your guard starts next round.",
      ],
      [
        "wait",
        "End your turn. Watch my punch land without the boost, then check your guard.",
      ],
      [
        "basicAttack",
        "You took a smaller hit and still have a turn to answer. Strike back. Against a large boost, removing it can save more health than adding armor.",
      ],
    ],
    { choices: ["guard"] },
  ),
  Recovery: genin(
    "Room to Breathe",
    "Heal now, apply regeneration and move away before the reply.",
    "Immediate healing keeps you alive through the next blow. Regeneration needs time. Retreat to make the rival spend AP closing the gap.",
    [
      [
        "basicHeal",
        "One hit could knock you out. Regeneration takes time, so restore health immediately with Basic Heal before planning your retreat.",
      ],
      [
        "renew",
        "Use Regeneration on yourself even if your health bar is full. It can heal you after my next hit.",
      ],
      [
        "move",
        "Now step out of reach. If I want to hit you, I’ll have to spend AP moving first.",
      ],
      [
        "wait",
        "Choose End Turn. Watch how much AP I spend closing the gap. Check your health after my hit, then again after your counter.",
      ],
      [
        "wave",
        "You survived my attack. Chakra Wave reaches several hexes, so you can counter from here without paying for another move.",
      ],
    ],
    { startingHealthInHits: 0.7 },
  ),
  Control: genin(
    "Steal a Turn",
    "Stun the rival, end your turn and follow with a strike.",
    "Bind reduces the next turn's AP. Watch the timeline for the skipped attack. Prevention can stop a stun.",
    [
      [
        "bind",
        "I’m close enough to hit you. Bind takes away my action points. Use it on me and watch whose turn comes next.",
      ],
      [
        "wait",
        "The stun is on me. End your turn to test it. If I have no AP to spend, I can’t attack before you act again.",
      ],
      [
        "basicAttack",
        "You got the next turn without taking a hit. Strike now, before I get another chance to act.",
      ],
    ],
  ),
  Removal: genin(
    "Whose Effect Is It?",
    "Cleanse your damage penalty and clear the rival's defense, then strike.",
    "Cleanse removes eligible negative effects on you. Clear removes eligible positive effects on your opponent. Each costs most of a turn.",
    [
      [
        "cleanse",
        "Two effects weaken your hit. Weakened is on you, so start with Cleanse on yourself. Watch which effect disappears.",
      ],
      [
        "wait",
        "Your penalty is gone, but my Guard remains. You need more AP to remove it. End your turn to refill the bar.",
      ],
      [
        "clear",
        "Guard benefits me. Aim Clear at me to remove it. Cleanse can only remove a penalty on your side.",
      ],
      [
        "basicAttack",
        "Both obstacles are gone. Use the AP you saved to land a full-strength strike before I can defend again.",
      ],
    ],
  ),
  Prevention: genin(
    "An Opening in the Ward",
    "Use Immunity to block Buff Prevent, then take a stance and strike.",
    "The rival has Stun Prevent. Your ward blocks Buff Prevent specifically. Choose a boost instead of trying to stun.",
    [
      [
        "ward",
        "My Stun Prevent stops Bind. Build up your own attack instead. Immunity will block the Buff Prevent effect in this exercise.",
      ],
      [
        "offensiveStance",
        "Your ward kept Buff Prevent off you. Try adding Offensive Stance now. My protection against stuns can’t stop a boost on you.",
      ],
      [
        "wait",
        "Give the stance a round to activate. Notice how each protection names the particular effect it blocks.",
      ],
      [
        "basicAttack",
        "Your boost is active despite my stun protection. Attack directly to finish the drill.",
      ],
    ],
    { choices: ["bind"], stanceFinish: "boost" },
  ),
  Instant: genin(
    "In the Same Turn",
    "Use Flash Focus and strike before ending this turn.",
    "Flash Focus grants instant damage increase. A normal stance takes effect later. Order matters when only one turn remains.",
    [
      [
        "flash",
        "You only have this turn. A stance would start too late. Choose Flash Focus for a boost that starts as soon as you cast it.",
      ],
      [
        "basicAttack",
        "The boost is active already. Strike now. Ending your turn would waste the only chance to use it.",
      ],
    ],
    { rounds: 1, choices: ["offensiveStance"] },
  ),
  Pierce: genin(
    "Through the Guard",
    "Test a basic strike against damage reduction, then use Pierce.",
    "Compare both hits in History. Pierce bypasses damage reduction. It still needs a valid target and does not erase defensive effects.",
    [
      [
        "basicAttack",
        "Guard is on me. Try a regular hit first and watch how little my red bar moves. You’ll use that hit as a comparison.",
      ],
      [
        "pierce",
        "Guard is still there. Pierce goes through it for this hit. Afterward, compare the damage from both hits in History.",
      ],
    ],
    {
      practiceTip:
        "Land Basic Attack first, then Pierce. Pierce bypasses damage reduction for its own hit and leaves Guard in place.",
    },
  ),
  Conversion: genin(
    "Turn Damage into Sustain",
    "Apply Feast, then use Ember Fang on the rival.",
    "Lifesteal heals from damage dealt. Consume converts eligible direct damage into a shield. Vamp heals from this cast. Afterburn adds damage based on incoming damage.",
    [
      [
        "feast",
        "You’re injured. Feast prepares two ways to recover from your next hit. Lifesteal restores health and Consume builds a shield. Cast it on yourself first.",
      ],
      [
        "ember",
        "Now hit me with Ember Fang. Watch your red bar as you deal damage. The skill heals on contact and your Feast rewards the same hit.",
      ],
    ],
    { startingHealthInHits: 1.55 },
  ),
  Counters: genin(
    "Return the Pressure",
    "Prepare Siphon and Mirror Guard. Take the reply and counter.",
    "Siphon builds a shield after damage. Absorb converts damage to pools. Reflect returns damage to the attacker. Recoil hurts the attacker using the risky strike.",
    [
      [
        "siphon",
        "Let my attack help protect you. Siphon turns part of the damage you take into a shield for the next hit.",
      ],
      [
        "mirror",
        "Add Mirror Guard before I strike. Reflect will hurt me on my own turn, while Absorb returns some of the impact to your resource bars.",
      ],
      [
        "wait",
        "Stay beside me and choose End Turn. Watch both red bars. If my health falls during my own attack, that’s your Reflect at work.",
      ],
      [
        "strike",
        "Now try Reckless Strike. Watch your own health when you attack. This time you pay for your own move through recoil.",
      ],
    ],
  ),
  Attrition: genin(
    "Damage That Lingers",
    "Place a field under the rival, drain their pools and inflict a wound.",
    "Static damage uses a set amount. Drain ticks against pools. A wound scales with damage dealt. Residual damage follows a target while the field stays put.",
    [
      [
        "field",
        "Start with damage tied to a place. Cast Cinder Field under me and look for the burning hex.",
      ],
      [
        "drain",
        "The fire stays on the ground. Now put Pool Drain on me. It wears down resources even if I leave the burning hex.",
      ],
      [
        "wound",
        "Look at the Tile and Lemu rows. Open Wound adds lingering damage to me based on your hit. Moving can escape the fire but won’t shake off the wound.",
      ],
    ],
  ),
  Patience: genin(
    "Look Before You Strike",
    "Read the rival's counter effects. Clear Reflect before attacking.",
    "An attack into Reflect can cost more health than it removes. Spending AP to clear the counter first is safer.",
    [
      [
        "clear",
        "Your health is low. My Reflect sends part of your damage back to you. Take it off me before risking an attack.",
      ],
      [
        "basicAttack",
        "Reflect is gone. Watch your red bar on your next hit. The attack itself won’t cost you any health.",
      ],
    ],
    {
      startingHealthInHits: 1.55,
      practiceTip:
        "Reflect sends part of your own damage back to you. Use Clear on Lemu before attacking.",
    },
  ),
  Tinman: puzzle(
    "Tinman Defense Drill",
    "Break through Lemu's defense and defeat her.",
    "Clear strips a benefit from Lemu. Cleanse removes a penalty from you.",
    "I started with very little health and a Guard that stops almost an entire hit. Check the effects still in play. Can you finish the fight?",
    [
      [
        "clear",
        "My health is low, yet Guard stops most of each hit. Remove a benefit from me. Cleansing yourself would leave my armor intact.",
      ],
      [
        "basicAttack",
        "My protection is gone. Move next to me if needed, then test how much damage a normal strike can do.",
      ],
    ],
    ["cleanse", "defensiveStance"],
    { replayApproach: true, knockout: true },
  ),
  Nanu: puzzle(
    "Nanu Recovery Drill",
    "Stop Lemu's healing before landing two strikes.",
    "Set Heal Prevent and end the turn. Strike in rounds two and three while the seal blocks recovery.",
    "It takes two hits to beat me. I heal on my turn. How can you make your first hit stick until the second one is ready?",
    [
      [
        "seal",
        "I can heal between hits. Put Heal Prevent on me first so the damage from your opening strike will stick.",
      ],
      [
        "wait",
        "Let the seal take effect before your first strike. You’ll need a separate turn for each hit.",
      ],
      [
        "basicAttack",
        "Strike now and remember where my health bar stops. I’ll try to heal when you hand back the turn.",
      ],
      [
        "wait",
        "Let me try to recover. Check my health after I act to see whether the seal protected your progress.",
      ],
      [
        "basicAttack",
        "Your first hit still counts. Your strike is ready again, so finish the fight before I can recover.",
      ],
    ],
    ["clear", "bind"],
    { replayApproach: true, knockout: true },
  ),
  Dauntless: puzzle(
    "Dauntless Mirror Drill",
    "Remove Reflect and Absorb. Finish with a safe strike, avoiding recoil.",
    "Clear the counter effects first. Reckless Strike carries recoil even after the mirror is gone.",
    "I started with Reflect and Absorb. Check the effects still on us both. Can you finish with a plain punch that adds no recoil of its own?",
    [
      [
        "clear",
        "Reflect punishes a hit and Absorb rewards me for taking it. Remove both benefits before you attack.",
      ],
      [
        "basicAttack",
        "My mirror is gone. Close the gap if needed and use Basic Attack. It adds no recoil, but check for any left over from Reckless Strike.",
      ],
    ],
    ["strike", "pierce", "cleanse"],
    {
      replayApproach: true,
      practiceTip:
        "Check for Reflect and Absorb before you punch. Reckless Strike adds its own recoil, even without the mirror.",
    },
  ),
  Interruption: puzzle(
    "Wait Out the Guard",
    "Stun the rival after Stun Prevent expires, then punish the opening.",
    "Defend through the protected turn. Bind after prevention wears off.",
    "I started with Stun Prevent. Can you set up your defense, then land a punch I can’t answer?",
    [
      [
        "defensiveStance",
        "Check my Stun Prevent. Bind won’t work while it’s active. Use Defensive Stance to set up Guard for next round.",
      ],
      [
        "wait",
        "End your turn. I can still hit at full strength before your Guard takes effect. Check my protection when you get the turn back.",
      ],
      [
        "bind",
        "My protection is gone. Bind can now take my next turn away. Target me while the opening lasts.",
      ],
      [
        "basicAttack",
        "You’ve earned time to attack. Land your strike before I can act again.",
      ],
    ],
    ["clear", "wave"],
  ),
  Purify: puzzle(
    "A Narrow Window",
    "Remove your weakness before the second volley. Restore health and counter.",
    "Cleanse yourself first. A tonic is fast enough to fit alongside it.",
    "Your damage is reduced and your health is low. Remove the penalty, recover and hit me at range. Consider how much AP each heal leaves.",
    [
      [
        "cleanse",
        "Your attacks are weakened and you’re hurt. Fix the penalty on yourself first. Watch how much AP you have left for healing.",
      ],
      [
        "tonic",
        "You need AP for both healing and an attack. Your single-use tonic leaves more room for a counter than Basic Heal.",
      ],
      [
        "wave",
        "You’ve recovered and the penalty is gone. Spend your remaining AP on Chakra Wave before I get another attack.",
      ],
    ],
    ["clear", "basicHeal"],
    { startingHealthInHits: 1.55, rounds: 2 },
  ),
  Sequence: puzzle(
    "Order of Operations",
    "Break the guard and deliver an instantly boosted attack in one turn.",
    "Clear, Flash Focus and a basic strike use the entire AP budget. Avoid the delayed stance.",
    "One turn, three jobs. Strip my guard, boost your damage and land a hit. Which boost will actually be working when you strike?",
    [
      [
        "clear",
        "You have one turn to remove my guard, power up and strike. Strip the benefit from me before spending any AP on a boost.",
      ],
      [
        "flash",
        "Look at your remaining AP. You need a boost that works immediately and leaves enough for a strike. A stance would start too late.",
      ],
      [
        "basicAttack",
        "Your boost is live and my Guard is gone. Use the last of your AP to land the hit this turn.",
      ],
    ],
    ["offensiveStance", "wave"],
    { rounds: 1 },
  ),
  Raccoon: puzzle(
    "Raccoon Feint Drill",
    "Survive the opener, deny recovery and counter the exposed rival.",
    "Lemu attacks first, heals on round two and raises a guard on round three. Heal before the first exchange ends and deny the recovery.",
    "I attack first, try to heal on round two and guard on round three. Recover from the opener, deny my heal and hit me before my guard goes up.",
    [
      [
        "tonic",
        "I struck first and another hit could finish you. Restore health now so you’ll be standing when I try to heal.",
      ],
      [
        "seal",
        "You have enough health for the reply. My next trick is recovery. Seal it now, before you give up your turn.",
      ],
      [
        "wait",
        "Watch my attempted recovery. You want time for the seal to work, but you need to attack before my guard goes up.",
      ],
      [
        "wave",
        "This is your opening before the guard. Use Chakra Wave to land your counter while recovery is blocked.",
      ],
    ],
    ["clear", "bind", "defensiveStance"],
    { chapter: "Jonin", startingHealthInHits: 1.55, second: true },
  ),
  Adaptation: puzzle(
    "The Final Examination",
    "Cross the gap, survive the return hit and strip the late guard before finishing.",
    "Use Replacement Technique to close. Defend while the rival changes tactics. Clear the new guard, then close with a basic strike.",
    "Reach me in one leap and prepare your defense. I change mine when I attack. Can you remove it and finish with an ordinary punch?",
    [
      [
        "replacementTechnique",
        "You need to cross several tiles and still have AP to defend. Use Replacement Technique to land next to me.",
      ],
      [
        "defensiveStance",
        "You’re in reach now, and so am I. Use Defensive Stance now. Your Guard starts next round, so expect this hit at full strength. Save Clear for my defense.",
      ],
      [
        "wait",
        "Let me act. Watch my effects as I attack. Your next choice depends on the protection I put up.",
      ],
      [
        "clear",
        "I gained Guard during the exchange. Now Clear has a target. Strip it from me before you spend AP on damage.",
      ],
      [
        "basicAttack",
        "You waited for my defense and removed it. Land a normal hit to finish the exam.",
      ],
    ],
    ["pierce", "wave", "cleanse"],
    { chapter: "Jonin", distance: 6 },
  ),
};

/** What the player demonstrated, shown at claim time without giving away a puzzle during play. */
export const lessonRecaps: Record<CombatLesson, string> = {
  "First Spar":
    "You moved into range, struck and prepared for the reply. Ending your turn refreshed your AP for the finishing blow.",
  Crossing:
    "Replacement Technique got you past the barrier. A short move closed the last gap and left enough AP to attack.",
  Ground:
    "You placed Cinder Field under your rival. The field stays on that tile, so moving away lets a fighter escape its damage.",
  Initiative:
    "Lemu hit you twice. The first hit showed how hard she strikes. Guard reduced the second hit just enough to let you counter.",
  Supplies:
    "The tonic kept you alive when Lemu closed the gap. Chakra Wave spent your last chakra at range. Once she was beside you, stamina was enough to finish the fight.",
  Timing:
    "You waited for Offensive Stance to activate. Your next strike benefited from the damage bonus.",
  Layering:
    "You let the rival clear your opening buff before rebuilding it. That kept your next attack inside the window between clears.",
  Offense:
    "Expose made your rival more vulnerable. Offensive Stance boosted the hit that took advantage of that opening.",
  Defense:
    "You stripped your rival’s damage boost before taking a defensive stance. Removing a large threat can save more health than stacking another defense.",
  Recovery:
    "Healing gave you room to retreat. Regeneration can restore health while you counter with Chakra Wave.",
  Control:
    "Bind took away your rival’s AP. That gave you an opening to attack without taking an immediate hit in return.",
  Removal:
    "Cleanse removed the penalty on you. Clear stripped the defense from your rival. The right choice depends on who carries the effect.",
  Prevention:
    "Immunity blocked Buff Prevent so your stance could work. Your rival’s Stun Prevent still protected them against Bind.",
  Instant:
    "Flash Focus took effect immediately. Using it before your strike let you benefit from the bonus in the same turn.",
  Pierce:
    "Guard softened your Basic Attack. Pierce bypassed the reduction and left Guard in place.",
  Conversion:
    "Feast let your damage restore health and build a shield. Ember Fang added healing on the hit and afterburn on the target.",
  Counters:
    "The incoming hit triggered Siphon, Absorb and Reflect. Reckless Strike showed the separate cost of recoil on your own attack.",
  Attrition:
    "The fire stayed on the tile. Pool Drain affected all three of Lemu’s pools. In a longer fight, the wound would keep hurting her even if she moved.",
  Patience:
    "You removed Reflect before striking. That kept your own attack from costing you health.",
  Tinman:
    "Clear stripped Lemu’s defense and opened the way for your finishing blow. Cleanse would only have helped your own fighter.",
  Nanu: "You gave Heal Prevent time to take effect. Blocking recovery between your two strikes kept Lemu from undoing the first hit.",
  Dauntless:
    "You stripped Reflect and Absorb. Basic Attack adds no recoil of its own, though earlier recoil can still hurt you.",
  Interruption:
    "You used Bind once Stun Prevent was gone. That took away Lemu’s AP and gave you an opening to strike.",
  Purify:
    "You cleansed the damage penalty and used the tonic. Its low AP cost left enough time to counter with Chakra Wave.",
  Sequence:
    "You broke the guard, activated Flash Focus and struck in one turn. A delayed stance would have missed the opening.",
  Raccoon:
    "The tonic helped you survive the opening exchange. Heal Prevent blocked Lemu’s recovery before your counterattack.",
  Adaptation:
    "You closed the gap in one leap, took Defensive Stance and saved Clear for the new guard. Timing each counter left an opening for your last strike.",
};
