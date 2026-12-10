/** The authoritative public game rules, shared by the rules page and moderation policy. */
export const GAME_RULES: GameRuleBlock[] = [
  {
    id: "intro-1",
    kind: "paragraph",
    indented: false,
    content: [
      "Welcome to ",
      {
        strong: "TheNinja-RPG",
      },
      ' (also referred to as "TNR" or "the game"). By participating in TNR, you agree to comply with the rules and terms outlined below. These rules are designed to ensure a fair, respectful, and enjoyable environment for all players. Violations of these terms may result in immediate action by the moderation team, up to and including permanent account bans. Users are considered solely responsible for the actions and content of their account. Any action attributed to someone else accessing their account is the responsibility of the account owner. TNR generally follows PEGI-12 guidelines for game content, however user content is unrated.',
    ],
  },
  {
    id: "intro-2",
    kind: "separator",
  },
  {
    id: "1-1",
    kind: "heading",
    number: "1",
    title: "Code of Conduct",
    level: 2,
  },
  {
    id: "1.1-1",
    kind: "heading",
    number: "1.1",
    title: "Respect and Decorum",
    level: 3,
  },
  {
    id: "1.1-2",
    kind: "paragraph",
    indented: true,
    content: [
      "To maintain a welcoming environment, all users are required to treat others with respect and dignity. When encountering negative behavior users are strongly encouraged to use the blacklist feature in addition to reporting an offense. The following behaviors are strictly prohibited:",
    ],
  },
  {
    id: "1.1-3",
    kind: "list",
    items: [
      [
        {
          strong: "Harassment:",
        },
        " Targeted insults, threats, or abuse directed at another player or staff member.",
      ],
      [
        {
          strong: "Offensive Language:",
        },
        " Use of racist, sexist, discriminatory, obscene, or otherwise offensive language. Moderate use of profanity is allowed (as long as it is not reported as harassment); however, excessive or aggressive use directed at others is not. These rules apply equally to all players.",
      ],
      [
        {
          strong: "Trolling:",
        },
        " Intentional incitement of negative responses or disruption of community spaces.",
      ],
      [
        {
          strong: "Prohibited Topics:",
        },
        " Discussions involving sexual content, political issues, widely illegal drugs, religion, sensitive issues (e.g., suicide), or ongoing court cases in public forums or the Tavern.",
      ],
      [
        {
          strong: "External Harassment:",
        },
        " Personal harassment of TNR community members outside the game, if reported and verified, will be addressed within the rules ",
        {
          strong: "if deemed exceptional or extreme",
        },
        ". (e.g stalking, extreme sexual harassment, blackmail)",
      ],
    ],
  },
  {
    id: "1.1-4",
    kind: "separator",
  },
  {
    id: "2-1",
    kind: "heading",
    number: "2",
    title: "Avatar, Account Name, and Title Guidelines",
    level: 2,
  },
  {
    id: "2-2",
    kind: "list",
    items: [
      [
        {
          strong: "Prohibited Content:",
        },
        " Avatars, account names, and titles depicting politically offensive (for example but not limited to: mocking or demeaning current political parties and politicians), religiously demeaning, and sexually explicit content, and references to widely illegal drugs or guns are prohibited. Mildly provocative avatars are allowed. Good rule: If it’s safe to show on Naruto, it is fine on TNR.",
      ],
      [
        {
          strong: "Disruptive Designs, Names, and Titles:",
        },
        " Avatars designed to annoy, offend, or disrupt the community are prohibited.",
      ],
      [
        {
          strong: "Staff Requests:",
        },
        " Moderators may request avatar changes to maintain community standards. Requests must be respected. If you wish to challenge the request, please follow moderator instructions and appeal. Moderators may help in suggesting changes which may make the avatar acceptable to community standards.",
      ],
      [
        {
          strong: "Forced Changes:",
        },
        " Names, avatars, or titles deemed inappropriate may be changed without prior notification. Reputation points lost due to these changes will not be refunded unless the action is deemed to be in error by a moderator. As with avatars, please follow moderator instructions and appeal if you think the request was inaccurate or in error.",
      ],
    ],
  },
  {
    id: "2-3",
    kind: "separator",
  },
  {
    id: "3-1",
    kind: "heading",
    number: "3",
    title: "External Links",
    level: 2,
  },
  {
    id: "3-2",
    kind: "list",
    items: [
      [
        {
          strong: "Prohibited Platforms:",
        },
        " Links to sites associated with drugs, pornography, hate speech, or harmful content are forbidden.",
      ],
      [
        {
          strong: "Appropriate Content:",
        },
        " Shared links must align with TNR’s community standards. Misuse will result in disciplinary action.",
      ],
    ],
  },
  {
    id: "3-3",
    kind: "separator",
  },
  {
    id: "4-1",
    kind: "heading",
    number: "4",
    title: "Punishment System",
    level: 2,
  },
  {
    id: "4.1-1",
    kind: "heading",
    number: "4.1",
    title: "Overview",
    level: 3,
  },
  {
    id: "4.1-2",
    kind: "paragraph",
    indented: true,
    content: [
      "Strikes do not reset and remain permanently attached to a user’s record. Moderators typically issue one official warning before applying a strike, unless the violation is severe. A moderator may issue an unofficial warning or rule reminder before issuing a strike or official warning. However, it is considered a courtesy and is not required before official action is taken.",
    ],
  },
  {
    id: "4.2-1",
    kind: "heading",
    number: "4.2",
    title: "Strike Levels",
    level: 3,
  },
  {
    id: "4.2-2",
    kind: "list",
    items: [
      [
        {
          strong: "Strike 1:",
        },
        " 24-hour Silence.",
      ],
      [
        {
          strong: "Strike 2:",
        },
        " 72-hour Silence.",
      ],
      [
        {
          strong: "Strike 3:",
        },
        " 1-week Silence",
      ],
      [
        {
          strong: "Strike 4:",
        },
        " 1-month Silence. Appeals are allowed but rarely granted without substantial proof of error.",
      ],
      [
        {
          strong: "Escalation:",
        },
        " Violations beyond 4 strikes may lead to a permanent Silence or Ban.",
      ],
    ],
  },
  {
    id: "4.3-1",
    kind: "heading",
    number: "4.3",
    title: "Special Punishment Rules",
    level: 3,
  },
  {
    id: "4.3-2",
    kind: "list",
    items: [
      [
        {
          strong: "Minimum Duration:",
        },
        " Silences under 24 hours are not considered strikes.",
      ],
      [
        {
          strong: "Bans:",
        },
        " Bans count as 2 strikes. A 3rd ban could lead to a permanent ban.",
      ],
      [
        {
          strong: "Immediate Action:",
        },
        " Severe violations (e.g., hate speech, threats, doxxing, sexual harassment) may result in immediate silences or bans, possibly permanent.",
      ],
      [
        "Abuse of bugs and game play mechanics will result in a ban instead of a silence. Game abuse will not be tolerated. Users may not be given a warning if the abuse is believed to be intentional.",
      ],
      [
        "Strikes for punishments that have been completed may be removed, under review, after a year of good behaviour. However removal is not guaranteed.",
      ],
    ],
  },
  {
    id: "4.3-3",
    kind: "separator",
  },
  {
    id: "5-1",
    kind: "heading",
    number: "5",
    title: "Reporting and Appeals",
    level: 2,
  },
  {
    id: "5.1-1",
    kind: "heading",
    number: "5.1",
    title: "Reporting Violations",
    level: 3,
  },
  {
    id: "5.1-2",
    kind: "list",
    items: [
      ["Users should report rule violations via the in-game reporting system."],
      [
        "Reports must include relevant evidence. Abuse of the system may result in penalties (including but not limited to a silence and/or 1 strike) for the reporting user.",
      ],
      [
        "Screenshots and grabs may be submitted as evidence however the use of them is at the discretion of the moderation staff and may be dismissed due to the ability to alter images. Users are encouraged to use the official reporting feature as it is the most reliable evidence.",
      ],
    ],
  },
  {
    id: "5.2-1",
    kind: "heading",
    number: "5.2",
    title: "Appeals Process",
    level: 3,
  },
  {
    id: "5.2-2",
    kind: "list",
    items: [
      [
        "Users may appeal disciplinary actions by contacting the issuing Moderator or Head Moderator.",
      ],
      [
        "Appeals require substantial evidence and are rarely granted for permanent bans.",
      ],
      [
        "Appeals may also be made through discord using a moderation ticket. However this process is subject to change.",
      ],
    ],
  },
  {
    id: "5.2-3",
    kind: "separator",
  },
  {
    id: "6-1",
    kind: "heading",
    number: "6",
    title: "Staff Roles and Responsibilities",
    level: 2,
  },
  {
    id: "6.1-1",
    kind: "heading",
    number: "6.1",
    title: "Roles",
    level: 3,
  },
  {
    id: "6.1-2",
    kind: "list",
    items: [
      [
        {
          strong: "Jr. Moderators:",
        },
        " Moderators in training. May issue warnings and silences.",
      ],
      [
        {
          strong: "Moderators:",
        },
        " Address immediate issues and primarily enforce silences. May issue bans.",
      ],
      [
        {
          strong: "Head Moderator:",
        },
        " Oversees escalations, appeals, and issues bans and silences.",
      ],
      [
        {
          strong: "Moderator Admin:",
        },
        " Manages the moderation team and resolves internal complaints regarding moderation staff.",
      ],
      [
        {
          strong: "Content Staff:",
        },
        " Ensures in-game balance and addresses bugs.",
      ],
      [
        {
          strong: "Event Staff:",
        },
        " Creates lore, event imagery, and manages events.",
      ],
      [
        {
          strong: "Content Admin:",
        },
        " Directs content and event staff to help ensure cohesive gameplay and balancing. Resolves internal complaints regarding content and event staff.",
      ],
      [
        {
          strong: "Coder:",
        },
        " Responsible for fixing bugs and creating game features.",
      ],
      [
        {
          strong: "Site Owner:",
        },
        " Terriator is owner of TNR and the final appeal of all complaints and paypal issues.",
      ],
    ],
  },
  {
    id: "6.2-1",
    kind: "heading",
    number: "6.2",
    title: "Responsibilities",
    level: 3,
  },
  {
    id: "6.2-2",
    kind: "list",
    items: [
      [
        {
          strong: "Transparency:",
        },
        " All disciplinary actions must be logged and justified.",
      ],
      [
        {
          strong: "Rules Apply to Staff:",
        },
        " Staff are held to every rule on this page in the same way as players. A staff role does not grant any exemption.",
      ],
    ],
  },
  {
    id: "6.3-1",
    kind: "heading",
    number: "6.3",
    title: "Recusal and Conflicts of Interest",
    level: 3,
  },
  {
    id: "6.3-2",
    kind: "paragraph",
    indented: true,
    content: [
      "Staff may not use staff powers, tools, or influence (including moderation actions, content and balance changes, reward or item grants, and access to private information) in any matter where they have a conflict of interest. A conflict of interest exists whenever the matter involves:",
    ],
  },
  {
    id: "6.3-3",
    kind: "list",
    items: [
      [
        {
          strong: "Their Own Accounts:",
        },
        " Any account they own, control, have ever shared, or play on, including secondary accounts (alts), whether or not the account is currently active.",
      ],
      [
        {
          strong: "Connected Players:",
        },
        " Accounts belonging to family members, people in the same household or on the same IP, or anyone whose account they have access to.",
      ],
      [
        {
          strong: "Their Village, Clan, or Faction:",
        },
        " The village, clan, ANBU squad, faction, or any other group the staff member (or any of their accounts) belongs to or has belonged to within the last 30 days.",
      ],
      [
        {
          strong: "Players in Conflict:",
        },
        " Any player they are, or have recently been, in a personal dispute, argument, feud, or in-game rivalry with, and any player who has reported them or whom they have reported.",
      ],
    ],
  },
  {
    id: "6.3-4",
    kind: "paragraph",
    indented: true,
    content: ["When a conflict of interest exists, staff must:"],
  },
  {
    id: "6.3-5",
    kind: "list",
    items: [
      [
        "Not act on the matter themselves, and hand it to an unconflicted staff member in the same area (moderation or content) with the same or higher role. If no such staff member is available, escalate to the relevant Admin (Moderator Admin or Content Admin) or, failing that, the Site Owner.",
      ],
      [
        "Disclose the conflict when handing it over, so the reviewing staff member has full context.",
      ],
      [
        "Treat any doubt as a conflict. If a staff member is unsure whether a conflict exists, they must recuse themselves and ask a Head Moderator, Moderator Admin, or Content Admin.",
      ],
    ],
  },
  {
    id: "6.3-6",
    kind: "paragraph",
    indented: true,
    content: [
      "These rules are applied by their intent, not only their wording. Actions that benefit a staff member's own accounts or groups indirectly (for example, a balance change made to favor their own build, or asking another staff member to act on their behalf) are treated as violations.",
    ],
  },
  {
    id: "6.4-1",
    kind: "heading",
    number: "6.4",
    title: "Staff Harassment Protocol",
    level: 3,
  },
  {
    id: "6.4-2",
    kind: "paragraph",
    indented: true,
    content: [
      "When a staff member is the target of harassment, baiting, or hostility, they must:",
    ],
  },
  {
    id: "6.4-3",
    kind: "list",
    items: [
      [
        {
          strong: "Disengage:",
        },
        " Stop responding to the player in public spaces and avoid escalating the situation.",
      ],
      [
        {
          strong: "Tag a Moderator:",
        },
        " Ask another moderator, who has no conflict of interest, to handle the situation.",
      ],
      [
        {
          strong: "Report:",
        },
        " Use the in-game report feature so reliable evidence is recorded.",
      ],
    ],
  },
  {
    id: "6.4-4",
    kind: "paragraph",
    indented: true,
    content: [
      "Staff may never punish, silence, ban, or otherwise act against a player who is harassing or arguing with them personally.",
    ],
  },
  {
    id: "6.5-1",
    kind: "heading",
    number: "6.5",
    title: "Staff Probation and Removal",
    level: 3,
  },
  {
    id: "6.5-2",
    kind: "list",
    items: [
      [
        "Staff may be placed on probation when joining or changing role, or after a conduct issue. The terms and length of the probation (typically 90 days) are communicated to the staff member in writing.",
      ],
      [
        "A single breach of the recusal rules, the harassment protocol, or the probation terms during probation ends the staff member's role.",
      ],
      [
        "Outside of probation, breaches of these rules may lead to a warning, demotion, or removal from staff, in addition to any normal punishment under section 4.",
      ],
    ],
  },
  {
    id: "6.5-3",
    kind: "separator",
  },
  {
    id: "7-1",
    kind: "heading",
    number: "7",
    title: "Fair Play Guidelines",
    level: 2,
  },
  {
    id: "7.1-1",
    kind: "heading",
    number: "7.1",
    title: "Cheating and Exploits",
    level: 3,
  },
  {
    id: "7.1-2",
    kind: "list",
    items: [
      [
        "Exploiting mechanics or using unauthorized third-party tools is prohibited. Using an API or MCP client to access TNR's official MCP server as permitted by section 7.4 is authorized. This does not authorize exploits or bypassing game restrictions.",
      ],
      [
        "Punishment escalates from temporary bans to permanent bans for repeated offenses.",
      ],
    ],
  },
  {
    id: "7.2-1",
    kind: "heading",
    number: "7.2",
    title: "Account Sharing and Multiple Accounts",
    level: 3,
  },
  {
    id: "7.2-2",
    kind: "list",
    items: [
      [
        "Each individual may own up to two accounts in total, including accounts played by AI. Using multiple agents or API clients does not increase this limit.",
      ],
      [
        "Each account must have one human owner. Owner-authorized AI play permitted by section 7.4 does not count as sharing an account with another player. Multiple accounts on the same IP must be reported to moderators to avoid penalties. A shared IP, including shared API hosting, does not by itself establish account sharing or common ownership.",
      ],
      [
        "Sharing accounts between human players is prohibited, including players on the same IP. If this is proven, it may lead to a warning or ban of all shared accounts.",
      ],
      [
        "If an individual is found to own more than two accounts, the owner will be asked to mark the accounts exceeding this limit for deletion. Failure to do so may result in bans on all their accounts. Users will be given a 24hr window to reply to the request before action will be taken.",
      ],
      [
        "The killing of one’s own secondary account, as well as the coordinated farming of another user’s alt, is prohibited. Players caught doing so may receive a warning or ban.",
      ],
    ],
  },
  {
    id: "7.3-1",
    kind: "heading",
    number: "7.3",
    title: "Selling or Transferring Accounts",
    level: 3,
  },
  {
    id: "7.3-2",
    kind: "list",
    items: [["Strictly prohibited and may result in permanent bans."]],
  },
  {
    id: "7.4-1",
    kind: "heading",
    number: "7.4",
    title: "AI Players",
    level: 3,
  },
  {
    id: "7.4-2",
    kind: "list",
    items: [
      [
        {
          strong: "Same Rules:",
        },
        " AI players and players using AI assistance must follow all game rules, including account limits, fair play, and conduct rules. The official API permission below does not waive these obligations.",
      ],
      [
        {
          strong: "Identification and Responsibility:",
        },
        " Accounts played by an AI must clearly identify themselves as AI players in their public profile and be reported to moderators with their human owner identified. The human owner remains responsible for all actions and content of the account.",
      ],
      [
        {
          strong: "Official API:",
        },
        " With authorization from their human owner, AI players may choose and execute game actions through TNR's official API (the MCP server at /api/mcp) without the owner approving each action or remaining continuously present. This allowance covers every endpoint exposed by that server that the account is authorized to use under its normal access checks and gameplay prerequisites; there is no separate AI-only endpoint ban. Follow the server's rate limits and game cooldowns. Do not bypass any limits or restrictions.",
      ],
      [
        {
          strong: "Information Access:",
        },
        " AI players may use information available to their account through normal gameplay or permitted use of the official API, and publicly available resources, such as the public wiki, public channels, and public lore. Accessing or using hidden game data, private information the account is not authorized to see, or information obtained by bypassing access restrictions is prohibited.",
      ],
      [
        {
          strong: "Bug Reporting:",
        },
        " If an AI player finds a bug, exploit, or unintended mechanic, it must report it through an official bug reporting channel and must not use or exploit it. Discovering an exploit does not make it an intended mechanic or give permission to use it.",
      ],
      [
        {
          strong: "Rule Gaps:",
        },
        " Anything not explicitly covered by these rules is not automatically allowed. In ambiguous cases, ask a moderator and wait for clarification before acting.",
      ],
      [
        {
          strong: "Human Control Outside the API:",
        },
        " Outside the official API allowance above, automated play and scripted presence, including timers or scripts that keep an account active or progressing while its owner is away, are prohibited even under human supervision. AI may provide advice, but the human owner must choose and manually initiate each gameplay action. Game-managed timers and queued progress started through permitted play are allowed. Session length alone does not establish prohibited automation.",
      ],
    ],
  },
  {
    id: "7.4-3",
    kind: "separator",
  },
  {
    id: "8-1",
    kind: "heading",
    number: "8",
    title: "General Community Standards",
    level: 2,
  },
  {
    id: "8-2",
    kind: "list",
    items: [
      [
        {
          strong: "Respect for Staff:",
        },
        " Harassment of staff is treated the same as harassment of players.",
      ],
      [
        {
          strong: "Constructive Feedback:",
        },
        " Must be respectful and submitted in official feedback channels. If unsure what channels are acceptable, reach out to a moderation staff member.",
      ],
    ],
  },
  {
    id: "8-3",
    kind: "separator",
  },
  {
    id: "9-1",
    kind: "heading",
    number: "9",
    title: "Official Events",
    level: 2,
  },
  {
    id: "9-2",
    kind: "list",
    items: [
      [
        "Official events and media are announced in-game and on official channels. Unofficial events are not TNR’s responsibility.",
      ],
      [
        "Staff participation in unofficial events is at their discretion and does not grant official status.",
      ],
    ],
  },
  {
    id: "9-3",
    kind: "separator",
  },
  {
    id: "10-1",
    kind: "heading",
    number: "10",
    title: "Additional Guidelines",
    level: 2,
  },
  {
    id: "10.1-1",
    kind: "heading",
    number: "10.1",
    title: "Impersonation",
    level: 3,
  },
  {
    id: "10.1-2",
    kind: "list",
    items: [
      [
        "Impersonating accounts, staff, or players (including past users) is prohibited and may result in permanent bans.",
      ],
    ],
  },
  {
    id: "10.2-1",
    kind: "heading",
    number: "10.2",
    title: "Language Policy",
    level: 3,
  },
  {
    id: "10.2-2",
    kind: "list",
    items: [
      [
        "TNR is an English-only game. Short phrases in other languages are allowed, but persistent use is not permitted to ensure moderation efficiency.",
      ],
    ],
  },
  {
    id: "10.3-1",
    kind: "heading",
    number: "10.3",
    title: "Criticism of Moderator Decisions",
    level: 3,
  },
  {
    id: "10.3-2",
    kind: "list",
    items: [
      [
        "Publicly criticizing moderation decisions or making unfounded assumptions about punishments is prohibited. Moderators often have access to additional context not available to players.",
      ],
    ],
  },
  {
    id: "10.4-1",
    kind: "heading",
    number: "10.4",
    title: "Selling Reputation Points",
    level: 3,
  },
  {
    id: "10.4-2",
    kind: "list",
    items: [
      [
        "Players may buy reputation points through the official store or trade with other players on the black market for in-game ryo. Buying or selling reputation points between players for real-world currency, or advertising such trades, is prohibited and may result in a warning or ban.",
      ],
    ],
  },
  {
    id: "10.4-3",
    kind: "separator",
  },
  {
    id: "11-1",
    kind: "heading",
    number: "11",
    title: "Disclaimer of Warranties",
    level: 2,
  },
  {
    id: "11-2",
    kind: "paragraph",
    indented: false,
    content: [
      'TNR is provided on an "as-is" basis. Players use the platform at their own risk',
    ],
  },
  {
    id: "11-3",
    kind: "separator",
  },
  {
    id: "12-1",
    kind: "heading",
    number: "12",
    title: "Modification of Terms",
    level: 2,
  },
  {
    id: "12-2",
    kind: "paragraph",
    indented: false,
    content: [
      "TNR reserves the right to modify these rules at any time. Announcements will be made in-game and on official platforms.",
    ],
  },
  {
    id: "12-3",
    kind: "separator",
  },
  {
    id: "13-1",
    kind: "heading",
    number: "13",
    title: "Discord",
    level: 2,
  },
  {
    id: "13-2",
    kind: "paragraph",
    indented: false,
    content: [
      "Discord is used as an official means of communication for TNR and the TNR community. Bug and moderation tickets can be submitted there as an official channel. However for moderation issues the in-game report feature is encouraged to create reliable in-game evidence in addition to a moderation ticket if one is submitted. Updates and game changes may be posted in Discord in addition to in-game.",
    ],
  },
  {
    id: "13.1-1",
    kind: "heading",
    number: "13.1",
    title: "Rules",
    level: 3,
  },
  {
    id: "13.1-2",
    kind: "paragraph",
    indented: true,
    content: [
      "The TNR discord generally follows rules of the TNR website, but may have additional rules in place in a separate rule channel. It also follows the official Discord ToS. It is important to familiarize yourself with both sets of the rules. Strikes on discord are considered separate from strikes in-game, except for rare or extreme circumstances. Therefore a person may be banned or removed from the discord but be allowed to remain in-game. Individuals considered exceptionally disruptive to the TNR discord community may be removed, as discord is considered non essential for gameplay.",
    ],
  },
  {
    id: "13.2-1",
    kind: "heading",
    number: "13.2",
    title: "External Discords",
    level: 3,
  },
  {
    id: "13.2-2",
    kind: "paragraph",
    indented: true,
    content: [
      "Any discord besides the main TNR server is considered unofficial, regardless of whether it is run by a staff member or player, and is not required to follow the official TNR rules. These servers are joined at the risk of the player and are not the responsibility of TNR. Except when evidence of in-game infractions (such as prohibited automation under section 7.4, account sharing, exploitation etc.) or extreme, potentially criminal, circumstances (stalking, doxxing etc.) official action will not be taken against a player for behaviour within those servers. If users are experiencing negativity, harassment or disruptions within these servers, they are encouraged to leave them.",
    ],
  },
  {
    id: "13.2.1-1",
    kind: "heading",
    number: "13.2.1",
    title: "Staff",
    level: 3,
  },
  {
    id: "13.2.1-2",
    kind: "paragraph",
    indented: true,
    content: [
      "Staff may create, moderate, or participate in external discords. While action in these discords are not considered official staff actions, staff are still expected to remain reasonably professional as a reflection of the community they work for.",
    ],
  },
  {
    id: "13.2.1-3",
    kind: "separator",
  },
];

/** Stable rule links survive changes to heading wording. */
export const ruleAnchorId = (number: string) => `rule-${number.replaceAll(".", "-")}`;

export type RuleText = (string | { strong: string })[];
export type GameRuleBlock = { id: string } & (
  | { kind: "heading"; number: string; title: string; level: 2 | 3 }
  | { kind: "paragraph"; indented: boolean; content: RuleText }
  | { kind: "list"; items: RuleText[] }
  | { kind: "separator" }
);
