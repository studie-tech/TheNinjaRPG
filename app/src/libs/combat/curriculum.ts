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
  steps: readonly LessonMove[];
  choices?: readonly LessonMove[];
  rounds: number;
  opponent?: string;
  second?: boolean;
  injured?: boolean;
  distance?: number;
  /** A spar continues to a knockout. Drills stop on a demonstrated interaction. */
  knockout?: boolean;
}

const genin = (
  title: string,
  goal: string,
  tip: string,
  steps: LessonMove[],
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
  steps: LessonMove[],
  choices: LessonMove[],
  options: Partial<LessonPlan> = {},
): LessonPlan => ({
  title,
  goal,
  tip,
  steps,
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
    ["move", "basicAttack", "defensiveStance", "wait", "basicAttack"],
    { distance: 2, knockout: true },
  ),
  Crossing: genin(
    "Over the Barrier",
    "Jump past the barrier, move one more tile and strike.",
    "Replacement Technique crosses several tiles. Save AP for a short move and an adjacent strike.",
    ["replacementTechnique", "move", "basicAttack"],
    { distance: 7 },
  ),
  Ground: genin(
    "Hold the Ground",
    "Cast Cinder Field on the occupied tile, then strike.",
    "Ground effects stay on a tile. A fighter can escape by moving. A residual effect on a fighter follows them.",
    ["field", "basicAttack"],
  ),
  Initiative: genin(
    "The Second Move",
    "Let the faster rival act, then defend and counterattack.",
    "Acting first lets you set the pace. Acting second lets you see what needs a response.",
    ["defensiveStance", "basicAttack"],
    { second: true },
  ),
  Supplies: genin(
    "One Tonic Left",
    "Spend your only tonic, then use Chakra Wave and a basic strike.",
    "Compare AP with the blue chakra and green stamina bars. The tonic is consumed. Wave costs chakra and has a cooldown. A basic attack uses stamina.",
    ["tonic", "wave", "basicAttack"],
    { injured: true },
  ),
  Timing: genin(
    "A Turn Ahead",
    "Take Offensive Stance, end the turn and attack after it activates.",
    "Check the stance in History. Its bonus takes effect next turn. Spending the remaining AP now would miss that timing.",
    ["offensiveStance", "wait", "basicAttack"],
  ),
  Layering: genin(
    "After the Clear",
    "Let the rival clear your opening buff. Expose their defense and rebuild your stance before striking.",
    "The rival clears on odd rounds. Apply your stance after the wipe so it can improve your next strike.",
    ["wait", "expose", "offensiveStance", "wait", "basicAttack"],
  ),
  Offense: genin(
    "Make Every Hit Count",
    "Expose the target, take Offensive Stance and land the finishing blow by round two.",
    "Damage increases matter most before a strong hit. Combine a vulnerability on the target with your own bonus.",
    ["expose", "offensiveStance", "wait", "basicAttack"],
    { rounds: 2, knockout: true },
  ),
  Defense: genin(
    "Enough Armor",
    "Clear the rival's damage increase, take Defensive Stance and survive to counter.",
    "Stacking reductions leaves less damage for the next layer to reduce. Strip the biggest threat and save AP for your reply.",
    ["clear", "defensiveStance", "wait", "basicAttack"],
    { choices: ["guard"] },
  ),
  Recovery: genin(
    "Room to Breathe",
    "Heal now, apply regeneration and move away before the reply.",
    "Immediate healing keeps you alive through the next blow. Regeneration needs time. Retreat to make the rival spend AP closing the gap.",
    ["basicHeal", "renew", "move", "wait", "wave"],
    { injured: true },
  ),
  Control: genin(
    "Steal a Turn",
    "Stun the rival, end your turn and follow with a strike.",
    "Bind reduces the next turn's AP. Watch the timeline for the skipped attack. Prevention can stop a stun.",
    ["bind", "wait", "basicAttack"],
  ),
  Removal: genin(
    "Whose Effect Is It?",
    "Cleanse your damage penalty and clear the rival's defense, then strike.",
    "Cleanse removes eligible negative effects on you. Clear removes eligible positive effects on your opponent. Each costs most of a turn.",
    ["cleanse", "wait", "clear", "basicAttack"],
  ),
  Prevention: genin(
    "An Opening in the Ward",
    "Use Immunity to block Buff Prevent, then take a stance and strike.",
    "The rival has Stun Prevent. Your ward blocks Buff Prevent specifically. Choose a boost instead of trying to stun.",
    ["ward", "offensiveStance", "wait", "basicAttack"],
    { choices: ["bind"] },
  ),
  Instant: genin(
    "In the Same Turn",
    "Use Flash Focus and strike before ending this turn.",
    "Flash Focus grants instant damage increase. A normal stance takes effect later. Order matters when only one turn remains.",
    ["flash", "basicAttack"],
    { rounds: 1, choices: ["offensiveStance"] },
  ),
  Pierce: genin(
    "Through the Guard",
    "Test a basic strike against damage reduction, then use Pierce.",
    "Compare both hits in History. Pierce bypasses damage reduction. It still needs a valid target and does not erase defensive effects.",
    ["basicAttack", "pierce"],
  ),
  Conversion: genin(
    "Turn Damage into Sustain",
    "Apply Feast, then use Ember Fang on the rival.",
    "Lifesteal heals from damage dealt. Consume converts eligible direct damage into a shield. Vamp heals from this cast. Afterburn adds damage based on incoming damage.",
    ["feast", "ember"],
    { injured: true },
  ),
  Counters: genin(
    "Return the Pressure",
    "Prepare Siphon and Mirror Guard. Take the reply and counter.",
    "Siphon builds a shield after damage. Absorb converts damage to pools. Reflect returns damage to the attacker. Recoil hurts the attacker using the risky strike.",
    ["siphon", "mirror", "wait", "strike"],
  ),
  Attrition: genin(
    "Damage That Lingers",
    "Place a field under the rival, drain their pools and inflict a wound.",
    "Static damage uses a set amount. Drain ticks against pools. A wound scales with damage dealt. Residual damage follows a target while the field stays put.",
    ["field", "drain", "wound"],
  ),
  Patience: genin(
    "Look Before You Strike",
    "Read the rival's counter effects. Clear Reflect before attacking.",
    "An attack into Reflect can cost more health than it removes. Spending AP to clear the counter first is safer.",
    ["clear", "basicAttack"],
    { injured: true },
  ),
  Tinman: puzzle(
    "Breaking Tinman's Defense",
    "Remove Tinman's defense and defeat him.",
    "Clear strips a benefit from Tinman. Cleanse removes a penalty from you.",
    ["clear", "basicAttack"],
    ["cleanse", "defensiveStance"],
    { opponent: "Tinman", knockout: true },
  ),
  Nanu: puzzle(
    "Nanu's Second Wind",
    "Stop Nanu's healing before landing two strikes.",
    "Set Heal Prevent and end the turn. Strike in rounds two and three while the seal blocks recovery.",
    ["seal", "wait", "basicAttack", "wait", "basicAttack"],
    ["clear", "bind"],
    { opponent: "Nanu", knockout: true },
  ),
  Dauntless: puzzle(
    "Dauntless and the Mirror",
    "Remove Reflect and Absorb. Finish with a safe strike, avoiding recoil.",
    "Clear the counter effects first. Reckless Strike carries recoil even after the mirror is gone.",
    ["clear", "basicAttack"],
    ["strike", "pierce", "cleanse"],
    { opponent: "Dauntless" },
  ),
  Interruption: puzzle(
    "Wait Out the Guard",
    "Stun the rival after Stun Prevent expires, then punish the opening.",
    "Defend through the protected turn. Bind after prevention wears off.",
    ["defensiveStance", "wait", "bind", "basicAttack"],
    ["clear", "wave"],
  ),
  Purify: puzzle(
    "A Narrow Window",
    "Remove your weakness before the second volley. Restore health and counter.",
    "Cleanse yourself first. A tonic is fast enough to fit alongside it.",
    ["cleanse", "tonic", "wave"],
    ["clear", "basicHeal"],
    { injured: true, rounds: 2 },
  ),
  Sequence: puzzle(
    "Order of Operations",
    "Break the guard and deliver an instantly boosted attack in one turn.",
    "Clear, Flash Focus and a basic strike use the entire AP budget. Avoid the delayed stance.",
    ["clear", "flash", "basicAttack"],
    ["offensiveStance", "wave"],
    { rounds: 1 },
  ),
  Raccoon: puzzle(
    "Raccoon's Feint",
    "Survive the opener, deny recovery and counter the exposed rival.",
    "Raccoon attacks first, heals on round two and raises a guard on round three. Heal before the first exchange ends and deny the recovery.",
    ["tonic", "seal", "wait", "wave"],
    ["clear", "bind", "defensiveStance"],
    { chapter: "Jonin", opponent: "Raccoon", injured: true, second: true },
  ),
  Adaptation: puzzle(
    "The Final Examination",
    "Cross the gap, survive the return hit and strip the late guard before finishing.",
    "Use Replacement Technique to close. Defend while the rival changes tactics. Clear the new guard, then close with a basic strike.",
    ["replacementTechnique", "defensiveStance", "wait", "clear", "basicAttack"],
    ["pierce", "wave", "cleanse"],
    { chapter: "Jonin", opponent: "Raccoon", distance: 6 },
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
    "Your rival moved first. Seeing their opening attack gave you a chance to prepare your defense before striking back.",
  Supplies:
    "The tonic was a single use. Chakra Wave spent chakra and went on cooldown, while Basic Attack drew on stamina.",
  Timing:
    "You waited for Offensive Stance to activate. Your next strike benefited from the damage bonus.",
  Layering:
    "You let the rival clear your opening buff before rebuilding it. That kept your next attack inside the window between clears.",
  Offense:
    "Expose made your rival more vulnerable. Offensive Stance boosted the hit that took advantage of that opening.",
  Defense:
    "You stripped your rival’s damage boost before taking a defensive stance. Removing a large threat can save more health than stacking another defense.",
  Recovery:
    "Healing gave you room to retreat. Regeneration kept working while your rival spent AP catching up.",
  Control:
    "Bind took away your rival’s AP. That gave you an opening to attack without taking an immediate hit in return.",
  Removal:
    "Cleanse removed the penalty on you. Clear stripped the defense from your rival. The right choice depends on who carries the effect.",
  Prevention:
    "Immunity blocked Buff Prevent so your stance could work. Your rival’s Stun Prevent still protected them against Bind.",
  Instant:
    "Flash Focus took effect immediately. Using it before your strike let you benefit from the bonus in the same turn.",
  Pierce:
    "Your first hit met heavy damage reduction. Pierce bypassed that reduction while leaving the guard in place.",
  Conversion:
    "Feast let your damage restore health and build a shield. Ember Fang added healing on the hit and afterburn on the target.",
  Counters:
    "The incoming hit triggered Siphon, Absorb and Reflect. Reckless Strike showed the separate cost of recoil on your own attack.",
  Attrition:
    "The field stayed on the tile. Drain affected your rival’s pools, and the wound carried damage from the hit into later rounds.",
  Patience:
    "You removed Reflect before striking. That kept your own attack from costing you health.",
  Tinman:
    "Clear stripped Tinman’s defense and opened the way for your finishing blow. Cleanse would only have helped your own fighter.",
  Nanu: "You gave Heal Prevent time to take effect. Blocking recovery between your two strikes kept Nanu from undoing the first hit.",
  Dauntless:
    "You stripped Reflect and Absorb, then used a basic strike to avoid paying the recoil cost of Reckless Strike.",
  Interruption:
    "You waited for Stun Prevent to expire. That let Bind take away your rival’s AP when it mattered.",
  Purify:
    "You cleansed the damage penalty and used the tonic. Its low AP cost left enough time to counter with Chakra Wave.",
  Sequence:
    "You broke the guard, activated Flash Focus and struck in one turn. A delayed stance would have missed the opening.",
  Raccoon:
    "The tonic helped you survive the opening exchange. Heal Prevent blocked Raccoon’s recovery before your counterattack.",
  Adaptation:
    "You closed the gap, defended against the reply and saved Clear for the new guard. Timing each counter left an opening for your last strike.",
};
