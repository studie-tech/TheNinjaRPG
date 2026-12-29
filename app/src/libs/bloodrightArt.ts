import type { ElementName } from "@/drizzle/constants";

/** The emblem at the middle of a bloodline's Bloodright picture. */
export type BloodrightArt = {
  /** Gem, diamond frame and crescents, lit from the first three options. */
  crest: string;
  /** Star points drawn behind the crest from the fourth option. */
  star: string;
  /** Accent of the light, branches and circles, matched to the artwork. */
  color: string;
  /** Recolor shared artwork with the accent. */
  isTinted?: boolean;
  /** Turn the artwork's yellow into orange and white. */
  isEmber?: boolean;
};

/**
 * Artwork and accent of a bloodline's Bloodright picture. Every set is a 256 px square with
 * the same geometry, so the renderer cuts all of them into the same stages. Bloodlines
 * without a set show the shared shape in their own accent.
 */
export const bloodrightArt = (
  bloodlineId: string,
  elements: readonly ElementName[] = [],
): BloodrightArt => {
  const own = BLOODRIGHT_ART[bloodlineId];
  if (own) return own;
  const color =
    BLOODRIGHT_ACCENTS[bloodlineId] ??
    elements.map((element) => ELEMENT_ACCENTS[element]).find(Boolean) ??
    DEFAULT_ACCENT;
  return { ...SHARED_ART, color, isTinted: true };
};

const CDN = "https://uploadthing.b-cdn.net/f/";

