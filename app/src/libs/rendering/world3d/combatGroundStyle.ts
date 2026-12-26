/** Combat fields share a surface shader, with independent symbols for tactical warnings. */
export const groundStyles = {
  heat: [0xff6929, 1],
  ice: [0x74e9ff, 2],
  poison: [0xbfe547, 3],
  tide: [0x38caff, 4],
  shade: [0xb787ff, 5],
  web: [0xe4eeff, 6],
  blossom: [0xff98c3, 7],
  shock: [0xf6de65, 8],
  blood: [0xf33254, 3],
  wind: [0x9dffdc, 4],
  earth: [0xefad66, 2],
  glass: [0xcbadff, 2],
  obsidian: [0x997ed7, 2],
  frost: [0x91b3fe, 5],
  heavy: [0xff5534, 9],
  safe: [0x52ffbb, 10],
  bind: [0xe48cff, 11],
  guard: [0xffcd6b, 12],
  rock: [0x746454, 0],
  thorn: [0x452a49, 0],
  wood: [0x885833, 0],
} as const;
export type GroundStyle = keyof typeof groundStyles;
const materials: [RegExp, GroundStyle][] = [
  [/^rock_\d+_\d+$/, "rock"],
  [/gunwale barrier|training barricade/, "wood"],
  [/thorn barricade/, "thorn"],
  [/safe pane|mark - safe/, "safe"],
  [/heavy mark|mark - heavy/, "heavy"],
  [/binding|hush lock/, "bind"],
  [/cinder field|warm ground|spreading fire|exploded tile|pumpkin domain/, "heat"],
  [/bilge|poison field|nettle swell/, "poison"],
  [/shadow (?:field|ground)|despair mist|demoncastle/, "shade"],
  [/shattered etch|heartglass/, "glass"],
  [/obsidian/, "obsidian"],
  [/ink and frost/, "frost"],
  [/ice field/, "ice"],
  [/water (?:ground|field)/, "tide"],
  [/flower field/, "blossom"],
  [/spiderweb/, "web"],
  [/wind field/, "wind"],
  [/blood floor/, "blood"],
  [/lightning field/, "shock"],
  [/earth tile/, "earth"],
  [/^te$/, "guard"],
];

/** Unrecognized staff artwork keeps its authored decal or upright presentation. */
export const combatGroundStyle = (name: string) => {
  const key = name.toLowerCase();
  return materials.find(([match]) => match.test(key))?.[1];
};
