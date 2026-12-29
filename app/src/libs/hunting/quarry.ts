/** Preferred terrain and signs belong to this particular quarry. The habitat supplies all terms. */
export const quarry = [
  // Rust Ferret
  {
    contractId: "EP6flvqlRxgu3kvLjAC8d",
    aiId: "R9JRTtK3cZubEWUMbEkfL",
    sector: 337,
    sign: "Rust-red fur caught in bent grass",
    cover: "shore",
    behavior: "flee",
  },
  // Dojigiri
  {
    contractId: "Mv6W8PV75Ly0Y9fOrq-8c",
    aiId: "7WY2QmiPnbWnir7RPS1X9",
    sector: 330,
    sign: "Fresh sword cuts score the stone",
    cover: "rock",
    behavior: "guard",
  },
  // Somen Shoko
  {
    contractId: "mqvv2ZS_a55BxfnUxO_nk",
    aiId: "VvStGchROaGF7RBpdhIKP",
    sector: 340,
    sign: "A mask shard glints through the frost",
    cover: "shore",
    behavior: "flee",
  },
  // Tsukihana
  {
    contractId: "eW-pYrjuQYlNyOkMzhA4Z",
    aiId: "0AWnoVjMebJo1-QzkaaOA",
    sector: 334,
    sign: "A thread runs between pale blooms",
    cover: "open",
    behavior: "flee",
  },
  // Thornelure
  {
    contractId: "Wwvh7Dx6kGrAuBs98JqBl",
    aiId: "eag7ofEvBUiO9nDfhuY1x",
    sector: 337,
    sign: "A thorn branch bends against the wind",
    cover: "shade",
    behavior: "ambush",
  },
  // Kinmokuzai
  {
    contractId: "GPO26cMXDT0dPcb6DCeWu",
    aiId: "LIbrBQ9KR3AeHiIwZnGId",
    sector: 336,
    sign: "Roots coil around a pulsing seed",
    cover: "shore",
    behavior: "guard",
  },
  // Glimmermoth
  {
    contractId: "NOrr6ckOvLKATY1yB3MpN",
    aiId: "lQ45KotWMFRZq26vC6uU6",
    sector: 331,
    sign: "Golden dust shimmers on the sand",
    cover: "open",
    behavior: "flee",
  },
  // Mosswolf
  {
    contractId: "wo1UE5oVmMKZffAqxXtf6",
    aiId: "AkGY27OK7lNmxvGAcGtJr",
    sector: 337,
    sign: "Moss clings to fresh paw prints",
    cover: "shade",
    behavior: "ambush",
  },
  // Cryverin
  {
    contractId: "ueguS73agk7VHaCu_cqKc",
    aiId: "d_rZiKu5QtovK1qQJKZEK",
    sector: 342,
    sign: "Frosted scales glint in a crevice",
    cover: "rock",
    behavior: "flee",
  },
  // Brassel
  {
    contractId: "wc3-v-2A22lqkIZZ0FKgw",
    aiId: "Fuu-PW-W30kuQOOlN_YEP",
    sector: 342,
    sign: "A spine is wedged in split stone",
    cover: "rock",
    behavior: "guard",
  },
  // Enrai No Oni
  {
    contractId: "a-m4eF0OLtUTVmgtwTj4n",
    aiId: "vfwx4WWKh6oIx_C_cN85D",
    sector: 334,
    sign: "Static crackles along the shrine path",
    cover: "rock",
    behavior: "ambush",
  },
  // Shigekai
  {
    contractId: "aPjhMOt4MCXBZ5xqdySLy",
    aiId: "PBuzkf3DOag-MxWqQ2d9H",
    sector: 336,
    sign: "A damp paper charm is flecked with moss",
    cover: "shore",
    behavior: "flee",
  },
  // Badgertle
  {
    contractId: "WFQRE2zZFZqP2PrzY9uoE",
    aiId: "gHPiwKQMYdf5-M1kfdom_",
    sector: 331,
    sign: "Fresh furrows lead under a fallen branch",
    cover: "shade",
    behavior: "flee",
  },
  // Byakuho
  {
    contractId: "PjoNP9_qOcdSvejSl4SQx",
    aiId: "KB4S6xvKDDhv4wDvMuQuJ",
    sector: 337,
    sign: "A low roar rolls through the trees",
    cover: "rock",
    behavior: "guard",
  },
  // Akaibako
  {
    contractId: "Bh-4aSSjp0zLjc2lAB826",
    aiId: "x8WbnaeJe4fkH-vCi4itG",
    sector: 340,
    sign: "A taut thread catches the light",
    cover: "rock",
    behavior: "guard",
  },
  // Unkei no Kami
  {
    contractId: "VbyetbYtpo6JjBaGZNhej",
    aiId: "6NVIZ4OQm9WFgHgXKqVIW",
    sector: 336,
    sign: "Wet parchment curls at the edges",
    cover: "shore",
    behavior: "ambush",
  },
  // Kugatsunagi
  {
    contractId: "ek4OUAS1YCCLMG0kzlZX1",
    aiId: "87b1bO9k4SI81KBYNoM8M",
    sector: 334,
    sign: "A muffled bell rings across the pass",
    cover: "open",
    behavior: "flee",
  },
  // Blazdrift
  {
    contractId: "b3k_rqhjnSQqfXthaKI3X",
    aiId: "QkeO3FM0wjewDRCcWzUFP",
    sector: 342,
    sign: "A feather smolders on dark stone",
    cover: "rock",
    behavior: "flee",
  },
] as const;

export const hasHuntTrails = (sector: number, anchors?: readonly { key: string }[]) =>
  quarry.some((q) => q.sector === sector) ||
  !!anchors?.some((a) => a.key.startsWith("hunt."));

/** Named signs use the contract ID on the map rather than a mutable AI or habitat name. */
export const huntAnchor = (contractId: string, slot = 0) =>
  `hunt.${contractId}.${slot}`;
export const nativeTracking = (contract: { id: string; aiId: string }) =>
  quarry.find((q) => q.contractId === contract.id && q.aiId === contract.aiId);