const BLOODRIGHT_ART: Record<string, BloodrightArt> = {
  // Aerathiel
  "1C34syOOEKp6k3UKweYT6": {
    crest: `${CDN}Hzww9EQvYURJMIE1bZotsO4cexqW2RDgkE3zZbNXSFGitmna`,
    star: `${CDN}Hzww9EQvYURJtQKRmqUYJDfpFXWm3nrcPluEtIZqyLkaSV1j`,
    color: "#6bc4e6",
  },
  // Arashima
  "9F6Ruhuf82gSzpZcsUaPW": {
    crest: `${CDN}uBN6cIvcl6ljQB7okU4Jw.webp`,
    star: `${CDN}xR0Krjw-47GVygvn_B2vx.webp`,
    color: "#64b2e6",
  },
  // Bakuhatsu
  RNUcHSH2c00IhOLc2C9aJ: {
    crest: `${CDN}OVOtHC0SUTHD69iUDkwno.webp`,
    star: `${CDN}Hzww9EQvYURJXEUDZLqIOpAoLKbZ4nW9Rsil2V67yuFwQhqv`,
    color: "#ff5a36",
  },
  // Blood-Enchanted Eyes
  "ovZIWu28ANn-Cij5TjT8S": {
    crest: `${CDN}1FjlSBzD7ZDV8uYn1X9m1.webp`,
    star: `${CDN}6T0TTjvsP1KNGghd41DDc.webp`,
    color: "#f03a45",
  },
  // Blue Blade Eyes
  clh4d6qo4000itb0hrx8t06wq: {
    crest: `${CDN}Hzww9EQvYURJzWquh9emvaQu94EYJs8HpxVzofny6iPtbgCZ`,
    star: `${CDN}1F4relOQmN2t9KFipN4jM.webp`,
    color: "#41b4f0",
  },
  // Cosmic Ascendant
  "osVXxtyW61gr-bx5v5ys2": {
    crest: `${CDN}Hzww9EQvYURJUQsrkgILCIhwPniJ69VxpvAbTDWkOyGzS8rM`,
    star: `${CDN}Hzww9EQvYURJqMZSfrdkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn`,
    color: "#a67be6",
  },
  // Crystal Essence
  ssevlOGQ4JjPn2sHZtq0c: {
    crest: `${CDN}Hzww9EQvYURJwnkmN9T2j854CWbaITZyegfXimvd7s16cO0h`,
    star: `${CDN}Hzww9EQvYURJI1cM0ZxfOewksxBoS1HQCihpL7c42Ky9uUFv`,
    color: "#4be6da",
  },
  // Ethereal Monarch
  IxhIoLEmznqdcnc_6MCN9: {
    crest: `${CDN}5XVFkadNRf6DLws8Z3qw7.webp`,
    star: `${CDN}3aRelSy8-DiG20kNZyqil.webp`,
    color: "#45e6cf",
  },
  // Eyes of the Forsaken King
  r3nBY_Th4_ZAIUfhx1jdy: {
    crest: `${CDN}m_F8IznBaVsxbbG7fQceS.webp`,
    star: `${CDN}5bMyJfpkLydzSvEo0x0Qk.webp`,
    color: "#e6be7c",
  },
  // Heavenly Sonata
  clh4d6q6s000atb0h0qdqdh1z: {
    crest: `${CDN}PO2aebLSRmASKihRfMzh0.webp`,
    star: `${CDN}Hzww9EQvYURJ2qyZMKnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8`,
    color: "#7a80f0",
  },
  // Houkyuken
  ALoGrHuBY5Ml9bJG_DILe: {
    crest: `${CDN}Hzww9EQvYURJTXYqaGO5IU29dZYJPoOKSh5vmlqatMub3Eig`,
    star: `${CDN}Hzww9EQvYURJuf18haCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b`,
    color: "#f0483f",
  },
  // Hyouga Yui
  lPcN4q0dtX2muWT2KlXGg: {
    crest: `${CDN}Hzww9EQvYURJS015Tk3jWrEB7TyZlmpoAxMK5Qi16kNPVJuH`,
    star: `${CDN}QpBYO6IOFGWw71fFCqaFL.webp`,
    color: "#3f86f0",
  },
  // Itojinsei
  "j4_9ypNqYq8Ifbqf-9D2r": {
    crest: `${CDN}Hzww9EQvYURJhsv0QyMfUBdnwAX5LTajlNc4mrgzi0RJtqpM`,
    star: `${CDN}Hzww9EQvYURJy22SpFJukVH2MI5Lo4ehEfAXvZdcmtWqPg7r`,
    color: "#c9d4e2",
  },
  // Kyuko-sei
  Y10fxyLR39IBJ3ICkAdEp: {
    crest: `${CDN}Hzww9EQvYURJQpykI3jhzBPya1rwfCIqOTU0cV5xgsMeo3u2`,
    star: `${CDN}Hzww9EQvYURJCzsEL26OYrIJuNP1pvSyz29edFtKbngjRcAm`,
    color: "#f0a446",
  },
  // Oblivion Seal
  wasIGmDuczwD9PB89gML6: {
    crest: `${CDN}mMfscqUKfNcpOqRJhoPET.webp`,
    star: `${CDN}9SUEY8pnEt_x-Fh18NDn0.webp`,
    color: "#8d45f5",
  },
  // Shadow Weaver
  d0WYPbbsVx7Y_i0fddwxc: {
    crest: `${CDN}Hzww9EQvYURJP6W8HWpKeUGyX2kj6u45AOQiSa1zYH0mqZoc`,
    star: `${CDN}Hzww9EQvYURJ2HrqG4onMXlcRpYmJ5do0zKw4Qx6PVEtBa9b`,
    color: "#a9a4e0",
  },
  // Shakunetsu Sakura
  aa1lZukkHpz6ihmcxLaei: {
    crest: `${CDN}OZH45hSaaNyUeNdjJ7sIl.webp`,
    star: `${CDN}ykTDuk9lqqNDuelGaXzTt.webp`,
    color: "#f04aae",
  },
  // Shinrai Ou
  xO4Dycx7FFEqxwvAEXBxY: {
    crest: `${CDN}Hzww9EQvYURJHu76pMQvYURJhgs76VZtf9wxpMa13Cq0iOnr`,
    star: `${CDN}Hzww9EQvYURJmiihKlHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap`,
    color: "#8592f0",
  },
  // Shinseina Ki
  vA8I_7iBNgvkuKOpnG1yD: {
    crest: `${CDN}oQIb_bcCRE5OpYBzq2pXe.webp`,
    star: `${CDN}GpPvWTwL-siLpo1ceAF5A.webp`,
    color: "#f0a63c",
  },
  // Shiroi Youso
  vv45N2En3p8VrNcU2acd8: {
    crest: `${CDN}3ka0rnMESWGtFURYCW3iT.webp`,
    star: `${CDN}taY4nUmEWIHiRPL0gi0Gy.webp`,
    color: "#eab35e",
  },
  // Suragu
  Ksb6ogNqc5mp4l_hRgPuW: {
    crest: `${CDN}GUz33gszh1xPI_XDChY8-.webp`,
    star: `${CDN}8kzhPHMTxp75lbwufh2yD.webp`,
    color: "#f0803a",
  },
  // Taiyo Kami
  "6C2t3jK35hvPoVocLiHEl": {
    crest: `${CDN}Hzww9EQvYURJYFKc9iVOMAlNnPZ41ev6fCGcFK3hmjX9I8W7`,
    star: `${CDN}Hzww9EQvYURJH4f3ATTQvYURJhgs76VZtf9wxpMa13Cq0iOn`,
    color: "#ff6834",
    isEmber: true,
  },
  // Teno Yuki
  clh4d6qjs000gtb0hr357gjvv: {
    crest: `${CDN}afW3NcvNFmbr8crEEVtnR.webp`,
    star: `${CDN}flgnucaSx1iW3TKZlM09K.webp`,
    color: "#bcd3ea",
  },
  // Tenohira Musei
  "18Byy1tMXkQETmB88JLl5": {
    crest: `${CDN}Hzww9EQvYURJbZ99iJsAtYUndMi56GkX19q0A4PzyeIloBrE`,
    star: `${CDN}Hzww9EQvYURJcc7s9DSnxBpQqGNDcTHbLmYz8uXAl3oa54ti`,
    color: "#3f86f0",
  },
  // Vaporia
  f7IgtcsLqomqmmBgAYS1O: {
    crest: `${CDN}MGda7zjdmEMBFHl6PzNq8.webp`,
    star: `${CDN}LTgq-Pqc7Y9ZaQCuVV4um.webp`,
    color: "#3a8cf0",
  },
};

