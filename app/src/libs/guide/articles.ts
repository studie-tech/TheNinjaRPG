import type { GuideCategory } from "@/drizzle/constants";
import {
  AI_PROFILE_MAX_RULES,
  CoreVillages,
  FARMING_MAX_LEVEL,
  RANKS_RESTRICTED_FROM_PVP,
} from "@/drizzle/constants";
import { COMBAT_SECONDS } from "@/libs/combat/constants";
import { getGuideConstantReferences } from "@/libs/guide/references";
import { refreshGuideReferenceTables } from "@/libs/guide/referenceTables";
import type { GuideFaqItem } from "@/validators/guide";

export interface GuideSeedArticle {
  slug: string;
  title: string;
  subtitle: string;
  excerpt: string;
  seoTitle: string;
  seoDescription: string;
  category: GuideCategory;
  content: string;
  image?: string;
  faq?: GuideFaqItem[];
  sortOrder: number;
  published: boolean;
  sourceUrl?: string;
  reviewNotes?: string;
}

const pvpRestricted = RANKS_RESTRICTED_FROM_PVP.join(" and ");

const articles: GuideSeedArticle[] = [
  {
    slug: "getting-started",
    image: "https://ui0arpl8sm.ufs.sh/f/guide-getting-started-v3.webp",
    title: "Getting Started in TheNinja-RPG",
    subtitle: "Your first hour in Seichi",
    excerpt:
      "Create your ninja, finish the academy tutorial, train, buy a starter weapon and take the Genin exam.",
    seoTitle: "Getting Started Guide",
    seoDescription:
      "How to play TheNinja-RPG: create a ninja, finish the academy tutorial, train stats, buy gear and rank up to Genin in Seichi.",
    category: "getting-started",
    sortOrder: 1,
    published: true,
    sourceUrl: "https://the-ninja-rpg.fandom.com/wiki/Getting_Started",
    faq: [],
    content: `<p>Create your shinobi, choose a D-rank starter bloodline and follow Lemu’s Academy Trials. Learn Sonic Slash, practise in the arena and complete the masked-courier encounter using the active quest’s highlighted controls.</p><h2>Graduate and choose your village</h2><p>Claim completed objectives and follow Road to Genin. Check its current level and quest requirements, complete the exam and follow the village-choice instructions. Visit Science on Wake Island after graduating to check the single natural bloodline roll.</p><h2>Build your routine</h2><p>Use <a href="/guide/training">Training</a> and <a href="/guide/stat-caps">Progression Requirements</a> to plan gains, <a href="/guide/combat">Combat</a> to learn the battlefield, and <a href="/guide/bracket-system">PvP Brackets</a> before fighting other players. ${pvpRestricted} are restricted from open PvP.</p>`,
  },
  {
    slug: "combat",
    image: "https://ui0arpl8sm.ufs.sh/f/guide-combat-v3.webp",
    title: "Combat in TheNinja-RPG",
    subtitle: "Rounds, action points and initiative",
    excerpt: `Hex-based turn combat: ${COMBAT_SECONDS}-second rounds, action points, initiative and how to fight on the battlefield.`,
    seoTitle: "Combat Guide",
    seoDescription: `How combat works in TheNinja-RPG: ${COMBAT_SECONDS}-second rounds, action points, initiative, movement and basic attacks on the hex battlefield.`,
    category: "combat",
    sortOrder: 10,
    published: true,
    sourceUrl: "https://the-ninja-rpg.fandom.com/wiki/Combat",
    faq: [],
    content:
      '<p>Combat is turn-based on a hex battlefield. The highest initiative acts first. Read each action’s AP cost, range, pool cost, legal target and cooldown, then budget movement and attacks together. End your turn when finished.</p><h2>Initiative</h2><p>Initiative starts with a roll from 1 to 20. The relative-level bonus compares your level with the average level of opponents. Your own village sector grants a territory bonus; being elsewhere applies a penalty. A PvP streak can add a decaying bonus.</p><h2>Timing and stacking</h2><p>A tag’s name alone does not determine activation. Jutsu can mark an effect as instant; one-shot damage and healing have their own timing, and ground projections follow separate rules. Read the selected technique and combat log rather than assuming every ground effect or buff resolves at once.</p><p>Damage modifiers use source-specific stages. Universal gear and keystone percentage modifiers are consolidated; in-battle damage increases and reductions follow their own stacking rules. A multiplication example is not a formula for every tag. Lifesteal and Vamp share a capped healing budget; Absorb, Reflect and Afterburn have separate caps.</p><h2>Prepare and practise</h2><p>Follow the academy’s active encounter to learn targeting and the log. Plan alternative actions while important tags are unavailable. Read <a href="/guide/combat-tags">the glossary</a>, <a href="/guide/combat-tag-priority">effect resolution</a> and <a href="/guide/global-cooldown">shared cooldowns and equip limits</a> when <a href="/guide/loadout-building">building a loadout</a>.</p>',
  },
  {
    slug: "combat-tags",
    image: "https://ui0arpl8sm.ufs.sh/f/guide-combat-tags-v3.webp",
    title: "Game Tags in TheNinja-RPG",
    subtitle: "What jutsu and items actually do",
    excerpt:
      "A player-facing glossary of combat tags: damage, shields, heals, prevents, cleanses and more.",
    seoTitle: "Game Tags",
    seoDescription:
      "Every combat tag in TheNinja-RPG explained: damage, pierce, stun, cleanse, shield and the prevent family. Link through to live jutsu data.",
    category: "combat",
    sortOrder: 11,
    published: true,
    sourceUrl: "https://the-ninja-rpg.fandom.com/wiki/Game_Tags",
    content:
      '<p>Effects come from jutsu, items, bloodlines, skills and other supported sources. The reference follows current combat schemas. Check the actual ability for target, duration, level scaling and configured chance.</p><h2>Read effects in context</h2><p>Stun removes its configured AP rather than universally skipping an entire turn. Poison damages through Chakra and Stamina spent on actions. Wound records damage from its originating hit and applies wound damage over its duration; it does not inherently reduce healing. Time Compression and Time Dilation change applicable jutsu AP costs, not the turn timer.</p><p>Clear and Cleanse remove eligible positive and negative statuses, subject to source restrictions. Prevention is a separate handler-specific check: a negative effect is not automatically blocked by Debuff Prevent. See <a href="/guide/prevent-tags">prevention</a>, <a href="/guide/cleansable-tags">Cleanse</a>, <a href="/guide/clearable-tags">Clear</a> and <a href="/guide/combat-tag-priority">resolution order</a>.</p>',
    faq: [],
  },
  {
    slug: "prevent-tags",
    image: "https://ui0arpl8sm.ufs.sh/f/guide-prevent-tags-v3.webp",
    title: "Prevent Tags",
    subtitle: "Stopping buffs, heals, movement and more",
    excerpt: "Prevent tags block a family of combat effects for a number of rounds.",
    seoTitle: "Prevent Tags",
    seoDescription:
      "Prevent tags in TheNinja-RPG stop buffs, debuffs, heals, movement, seals and summons. Use them to shut down a loadout.",
    category: "combat",
    sortOrder: 12,
    published: true,
    sourceUrl: "https://the-ninja-rpg.fandom.com/wiki/Prevent_Tags",
    content:
      '<p>Prevention follows the counter checked by each effect’s handler. The table uses the same prevention contract as combat; effect polarity alone does not determine the counter.</p><h2>Choose the correct counter</h2><p>Movement and Redirection check Move Prevent. Rob checks Rob Prevent. Elemental Seal does not automatically check Debuff Prevent. Effects absent from the table can have other eligibility, immunity or source restrictions.</p><p>Power, activation time and duration matter. An older prevent can resist a newly applied effect without removing an existing one. Check each component of a multi-effect jutsu and confirm the result in the log. Use <a href="/guide/cleansable-tags">Cleanse</a> or <a href="/guide/clearable-tags">Clear</a> for eligible removal; prevention does not undo damage.</p>',
    faq: [],
  },
  {
    slug: "cleansable-tags",
    image: "https://ui0arpl8sm.ufs.sh/f/guide-cleansable-tags-v3.webp",
    title: "Cleansable Tags",
    subtitle: "What cleanse can remove",
    excerpt:
      "Cleanse strips harmful effects. Use it when poisons, stuns and stat drops would lose the round.",
    seoTitle: "Cleansable Tags",
    seoDescription:
      "What the cleanse tag removes in TheNinja-RPG combat, and when to press it instead of attacking.",
    category: "combat",
    sortOrder: 13,
    published: true,
    sourceUrl: "https://the-ninja-rpg.fandom.com/wiki/Cleansable_Tags",
    content:
      '<p>Cleanse removes eligible negative statuses from its target. It does not restore health already lost. The table follows combat’s negative-effect classification, including configurable AP-denial, mastery and potency debuffs.</p><h2>Source and prevention restrictions</h2><p>Persistent protected sources are preserved. A listed tag does not make every source removable, nor does removal reverse a completed action. Cleanse Prevent can resist removal. Check the selected ability’s target, power, timing and cost.</p><p>Use <a href="/guide/clearable-tags">Clear</a> for eligible helpful effects. <a href="/guide/prevent-tags">Prevention</a> uses separate handler-specific rules.</p>',
    faq: [],
  },
  {
    slug: "clearable-tags",
    image: "https://ui0arpl8sm.ufs.sh/f/guide-clearable-tags-v3.webp",
    title: "Clearable Tags",
    subtitle: "What clear can remove",
    excerpt:
      "Clear strips helpful effects from an opponent: buffs, shields and regeneration.",
    seoTitle: "Clearable Tags",
    seoDescription:
      "What the clear tag removes in TheNinja-RPG: enemy buffs, shields and other helpful combat effects.",
    category: "combat",
    sortOrder: 14,
    published: true,
    sourceUrl: "https://the-ninja-rpg.fandom.com/wiki/Clearable_Tags",
    content:
      '<p>Clear removes eligible positive statuses from the target. It does not undo damage already dealt. The table follows combat’s positive-effect classification. Move Prevent is negative and belongs to <a href="/guide/cleansable-tags">Cleanse</a>, not Clear.</p><h2>Source and prevention restrictions</h2><p>Persistent protected sources are preserved even when their effect type is positive. Clear Prevent can resist removal. Inspect the active effect and the selected ability’s target, chance, cost and timing instead of assuming every buff can always be stripped.</p><p>See <a href="/guide/prevent-tags">Prevention</a> and <a href="/guide/combat-tag-priority">effect resolution</a> before planning a follow-up attack.</p>',
    faq: [],
  },
  {
    slug: "combat-tag-priority",
    image: "https://ui0arpl8sm.ufs.sh/f/guide-combat-tag-priority-v3.webp",
    title: "Combat Tag Priority",
    subtitle: "Why order of effects matters",
    excerpt:
      "Effects apply in a defined order each round. Priority decides shields, damage ramps and prevents.",
    seoTitle: "Tag Priority",
    seoDescription:
      "How TheNinja-RPG applies combat tags in order: shields, damage modifiers, prevents and residual effects.",
    category: "combat",
    sortOrder: 15,
    published: true,
    sourceUrl: "https://the-ninja-rpg.fandom.com/wiki/Combat_Tag_Priority_List",
    content:
      "<p>Activation timing and processing order are different. The table is the canonical tag ordering within resolution phases. It does not promise that every effect resolves immediately when cast.</p><h2>Resolution phases</h2><p>Ground projections are prepared first. Mirror and Copy transfer eligible effects before ordinary resolution. Non-damage effects resolve, followed by shield conversions and deferred damage. The damage pipeline applies source-specific modifiers; Pierce and damage-derived effects read the resulting packets. Parry, Diffuse, Absorb and healing adjustments have explicit phases, and conversion shields are granted after damage.</p><p>Read target, duration and instant settings. Confirm removal, prevention, damage and expiry in the combat log. The table supplements these phases; it does not replace them.</p>",
    faq: [],
  },
  {
    slug: "loadout-building",
    image: "https://ui0arpl8sm.ufs.sh/f/guide-loadout-building-v3.webp",
    title: "Combat Fundamentals: Loadout Building",
    subtitle: "What to equip before you queue",
    excerpt:
      "Build a loadout around one win condition: offence, control or sustain — then fill gaps with items.",
    seoTitle: "Loadout Guide",
    seoDescription:
      "How to build a TheNinja-RPG combat loadout: pick a win condition, fill jutsu slots, and add items that cover your gaps.",
    category: "combat",
    sortOrder: 16,
    published: true,
    sourceUrl:
      "https://the-ninja-rpg.fandom.com/wiki/Combat_Fundamentals:_Loadout_Building",
    content:
      "<h2>A beginner loadout check</h2><ol><li>Start with the attacks and equipment your current rank, elements and masteries allow.</li><li>Choose a useful plan for dealing damage, plus an alternative when the main option is out of range, on cooldown or prevented.</li><li>Check whether movement and your planned actions fit within the available AP and resource pools.</li><li>Consider an eligible defensive or recovery option and understand what can prevent it.</li><li>Practise in an appropriate arena encounter. Read the log, then change one part of the loadout at a time so you can understand its effect.</li></ol><p>Open the current <a href=\"/manual/jutsu\">jutsu</a>, <a href=\"/manual/item\">item</a> and <a href=\"/manual/bloodline\">bloodline</a> references for requirements and effects. The strategy discussion below offers build ideas rather than a guarantee that one bloodline or rotation wins.</p><h2>Combat Fundamentals: Loadout Building</h2>\n\n<p>\nOne of the first things you must understand before entering combat is <strong>loadout building</strong>. Building your loadout will determine how you perform in combat. While an exceptionally skilled player can perform with a bad loadout, the average player will struggle.\n</p>\n\n<p>\n<strong>Choose your loadout deliberately before entering combat.</strong>\n</p>\n\n<h3>Step 1: Playstyle</h3>\n\n<p>\nBefore you can even begin thinking about what Jutsus to take into combat, you must first understand what <strong>playstyle</strong> you're going for. Your playstyle will dictate your loadout choices.\n</p>\n\n<p>\nThe easiest place to start is your <strong>Bloodline</strong>. Each Bloodline favors a specific playstyle, and you can build your loadout around what that Bloodline is naturally good at.\n</p>\n\n<p>\nYou can also choose to go against your Bloodline's intended playstyle, but this isn't recommended unless you've fully grasped combat, as building an effective loadout this way can become much more difficult.\n</p>\n\n<p>\nA rare bloodline does not remove the need to check current effects, requirements and counters. Build flexibility depends on the options actually available to your character.\n</p>\n\n<h3>Step 2: Think It Through</h3>\n\n<p>\nOnce you've chosen your playstyle, there are several important questions you should ask yourself when selecting your Jutsus:\n</p>\n\n<ul>\n    <li>What does my Bloodline excel at?</li>\n    <li>What effects do my Bloodline Jutsus carry?</li>\n    <li>How can I complement those Jutsus?</li>\n    <li>Where is my damage coming from?</li>\n    <li>Do I have answers to my counters?</li>\n</ul>\n\n<p>\nThese are only a few things to keep in mind, so let's break them down.\n</p>\n\n<h4>Understand What Your Bloodline Does</h4>\n\n<p>\nIf you've decided to work with your Bloodline's intended playstyle, this part is relatively simple.\n</p>\n\n<p>\nIf you have <strong>Taiyo Kami</strong>, your Bloodline wants to deal a lot of damage. If you picked <strong>Heavenly Sonata</strong>, your Bloodline wants to tank a lot of damage. If you picked <strong>Teno Yuki</strong>, you want to outlast your enemy through healing and reducing their damage.\n</p>\n\n<p>\nOnce you understand what your Bloodline is good at, look at your <strong>Bloodline Jutsus</strong> and the effects they provide. This will help you understand how the rest of your loadout can complement them.\n</p>\n\n<h4>Complement Your Bloodline Jutsus</h4>\n\n<p>\nWhen we talk about complementing your Bloodline Jutsus, we mean finding ways to get the <strong>maximum value</strong> out of them.\n</p>\n\n<p>\nUsing the example from before, we know <strong>Taiyo Kami</strong> wants to output damage. So now we need to think: if I want to deal damage, how can I accomplish that?\n</p>\n\n<p>\nI might need effects that <strong>increase my damage</strong> or effects that make my <strong>enemy take more damage</strong>.\n</p>\n\n<p>\nOne of the key tenets of combat is understanding how to <strong>layer and stack effects</strong> toward your intended outcome. However, you don't want to stack too heavily in one direction.\n</p>\n\n<p>\nIf I use two buffs, I'm practically screaming to my opponent that I'm preparing to deal a massive amount of damage. My opponent can recognize this and counter me by <strong>Clearing</strong> those buffs.\n</p>\n\n<p>\nA good loadout will usually have a healthy mixture of <strong>buffs and debuffs</strong> so that your entire strategy doesn't collapse to a single answer.\n</p>\n\n<h4>Where Is Your Damage Coming From?</h4>\n\n<p>\nLet's assume you're in combat and your enemy has strong <strong>Damage Reduction (DR)</strong> active while you don't have many offensive buffs available.\n</p>\n\n<p>\nA good loadout should have <strong>multiple sources of damage</strong>.\n</p>\n\n<p>\nThese can come in the form of <strong>Recoil, Residual, Afterburn</strong>, or other damage effects. You should always ask yourself:\n</p>\n\n<blockquote>\n    <p><strong>Outside of my main damage-dealing Jutsus, where is my damage coming from?</strong></p>\n</blockquote>\n\n<p>\nIf your entire ability to deal damage depends on one or two Jutsus, it becomes much easier for an opponent to shut down your game plan.\n</p>\n\n<h4>Have Answers to Your Counters</h4>\n\n<p>\nNothing in combat goes perfectly according to plan.\n</p>\n\n<p>\nIf your strategy is to blow someone up with massive damage, what happens when your opponent decides to stall the fight?\n</p>\n\n<p>\nDo you have an answer?\n</p>\n\n<p>\nThis is what we mean when we ask whether your loadout has <strong>answers to its counters</strong>.\n</p>\n\n<p>\nDo you have items, consumables, weapons, or Jutsus that can help you when <strong>Plan A</strong> isn't working?\n</p>\n\n<p>\nCombat is heavily about <strong>timing and resource utilization</strong>. Sometimes you need to force your opponent to waste important resources before you can land the killing blow.\n</p>\n\n<h3>Step 3: AP Utilization</h3>\n\n<p>\nCheck the <strong>AP currently available to your character</strong> in combat. When building your loadout, you need to make sure you have options that allow you to maximize how that AP is spent.\n</p>\n\n<p>\nA good loadout should have a useful blend of <strong>lower- and higher-cost actions</strong>. Check each action's current AP cost before planning a turn.\n</p>\n\n<p>\nFor a hypothetical turn with <strong>100 AP</strong>, suppose I use a movement option that costs <strong>20 AP</strong> to move closer to my opponent. That would leave me with <strong>80 AP</strong>. The costs in this worked example illustrate planning; check the current costs of the actions you actually equip.\n</p>\n\n<p>\nI then use a <strong>60 AP Jutsu</strong> to deal damage, leaving me with <strong>20 AP</strong>.\n</p>\n\n<p>\nIn some situations, I might simply have to end my turn. However, if my loadout has a good mixture of 20 AP options, I can still use that remaining AP.\n</p>\n\n<p>\nI might deal additional damage, use an item, or activate a consumable that increases my damage or reduces my opponent's damage going into the next round.\n</p>\n\n<p>\n<strong>Good AP utilization means getting as much value as possible out of the AP available each round.</strong>\n</p>\n\n<h3>Step 4: Secondary Effects</h3>\n\n<p>\n<strong>In the same hypothetical example, a 60 AP Jutsu can be more than just a damage dealer.</strong>\n</p>\n\n<p>\nThey can carry secondary effects, whether those are alternative damage sources such as <strong>Drain, Poison, Residual</strong>, or effects that increase or decrease damage.\n</p>\n\n<p>\nWhen building your loadout, make sure your 60 AP options complement what you're trying to accomplish or provide answers to counters that you might face.\n</p>\n\n<p>\nFor example, maybe your 60 AP Jutsu has <strong>Lifesteal</strong>, allowing you to sustain yourself while dealing damage. Maybe it applies a debuff that allows you to take less damage afterward.\n</p>\n\n<p>\nDon't look at a 60 AP Jutsu only for its immediate damage. Consider the <strong>total value</strong> its secondary effects provide to your overall strategy.\n</p>\n\n<h3>Step 5: Putting It All Together</h3>\n\n<p>\nNow that we've selected some Jutsus, items, and weapons, how do we put everything together?\n</p>\n\n<p>\nThis is where we borrow a concept from fighting games:\n</p>\n\n<p>\n<strong>Combos.</strong>\n</p>\n\n<p>\nA combo in TNR is essentially the order in which you perform your actions to gain the maximum amount of value from them.\n</p>\n\n<p>\nWhen making your loadout, try to visualize your combo:\n</p>\n\n<ul>\n    <li>If I do this and then this, what is the outcome?</li>\n    <li>If my opponent reacts with this, what can I do to counter it?</li>\n    <li>If they stop my original plan, what is my next option?</li>\n</ul>\n\n<p>\n<strong>Timing is extremely important.</strong>\n</p>\n\n<p>\nIf your playstyle revolves around burst damage, you need to make sure you have enough buffs and debuffs active so that when you finally use your main damage-dealing Jutsu, you get the maximum possible value from it.\n</p>\n\n<p>\nBut remember: <strong>your opponent isn't just going to let you execute your combo.</strong>\n</p>\n\n<p>\nTheir job is to disrupt your strategy, just as your job is to disrupt theirs.\n</p>\n\n<p>\nCombat becomes a game of cat and mouse. You're managing your resources, watching theirs, forcing reactions, and trying to set your opponent up to fall into your trap.\n</p>\n\n<h3>Closing</h3>\n\n<p>\nLoadout building takes time to understand. You aren't expected to immediately know the perfect combination of Jutsus, items, weapons, buffs, and debuffs.\n</p>\n\n<p>\nBut once you understand the fundamentals behind building a loadout, you'll be able to adapt to <strong>different opponents, different metas, balance changes, and future patches</strong>.\n</p>\n\n<p>\nDon't just ask yourself whether a Jutsu is strong.\n</p>\n\n<p>\nAsk yourself:\n</p>\n\n<blockquote>\n    <p><strong>What does this Jutsu do for my loadout, and how does it help me accomplish my game plan?</strong></p>\n</blockquote>\n\n<p>\nOnce you start thinking that way, building and refreshing your loadouts becomes much easier.\n</p>",
  },
  {
    slug: "ai-rules",
    image: "https://ui0arpl8sm.ufs.sh/f/guide-ai-rules-v3.webp",
    title: "AI Rule Set",
    subtitle: "Let your profile fight for you",
    excerpt:
      "Custom AI rules pick jutsu from conditions such as range, health and combo order.",
    seoTitle: "AI Rules",
    seoDescription:
      "How TheNinja-RPG combat AI rules work: distance checks, self-heal conditions, combo order and when to take control.",
    category: "combat",
    sortOrder: 17,
    published: true,
    sourceUrl: "https://the-ninja-rpg.fandom.com/wiki/AI_Rule_Set",
    content: `<p>Every character has AI rules that can fight automatically. Each jutsu loadout has its own rules, so switching loadout switches them too; a loadout uses the default rules until you write custom ones. Rules are condition → action pairs evaluated in order. The default set already moves you into range; custom rules (up to ${AI_PROFILE_MAX_RULES}, plus the fallback rules) are for potions, pierce, heals and combo order.</p><h2>Write rules the way you play</h2><ul><li>First: if distance is higher than your melee range, move toward the closest opponent.</li><li>Then: if your health is low, use a self-targeted heal or potion (set the target to self).</li><li>Then: fire tagged jutsu in the order you would click them.</li></ul><p>If another player attacks you while you are away, your AI defends you. It follows your custom rules first; when none of them applies, it picks the most useful jutsu once per turn and plays the rest of the turn by the default rules. It never uses your items.</p><p>The AI cannot break targeting rules. A ground or self jutsu will not fire on an opponent-targeted action. Switch AI control off below the battlefield to fight manually at any time — see <a href="/guide/combat">combat</a>.</p>`,
  },
  {
    slug: "raids",
    image: "https://ui0arpl8sm.ufs.sh/f/guide-raids-v3.webp",
    title: "Raid Guidelines",
    subtitle: "Multiplayer PvE in Seichi",
    excerpt: "Open and exclusive raids, tailed-beast hunts and how to show up ready.",
    seoTitle: "Raid Guide",
    seoDescription:
      "How raids work in TheNinja-RPG: open versus exclusive raids, preparing a loadout, and fighting tailed beasts with your village.",
    category: "combat",
    sortOrder: 18,
    published: true,
    sourceUrl: "https://the-ninja-rpg.fandom.com/wiki/Raid_Guidelines",
    content:
      "<p>Raids are multiplayer PvE encounters with per-raid eligibility, team size, boss mechanics, reward thresholds and availability. Inspect the selected raid before entering. Bring an eligible PvE loadout and read the log for encounter-specific mechanics.</p><h2>Create or join a team</h2><p>Create a raid team or join an existing team. Friends can coordinate and select the same available team. Check members, remaining spaces and readiness before the battle starts; the raid’s configured maximum determines capacity.</p><h2>Access and rewards</h2><p>Open and exclusive raids have different access rules. Exclusive access depends on the relevant sector and raid window. Read current listings and announcements. Reruns, saved damage and associated Battle Pyramids are event-specific publication decisions, not guarantees for every raid. Use the current threshold and reward displays.</p>",
    faq: [],
  },
  {
    slug: "bracket-system",
    image: "https://ui0arpl8sm.ufs.sh/f/guide-bracket-system-v3.webp",
    title: "Bracket System",
    subtitle: "XP brackets and PvP protection",
    excerpt:
      "Check directional PvP targeting, Elite Jonin restrictions, war participation and temporary bracket exposure.",
    seoTitle: "Bracket System",
    seoDescription:
      "How TheNinja-RPG XP brackets work: PvP protection by experience, war flags, and what happens when you initiate an attack.",
    category: "combat",
    sortOrder: 19,
    published: true,
    sourceUrl: "https://the-ninja-rpg.fandom.com/wiki/Bracket_System",
    content: `<p>Open PvP eligibility depends on rank, combat bracket, effective allegiance and sector rules. ${pvpRestricted} are PvP restricted. Elite Jonin use a rank-based bracket independently of accumulated XP.</p><h2>Directional targeting</h2><p>The eligibility table shows ordinary bracket targets before exemptions. Lower-bracket players can attack higher brackets, while downward targeting is limited. Elite Jonin can only pair with the top ordinary bracket or another Elite Jonin; that gate remains before sector, war and exposure exemptions.</p><h2>Village, war and sector rules</h2><p>Outside the War-Torn Battleground, own-village, alliance and effective war-side checks apply. The War-Torn Battleground bypasses ordinary village and XP-bracket restrictions, but not the absolute Elite Jonin gate or Student/Genin restrictions. Effective allegiance includes accepted war allies and exclusive mercenary appointments.</p><h2>Temporary exposure</h2><p>Eligible hostile activity can lift bracket protection. The exposure timer pauses while you are in battle. Cross-bracket targeting can also be allowed when both sides qualify as opposing war participants; mercenary rules affect participation. Current durations are below. Each target is checked individually.</p>`,
    faq: [],
  },
  {
    slug: "farming",
    image: "https://ui0arpl8sm.ufs.sh/f/guide-farming-v3.webp",
    title: "Farming in TheNinja-RPG",
    subtitle: "Plots, seeds, water and extractors",
    excerpt:
      "Grow crops from Home, earn farm coins and unlock extra plots and seed extractors.",
    seoTitle: "Farming Guide",
    seoDescription: `How farming works in TheNinja-RPG: plots, watering, seed extractors, crop tiers and the level ${FARMING_MAX_LEVEL} cap.`,
    category: "farming",
    sortOrder: 20,
    published: true,
    sourceUrl: "https://the-ninja-rpg.fandom.com/wiki/Farming",
    faq: [],
    content:
      "<p>Grow crops from Home using seeds, plots and watering controls. Farming is independent of your regular Crafting, Gathering or Hunter occupation. You must be awake and cannot farm on Wake Island.</p><h2>Farm coins and upgrades</h2><p>Sell eligible harvested crops for farm coins. The farm shop spends these coins on plots, extractors and eligible supplies; its upgrade prices are not ryo prices. Some seeds are sold through ordinary shops instead, so check the currency on the selected listing.</p><h2>Plant, tend and harvest</h2><p>Choose a seed your level and active skills allow, plant it, water it through its growth stages and return when ready. Watering grants farming experience. Decide whether to use or sell the harvest or process crops in an extractor for seeds. The references give current upgrade and progression definitions; the live seed catalog shows yields and requirements.</p>",
  },
  {
    slug: "villages",
    image: "https://ui0arpl8sm.ufs.sh/f/guide-villages-v3.webp",
    title: "Villages of Seichi",
    subtitle: "The five core villages and later settlements",
    excerpt:
      "Shirohana, Tsukimori, Hyorin, Akasumi and Akikaze are the core villages. Join one after the Genin exam.",
    seoTitle: "Villages",
    seoDescription:
      "TheNinja-RPG villages in Seichi: Shirohana, Tsukimori, Hyorin, Akasumi, Akikaze and later settlements. How joining a village works.",
    category: "villages",
    sortOrder: 30,
    published: true,
    sourceUrl: "https://the-ninja-rpg.fandom.com/wiki/Villages",
    content: `<p>Your village is your home community in Seichi. The five core villages are <strong>${CoreVillages.join(", ")}</strong>. Choose using the current game roster and the people you want to play with; old wiki names may describe retired or renamed settlements.</p><h2>What matters when choosing</h2><ul><li><strong>Community:</strong> look for players whose activity times and approach to the game suit you.</li><li><strong>Current politics:</strong> alliances and wars can change. Check the <a href="/townhall">Town Hall</a> instead of assuming a permanent ally or enemy.</li><li><strong>Available content:</strong> review village notices, quests and any village restrictions on the bloodline or jutsu you want to use.</li><li><strong>Travel:</strong> your home village provides a base with its current buildings and services; use the <a href="/village">village map</a> to find them.</li></ul><h2>Your first village</h2><p>Complete the academy tutorial and Genin promotion path. Follow the village-choice instructions offered during that progression. This is different from leaving a village or joining again as an outlaw.</p><ol><li>Finish the current academy objective and claim its result.</li><li>Review the available promotion quest and satisfy its current requirements.</li><li>Read the village options offered by the quest before confirming your choice.</li><li>After joining, open the village map and find your training, shop, hospital and home controls.</li></ol><p>Use <a href="/guide/getting-started">Getting started</a> for the first-session path and <a href="/guide/ranks">Ranks</a> for later progression.</p><h2>Changing allegiance later</h2><p>Leaving, rejoining and changing allegiance have their own rank, status and membership requirements. These can include faction or squad membership, war or combat state, and rejoin restrictions after expulsion. Read the current confirmation and any training or regeneration consequences before committing. Do not become an outlaw merely to repeat the first-village selection step.</p><h2>Exploring beyond your village</h2><p>Use <a href="/guide/world">Travel and the World of Seichi</a> to distinguish local movement from the globe. <a href="/guide/wake-island">Wake Island</a> is a destination for additional activities, not another core-village choice.</p>`,
  },
  {
    slug: "world",
    image: "https://ui0arpl8sm.ufs.sh/f/guide-world-v3.webp",
    title: "Travel and the World of Seichi",
    subtitle: "Sectors, the globe and Wake Island",
    excerpt:
      "Move hex by hex on a sector, or open the globe to travel between countries and villages.",
    seoTitle: "Travel Guide",
    seoDescription:
      "How travel works in TheNinja-RPG: sector hexes, the global map of Seichi, Wake Island and staying safe in the wild.",
    category: "world",
    sortOrder: 31,
    published: true,
    content: `<p>Travel has two scales: move between hexes inside your current sector, or use the globe to choose another sector. Read your active quest before travelling so you know whether the next objective is a local marker or a different destination.</p><h2>Move within a sector</h2><p>Open <a href="/travel">Travel</a> to see the local map. Buildings, players, quest markers and patrols share this view. Select the destination or marker required by your objective and read the available action. Being in the correct sector may not be enough when an objective requires a particular local hex or interaction.</p><h2>Use the globe</h2><p>Switch to the global map to see countries, village locations and other sectors. Check the destination label and any travel confirmation before committing. Follow quest markers and available routes rather than relying on a screenshot’s old marker positions.</p><h2>Example: visiting Wake Island</h2><ol><li>Read the quest or activity you want to complete on Wake Island and check its requirements.</li><li>Open Travel and switch to the globe.</li><li>Locate Wake Island and confirm that it is the intended destination.</li><li>After arriving, use the local sector view to find the required building or marker.</li><li>For bloodline activities, read the <a href="/guide/wake-island">Wake Island guide</a> and <a href="/guide/bloodlines">Bloodlines guide</a> before selecting a roll or purchase.</li></ol><p>During the academy, follow the active objective’s destination and return instructions. Visiting Wake Island early does not automatically complete a quest.</p><h2>Travel safety</h2><p>Your rank, village relationships, experience bracket and special sector rules affect player combat. ${pvpRestricted} are restricted from open PvP; higher-rank players should check the current situation before remaining in the field. Read <a href="/guide/bracket-system">PvP Bracket System</a> for the rules and exceptions. Use your <a href="/home">home</a> controls when you intend to rest safely instead of assuming every village or open sector is protected.</p><h2>Where to go next</h2><ul><li><a href="/guide/villages">Villages</a> — your home community and allegiance choices.</li><li><a href="/guide/getting-started">Getting started</a> — the first-session academy path.</li><li><a href="/guide/ranks">Ranks</a> — promotion and access to later activities.</li></ul>`,
  },
  {
    slug: "wake-island",
    image: "https://ui0arpl8sm.ufs.sh/f/guide-wake-island-v3.webp",
    title: "Wake Island",
    subtitle: "Buildings and activities on Wake Island",
    excerpt:
      "Find event quests, story missions, bloodline services and the companion sanctuary on Wake Island.",
    seoTitle: "Wake Island",
    seoDescription:
      "Find your way around Wake Island in TheNinja-RPG: event quests, story missions, bloodline services, the companion sanctuary and shops.",
    category: "world",
    sortOrder: 32,
    published: true,
    content:
      '<p>Wake Island brings several activities together in one place: events, story missions, bloodline services, the Souvenir Shop and fights you can watch. Each building has a different purpose, so start with the activity you want to do rather than expecting every service to be in the same menu.</p>\n<h2>Travel to Wake Island</h2>\n<p>Use the world map to find Wake Island and travel there with your character. The <a href="/guide/world">world and travel guide</a> explains moving around Seichi. Once you are there, use the village\'s building links to open the service you need.</p>\n<p>Some building pages check your character\'s location and eligibility. Opening a bookmarked building link does not move your character there. If a service is unavailable, check your location, character status and any requirement shown by the page before trying again.</p>\n<h2>Administration Building: event quests</h2>\n<p>Visit the <a href="/adminbuilding">Administration Building</a> to see event quests currently available to your character. Open a quest\'s details before accepting it: look at its objectives, requirements and any entry items it needs.</p>\n<p>The list depends on what is available and what your character can undertake. An empty list does not mean that every other Wake Island service is closed. If you already have an event quest in progress, use its entry to follow your current objectives rather than starting a different activity by mistake.</p>\n<h2>Global ANBU HQ: stories and raid information</h2>\n<p>The <a href="/globalanbuhq">Global ANBU HQ</a> hosts story missions and its information board. Story missions advance the game\'s narrative and are started from this building. Read the mission\'s requirements and introduction so you know what you are beginning.</p>\n<p>You can also view raid information here. Use the <a href="/guide/raids">Raid Guidelines</a> when preparing for a raid, because a story mission and a raid have different participation rules. Seeing an activity listed is a reason to inspect it, not a guarantee that your character meets every entry requirement.</p>\n<h2>Science Building: bloodline services</h2>\n<p>Go to the <a href="/science">Science Building</a> for your natural bloodline roll when eligible, information about your current bloodline and the available bloodline purchase options. What you can do depends on your character\'s progress and whether you have already made your natural roll.</p>\n<p>Read the current option and price before committing to a roll or purchase. The <a href="/guide/bloodlines">Bloodlines guide</a> explains the acquisition routes, while the <a href="/manual/bloodline">bloodline catalog</a> lets you compare the actual bloodline entries. Use those references before choosing a build around a particular outcome.</p>\n<h2>Souvenir Shop: available event items</h2>\n<p>The <a href="/souvenirs">Souvenir Shop</a> offers the event items currently available for purchase. Inspect the item, currency and quantity before buying. Its purpose is different from the Science Building: an item purchase is not a bloodline roll.</p>\n<p>For an unfamiliar item, compare its entry in <a href="/manual/item">item data</a> and check any requirements shown by the shop. Choose supplies for the activity or build you are preparing, and use the live shop listing for availability and price.</p>\n<h2>Colosseum: watch ongoing fights</h2>\n<p>Open the <a href="/colosseum">Colosseum</a> to browse ongoing battles. Select a battle type, then choose an available fight to watch. If no fights appear for that type, try another type or return when a suitable battle is running.</p>\n<p>Watching can help you connect the <a href="/guide/combat">combat basics</a> with how players use their actions. A spectator view is a way to observe a battle, not a way to enter it as a fighter.</p>',
  },
  {
    slug: "bloodlines",
    image: "https://ui0arpl8sm.ufs.sh/f/guide-bloodlines-v3.webp",
    title: "Bloodlines in TheNinja-RPG",
    subtitle: "Starter choices and eligible acquisition routes",
    excerpt:
      "Choose a starter bloodline and check natural rolls, reputation purchases and other eligible acquisition routes.",
    seoTitle: "Bloodlines",
    seoDescription:
      "Learn about starter bloodlines, natural rolls on Wake Island, reputation purchases and rank-specific bloodline acquisition in TheNinja-RPG.",
    category: "bloodlines",
    sortOrder: 40,
    published: true,
    sourceUrl: "https://the-ninja-rpg.fandom.com/wiki/Bloodlines",
    faq: [],
    content:
      '<p>Bloodlines add passive combat effects, elements and access to bloodline jutsu. Their strengths and restrictions differ, so use the live bloodline catalog below to compare the line you are considering.</p><h2>Start with your D-rank bloodline</h2><p>You choose a D-rank starter at registration. Follow the in-game bloodline progression quests when you meet their requirements; do not assume that every line has the same upgrade path. Keep the <a href="/guide/getting-started">beginner guide</a> and <a href="/guide/stat-caps">progression requirements</a> nearby while completing the academy.</p><h2>Natural rolls on Wake Island</h2><p>After graduating from the academy, visit the science building on <a href="/guide/wake-island">Wake Island</a> to check your genetics. The natural bloodline roll can return a C-, B-, A- or S-rank bloodline, or no bloodline. S-ranks are not exclusively event rewards. Eligibility and the available pool matter, and a particular rank or bloodline is not guaranteed.</p><p>Read the confirmation before rolling or removing a bloodline. A starter bloodline can be kept when the natural roll awards no new bloodline; a successful roll can replace it. The game prevents repeated use of the natural roll.</p><h2>Purchases and other acquisition methods</h2><p>Regular D- through A-rank bloodline purchases use reputation points. Check the current purchase screen for the cost and any village restriction. H-ranks are not included in the natural roll; their acquisition is separate from the regular D- through A-rank purchase path. Consult the current <a href="/blackmarket">Black Market</a> offers and item descriptions before choosing an item-based roll or another option.</p><p>Current effects, elements and restrictions belong in <a href="/manual/bloodline">game data</a>. Use the catalog below to open a specific line and any available guide rather than relying on an old price or availability claim.</p>',
  },
  {
    slug: "ranks",
    image: "https://ui0arpl8sm.ufs.sh/f/guide-ranks-v3.webp",
    title: "Ranks and Progression",
    subtitle: "Student to Elite Jonin",
    excerpt:
      "Student, Genin, Chunin, Jonin and Elite Jonin gate missions, PvP and village politics.",
    seoTitle: "Ranks",
    seoDescription:
      "TheNinja-RPG ranks explained: Student, Genin, Chunin, Jonin and Elite Jonin — what each rank unlocks and who can PvP.",
    category: "ranks",
    sortOrder: 50,
    published: true,
    faq: [
      {
        question: "Who is locked out of PvP?",
        answer: `${RANKS_RESTRICTED_FROM_PVP.join(" and ")} cannot participate in open PvP.`,
      },
    ],
    content:
      '<p>Your shinobi rank is separate from your level. Experience can make you eligible to level up, while promotion quests and other requirements govern rank advancement. The main progression is <strong>Student → Genin → Chunin → Jonin → Elite Jonin</strong>.</p><h2>What each stage means</h2><ul><li><strong>Student:</strong> follow the academy tutorial and practise the basics. Students cannot participate in open PvP.</li><li><strong>Genin:</strong> continue early missions, training and village progression. Genin are also restricted from open PvP.</li><li><strong>Chunin:</strong> open PvP becomes relevant, subject to current bracket, village and sector rules.</li><li><strong>Jonin and Elite Jonin:</strong> continue higher-rank progression and check the requirements of each quest, jutsu and activity rather than assuming rank alone unlocks everything.</li></ul><h2>Prepare for a promotion</h2><ol><li>Read the current promotion quest at the academy and in your active quest or logbook.</li><li>Check its level, stat and objective requirements. Gaining a level alone does not complete an exam.</li><li>Review any quests with maximum-level restrictions before advancing.</li><li>Complete the required objectives and claim the promotion through the quest’s controls.</li></ol><p>Use <a href="/guide/stat-caps">Progression Requirements</a> for the maintained cap and experience tables, and <a href="/guide/training">Training</a> for stats and mastery unlocks. This page does not duplicate those thresholds.</p><h2>Rank, office and allegiance are different</h2><p><strong>Elder is a village office, not another step in the shinobi rank ladder.</strong> Village leadership, clan membership and outlaw status have their own rules. A title or office should not be used to infer a character’s combat rank or access to a promotion.</p><h2>Before entering PvP</h2><p>Read the <a href="/guide/bracket-system">PvP Bracket System</a> and <a href="/guide/combat">Combat</a> guides. Rank eligibility is only one part of target validation; experience brackets, allies, village relationships and special conditions still matter.</p>',
  },
  {
    slug: "economy",
    image: "https://ui0arpl8sm.ufs.sh/f/guide-economy-v3.webp",
    title: "Ryo, Bank and Reputation",
    subtitle: "Ryo, reputation and Seichi Silver",
    excerpt:
      "Understand the separate currency balances, manage spending and check current market and service prices.",
    seoTitle: "Economy",
    seoDescription:
      "How money works in TheNinja-RPG: ryo, the village bank, reputation points and the ryo shop.",
    category: "economy",
    sortOrder: 60,
    published: true,
    content:
      '<p>Check which currency an action uses before confirming it. <strong>Ryo</strong>, <strong>reputation points</strong> and <strong>Seichi Silver</strong> are separate balances. Federal support is a subscription status with its own benefits, not another spendable wallet.</p><h2>Ryo: everyday spending</h2><p>Ryo is used for many ordinary game actions, including shop purchases, equipment services and other activity costs. Missions, quests, combat and selling eligible goods can provide ryo; read the reward list and requirements of the activity you choose.</p><ol><li>Review the next cost you expect: training, equipment, healing or a service fee.</li><li>Keep a reserve for essential actions rather than spending every available ryo.</li><li>Use the <a href="/bank">bank</a> controls to manage deposits and withdrawals. Check the current interest and balance rules there; deposited and carried ryo are not interchangeable for every action.</li><li>Compare the total cost, selected quantity and currency in the confirmation before purchasing.</li></ol><h2>Reputation points</h2><p>Some bloodlines, Black Market goods and cosmetics use reputation points. Optional purchases and eligible game rewards may provide them. Player ryo-for-reputation offers are a separate market with level and trading restrictions; open the <a href="/blackmarket">Black Market</a> to review the current rate, seller, quantity and eligibility.</p><p>For bloodline choices, read <a href="/guide/bloodlines">Bloodlines</a> and check the current roll or purchase screen. Do not remove an existing bloodline based only on an old price or availability claim.</p><h2>Seichi Silver</h2><p>Seichi Silver is separate from ryo and reputation. Where an item or reward uses silver, its current listing or reward description specifies that currency. In the Black Market, choose the Silver catalog and check the exact item and requirements; a reputation balance does not automatically cover a silver price.</p><h2>Selling and crafting</h2><p>The <a href="/auctionhouse">Auction House</a> is a player market, but some listings are subject to item-specific price limits. Read <a href="/guide/auction-house">Auction House Guidelines</a> and the <a href="/guide/auction-house-pricing-list">pricing reference</a> before listing a stack. For direct equipment work, <a href="/guide/craftforme">Craft For Me</a> explains fees, reserved materials and instant services.</p><h2>Keep changing values in the game</h2><p>Use the live shop, reward, bank and service screens for current prices, restrictions and balances. A guide can explain the decision, but it should not promise a fixed profit, a permanent market rate or a reward that your selected activity does not offer.</p>',
  },
  {
    slug: "auction-house",
    image: "https://ui0arpl8sm.ufs.sh/f/guide-auction-house-v3.webp",
    title: "Auction House Guidelines",
    subtitle: "Listings, bounds and player prices",
    excerpt:
      "Understand item-specific auction bounds, stack prices, listing restrictions and sales tax.",
    seoTitle: "Auction House",
    seoDescription:
      "TheNinja-RPG auction house guidelines: community material price tiers, not hard-coded shop prices.",
    category: "economy",
    sortOrder: 61,
    published: true,
    sourceUrl: "https://the-ninja-rpg.fandom.com/wiki/Auction_House_Guidelines",
    reviewNotes:
      "Price tiers are community norms and go stale. Keep published but expect staff to edit numbers.",
    content:
      '<p>The <a href="/auctionhouse">Auction House</a> is a player market. Sellers choose prices within the rules that apply to the item and listing. Community suggestions can help you compare offers, but they do not replace the server’s item-specific price checks.</p><h2>Before buying or bidding</h2><ol><li>Open the item’s <a href="/manual/item">game-data reference</a> and confirm that it is the item you want.</li><li>Compare the currency, total price and quantity. A stack price is not the price of one item.</li><li>Check whether the listing is an auction or a direct sale and whether it is restricted to a particular recipient or character-level range.</li><li>Read the current bid or purchase confirmation. An expired listing, trading restriction or changed price can prevent completion.</li></ol><h2>Before creating a listing</h2><p>You must meet the current trading requirements and use an eligible tradable item. Check that the selected quantity is correct and that the item is available for the listing. Review the minimum and maximum values shown by the form and the <a href="/guide/auction-house-pricing-list">Auction House Pricing List</a>.</p><p>Where a tradable item has configured per-unit ryo bounds, those bounds are enforced for applicable auction listings. The total permitted range scales with the number of items in the stack. Cards have additional rules: they can be listed only for ryo, and their configured bounds also apply to direct sales.</p><h2>Market prices and sale proceeds</h2><p>A permitted price is not a guarantee that an item will sell. Compare actual listings and the usefulness of the item rather than assuming rarity alone determines demand. The seller’s proceeds can differ from the displayed sale price because sales tax applies; check the current game rules and receipt.</p><h2>Useful related guides</h2><ul><li><a href="/guide/economy">Ryo, Bank and Reputation</a> — distinguish balances and plan spending.</li><li><a href="/guide/item-variants">Item Variants</a> — distinguish appearance changes from base item effects.</li><li><a href="/guide/craftforme">Craft For Me</a> — request a service when you need work on an item rather than a market purchase.</li></ul>',
  },
  {
    slug: "item-variants",
    image: "https://ui0arpl8sm.ufs.sh/f/guide-item-variants-v3.webp",
    title: "Item Variants",
    subtitle: "Cosmetic reskins of existing items",
    excerpt:
      "Variants change how an item looks. Stats stay on the base item in the encyclopedia.",
    seoTitle: "Item Variants",
    seoDescription:
      "Item variants in TheNinja-RPG are cosmetic reskins. Stats stay on the base item; unlocks use variant tokens.",
    category: "economy",
    sortOrder: 62,
    published: true,
    sourceUrl: "https://the-ninja-rpg.fandom.com/wiki/Item_Variants",
    content:
      '<p>Item variants let you change the appearance of an item you own. A variant can have its own artwork, name and description while the base item remains the reference for its combat effects, requirements and other gameplay values. Choose the base item for what it does, then choose a variant for how you want it to look.</p>\n<h2>Inspect the base item first</h2>\n<p>Open your <a href="/items">inventory</a> and inspect the item. If variants are available, choose <strong>Variants</strong> to open its appearance selector. The selector shows the free base look, available variants and the look currently marked <strong>Active</strong>.</p>\n<p>Compare the base item\'s details in <a href="/manual/item">item data</a> before buying an appearance. Similar names or artwork do not make two different base items interchangeable. A variant is attached to its own base item, so unlocking one appearance does not unlock a look for every weapon or piece of equipment in the game.</p>\n<h2>Check the unlock requirement</h2>\n<p>Locked variants show the action needed to unlock them. Read the displayed requirement for the particular variant you want; different appearances can use different currencies or require a compatible unlock item.</p>\n<ul><li><strong>A currency price:</strong> check the amount and currency on the Buy button. Make sure you own the base item and have enough of that currency.</li><li><strong>A token or required item:</strong> the selector shows the compatible item it can use, or a message saying what you need. A token must support that specific variant; an unrelated unlock token will not work.</li><li><strong>An unlocked appearance:</strong> use Select to apply it to the inventory entry you are inspecting.</li></ul>\n<p>For token unlocks, keep the compatible token available in your carried inventory. A stored, auctioned or unfinished item is not available for this action. Check the token\'s description before using it, because the unlock consumes the matching item.</p>\n<h2>Unlock, then select the appearance</h2>\n<ol><li>Choose the base item in your inventory and open Variants.</li><li>Preview the desired look and read its requirement.</li><li>Use the displayed purchase or compatible-token action.</li><li>Open the selector again if it closes after the unlock.</li><li>Choose Select on the unlocked variant and check that it is marked Active.</li></ol>\n<p>Unlocking and selecting are separate steps. Buying an appearance makes it available to your character; selecting it applies it to the chosen inventory entry. If you have more than one entry for the same base item, check which entry you are changing.</p>\n<h2>Return to the base look</h2>\n<p>Select <strong>Base (Free)</strong> to remove the active variant from that entry. This changes its appearance back to the original. It does not undo the unlock purchase or return a consumed token. An unlocked variant remains available to select again.</p>\n<h2>If the look does not change</h2>\n<p>Check whether the variant is unlocked and marked Active on the item you intended to change. A successful unlock alone does not mean you have selected it. If the selector still says you need a token, compare the required item with the token you carry instead of consuming another unrelated item.</p>\n<p>Keep gameplay comparisons on the base item, and use the selector for appearance choices. For buying or trading the base item itself, see the <a href="/guide/auction-house">Auction House guide</a>; purchasing a cosmetic unlock does not grant another copy of the underlying item.</p>',
  },
];

/** Seed missing editorial articles with reference snapshots built from gameplay definitions. */
export const SYSTEM_GUIDE_ARTICLES = articles.map((article) => ({
  ...article,
  content: refreshGuideReferenceTables(
    article.content,
    getGuideConstantReferences(article.slug),
  ),
}));