/** Crystal Essence's neutral outline, recolored for bloodlines without their own artwork. */
const SHARED_ART = {
  crest: `${CDN}Hzww9EQvYURJwnkmN9T2j854CWbaITZyegfXimvd7s16cO0h`,
  star: `${CDN}Hzww9EQvYURJI1cM0ZxfOewksxBoS1HQCihpL7c42Ky9uUFv`,
};

/** Accents of bloodlines that show the shared shape. */
const BLOODRIGHT_ACCENTS: Record<string, string> = {
  // Godstorm Eclipse
  "szai-IgtB7PLubojIIlh-": "#9a55f0",
  // Night Parade of A Thousand Demons
  r_99Xg8SIOYw2awCMSR7e: "#ff4b3e",
  // Sands of Time
  "yzbSbZ5rqRVIjiwN-farx": "#e8b670",
  // Tetsugan
  "T-MyR4yQ1_aVbaJDLoI07": "#7fa6d8",
  // Sea-King's Blessing
  juZy8qwituqM2Km6cOiL4: "#2f8cff",
};

/** Accents by the first element among a bloodline's jutsu effects. */
const ELEMENT_ACCENTS: Partial<Record<ElementName, string>> = {
  Fire: "#ff6834",
  Water: "#2f8cff",
  Wind: "#6fd8a8",
  Earth: "#c98a4b",
  Lightning: "#8db4ff",
  Ice: "#7cc8f0",
  Crystal: "#4be6da",
  Dust: "#c4b49c",
  Shadow: "#9a86d8",
  Wood: "#6fc065",
  Scorch: "#ff7a3c",
  Storm: "#7a8cf5",
  Magnet: "#9aa8c8",
  "Yin-Yang": "#b9a7e8",
  Lava: "#ff5a36",
  Explosion: "#ff5a36",
  Light: "#f0e2c4",
  Boil: "#ef8a92",
  Metal: "#a8b8cc",
  Sand: "#d9b27a",
  Blood: "#f03a45",
};

const DEFAULT_ACCENT = "#e0673c";
