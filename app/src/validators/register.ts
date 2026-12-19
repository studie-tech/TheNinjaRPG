import { z } from "zod";
import {
  CoreVillages,
  FederalStatuses,
  LegacyVillageNames,
  TavernColorPresets,
  UserRanks,
  UserRoles,
} from "@/drizzle/constants";
import { createReservedNameField } from "@/validators/reservedName";
import { starterClothingValidator } from "@/validators/spriteWardrobe";

// List of possible attributes
export const attributes = [
  "Soft features",
  "Hard features",
  "Sharp features",
  "Small features",
  "Mature features",
  "Round features",
  "Tattoo",
  "Scar",
  "Long Hair",
  "Flowing Hair",
  "Windswept Hair",
  "Short Hair",
  "Bob Hair",
  "Messy Hair",
  "Ponytail",
  "Topknot",
  "Braided Hair",
  "Pixie Hair",
  "Parted Hair",
  "Wavy Hair",
  "Tied Hair",
  "Cowlick Hair",
  "Bald",
  "Long Beard",
  "Full Beard",
  "Stubble",
  "High Curls",
  "Swept Undercut",
  "Loc Bun",
  "Shaggy Hair",
  "Long Fringe",
  "Soft Curls",
  "Flame Spikes",
  "High Twist",
  "Tall Spikes",
  "Fan Spikes",
  "Straight Long Hair",
  "Receding Hair",
  "Swept Back Waves",
  "High Volume Curls",
  "Bowl Cut",
  "Twin Braids",
  "Shaved Topknot",
  "Receding Side Part",
  "Low Ponytail",
  "Center Part",
  "Afro Hair",
  "Loose Locs",
  "Twin Buns",
  "Spiked Topknot",
  "Shaved Crown Knot",
  "Mohawk",
  "Tousled Fringe",
  "Long Braids",
  "High Long Ponytail",
  "Folded Bun",
  "Waist Length Hair",
  "Slicked Long Hair",
  "Pointed Beard",
  "Trimmed Beard",
  "Chin Stubble",
  "Straight Moustache",
  "Bushy Beard",
  "Chinstrap Goatee",
  "Boxed Goatee",
  "Sideburn Goatee",
  "Short Boxed Beard",
  "Flared Beard",
  "Rounded Beard",
  "Handlebar Moustache",
  "Pointed Goatee",
  "Long Pointed Beard",
  "Forked Beard",
  "Short Chin Beard",
  "Mutton Chops",
  "Wide Beard",
  "Chevron Moustache",
  "Thin Moustache",
  "Horseshoe Moustache",
  "Short Goatee",
  "Braided Beard",
  "Jawline Beard",
  "Angular Beard",
] as const;
export type Attribute = (typeof attributes)[number];

export const colors = [
  "Blonde",
  "Black",
  "Brown",
  "Blue",
  "Red",
  "White",
  "Gray",
] as const;
export type Color = (typeof colors)[number];
/** Eye palettes use iris names independently of hair dyes. */
export const eyeColors = [
  "Amber",
  "Black",
  "Brown",
  "Blue",
  "Green",
  "Red",
  "White",
  "Gray",
] as const;
export const faceShapes = [
  "Soft features",
  "Hard features",
  "Sharp features",
  "Small features",
  "Mature features",
  "Round features",
] as const;
export const hairstyles = [
  "Short Hair",
  "Long Hair",
  "Flowing Hair",
  "Windswept Hair",
  "Bob Hair",
  "Messy Hair",
  "Ponytail",
  "Topknot",
  "Braided Hair",
  "Pixie Hair",
  "Parted Hair",
  "Wavy Hair",
  "Tied Hair",
  "Cowlick Hair",
  "High Curls",
  "Swept Undercut",
  "Loc Bun",
  "Shaggy Hair",
  "Long Fringe",
  "Soft Curls",
  "Flame Spikes",
  "High Twist",
  "Tall Spikes",
  "Fan Spikes",
  "Straight Long Hair",
  "Receding Hair",
  "Swept Back Waves",
  "High Volume Curls",
  "Bowl Cut",
  "Twin Braids",
  "Shaved Topknot",
  "Receding Side Part",
  "Low Ponytail",
  "Center Part",
  "Afro Hair",
  "Loose Locs",
  "Twin Buns",
  "Spiked Topknot",
  "Shaved Crown Knot",
  "Mohawk",
  "Tousled Fringe",
  "Long Braids",
  "High Long Ponytail",
  "Folded Bun",
  "Waist Length Hair",
  "Slicked Long Hair",
  "Bald",
] as const;
export const facialHairStyles = [
  "None",
  "Long Beard",
  "Full Beard",
  "Stubble",
  "Pointed Beard",
  "Trimmed Beard",
  "Chin Stubble",
  "Straight Moustache",
  "Bushy Beard",
  "Chinstrap Goatee",
  "Boxed Goatee",
  "Sideburn Goatee",
  "Short Boxed Beard",
  "Flared Beard",
  "Rounded Beard",
  "Handlebar Moustache",
  "Pointed Goatee",
  "Long Pointed Beard",
  "Forked Beard",
  "Short Chin Beard",
  "Mutton Chops",
  "Wide Beard",
  "Chevron Moustache",
  "Thin Moustache",
  "Horseshoe Moustache",
  "Short Goatee",
  "Braided Beard",
  "Jawline Beard",
  "Angular Beard",
] as const;

export const skin_colors = ["Light", "Dark", "Olive", "Albino"] as const;
export type SkinColor = (typeof skin_colors)[number];
export const genders = ["Male", "Female", "Other"] as const;
export type Gender = (typeof genders)[number];

const characterColorGroups: Record<"Hair" | "Eyes" | "Skin", readonly string[]> = {
  Hair: [...colors, "Green", "Yellow"].map((color) => `${color} Hair`),
  Eyes: [...eyeColors, "Blonde", "Yellow"].map((color) => `${color} Eyes`),
  // "Alibino" is a misspelling still saved on older accounts.
  Skin: [...skin_colors, "Alibino"].map((color) => `${color} Skin`),
};

// Group order defines the visible choice when older accounts contain conflicting traits.
/** Authored hairstyles available to creation, profile editing and appearance resolution. */
export const hairStyleProfiles = {
  "Long Hair": "hair-long",
  "Flowing Hair": "hair-flowing",
  "Windswept Hair": "hair-windswept",
  "Short Hair": "hair-short",
  "Bob Hair": "hair-bob",
  "Messy Hair": "hair-messy",
  Ponytail: "hair-ponytail",
  Topknot: "hair-topknot",
  "Braided Hair": "hair-braid",
  "Pixie Hair": "hair-pixie",
  "Parted Hair": "hair-parted",
  "Wavy Hair": "hair-wavy",
  "Tied Hair": "hair-tied",
  "Cowlick Hair": "hair-cowlick",
  "High Curls": "hairstyle-d9e536d1a4",
  "Swept Undercut": "hairstyle-7251f8a3b4",
  "Loc Bun": "hairstyle-f2ef8f82b3",
  "Shaggy Hair": "hairstyle-f445bebee2",
  "Long Fringe": "hairstyle-cb8ad056d8",
  "Soft Curls": "hairstyle-94444cd664",
  "Flame Spikes": "hairstyle-8ce97878bc",
  "High Twist": "hairstyle-21721c1e13",
  "Tall Spikes": "hairstyle-5e22ec20ef",
  "Fan Spikes": "hairstyle-6e7b546d17",
  "Straight Long Hair": "hairstyle-1cfcf00a94",
  "Receding Hair": "hairstyle-cad21f5771",
  "Swept Back Waves": "hairstyle-484f0b39fa",
  "High Volume Curls": "hairstyle-5f92d2db15",
  "Bowl Cut": "hairstyle-303aba658f",
  "Twin Braids": "hairstyle-88aa5bb834",
  "Shaved Topknot": "hairstyle-4b31ae03a3",
  "Receding Side Part": "hairstyle-524853730a",
  "Low Ponytail": "hairstyle-17b4801af2",
  "Center Part": "hairstyle-4368d38073",
  "Afro Hair": "hairstyle-8364558bdd",
  "Loose Locs": "hairstyle-9ccd189326",
  "Twin Buns": "hairstyle-6e8a5a79f9",
  "Spiked Topknot": "hairstyle-1dc4737040",
  "Shaved Crown Knot": "hairstyle-3309a15239",
  Mohawk: "hairstyle-ebae4419ab",
  "Tousled Fringe": "hairstyle-0f8b267b6b",
  "Long Braids": "hairstyle-500b97d6dc",
  "High Long Ponytail": "hairstyle-fc1d81d2e1",
  "Folded Bun": "hairstyle-9f13fc1228",
  "Waist Length Hair": "hairstyle-0f0698794a",
  "Slicked Long Hair": "hairstyle-d76aa40f87",
} as const;
/** Facial hair uses the same dye and exclusive-choice rules as hairstyles. */
export const facialHairStyleProfiles = {
  "Long Beard": "beard-long",
  "Full Beard": "beard-full",
  Stubble: "beard-stubble",
  "Pointed Beard": "facial-hair-f471dfa0a1",
  "Trimmed Beard": "facial-hair-1e7afc3ddf",
  "Chin Stubble": "facial-hair-cfcc85a95c",
  "Straight Moustache": "facial-hair-3a2b9cf917",
  "Bushy Beard": "facial-hair-de1a02c754",
  "Chinstrap Goatee": "facial-hair-effe118bc7",
  "Boxed Goatee": "facial-hair-324a8ee267",
  "Sideburn Goatee": "facial-hair-12125bb5a1",
  "Short Boxed Beard": "facial-hair-6337a0cefb",
  "Flared Beard": "facial-hair-3e688d45cf",
  "Rounded Beard": "facial-hair-e09f21b2fd",
  "Handlebar Moustache": "facial-hair-4883a03413",
  "Pointed Goatee": "facial-hair-9529f249a0",
  "Long Pointed Beard": "facial-hair-3d34587e94",
  "Forked Beard": "facial-hair-e5f850fd49",
  "Short Chin Beard": "facial-hair-69d0a7c875",
  "Mutton Chops": "facial-hair-b7a243f3c1",
  "Wide Beard": "facial-hair-f7aaf985f3",
  "Chevron Moustache": "facial-hair-e1d82fae84",
  "Thin Moustache": "facial-hair-51ec86b55d",
  "Horseshoe Moustache": "facial-hair-119a0467b4",
  "Short Goatee": "facial-hair-ca2f2e3a4b",
  "Braided Beard": "facial-hair-8f664883e2",
  "Jawline Beard": "facial-hair-25b3179928",
  "Angular Beard": "facial-hair-219a8f1e4b",
} as const;
/** Face shapes remain independent of gender and body build. */
export const faceShapeProfiles = {
  "Sharp features": "head-sharp",
  "Hard features": "head-hard",
  "Soft features": "head-soft",
  "Small features": "head-small",
  "Mature features": "head-elderly",
  "Round features": "head-round",
} as const;

const characterAttributeGroups: readonly (readonly string[])[] = [
  ["Bald", ...Object.keys(hairStyleProfiles)],
  Object.keys(faceShapeProfiles),
  Object.keys(facialHairStyleProfiles),
  ...Object.values(characterColorGroups),
];

/** Return mutually exclusive choices, including case-insensitive legacy color rows. */
export const getAttributeGroup = (attribute: string): readonly string[] =>
  characterAttributeGroups.find((group) =>
    group.some((choice) => choice.toLowerCase() === attribute.toLowerCase()),
  ) ?? [attribute];

/** Separate saved palettes from effective traits using the renderer's stable legacy priorities. */
export const getCharacterAttributes = (values: readonly string[]) => {
  const selected = new Set(values.map((value) => value.toLowerCase()));
  const color = (suffix: "Hair" | "Eyes" | "Skin", fallback: string) => {
    return (
      characterColorGroups[suffix]
        .filter((choice) => selected.has(choice.toLowerCase()))
        .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))[0]
        ?.split(" ")[0] ?? fallback
    );
  };
  const traits = new Map<string, string>();
  for (const value of values) {
    const group = getAttributeGroup(value);
    if (Object.values(characterColorGroups).includes(group)) continue;
    const chosen = group.find((choice) => selected.has(choice.toLowerCase())) ?? value;
    traits.set(group[0]!.toLowerCase(), chosen);
  }
  return {
    traits: [...traits.values()],
    Hair: color("Hair", "Black"),
    Eyes: color("Eyes", "Blue").replace(/^(Blonde|Yellow)$/i, "Amber"),
    Skin: color("Skin", "Light"),
  };
};

const reservedUsernames = [...LegacyVillageNames, ...CoreVillages];

// Format-only validator (no reserved-name refine). Used for username inputs
// and result parsing on search/lookup paths so that legacy players who
// registered with a now-reserved name remain searchable and parseable.
export const usernameFormatSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9_]+$/, {
    error: "Alphanumeric and underscores only",
  })
  .min(2)
  .max(12);

// Strict registration validator: rejects reserved names for new sign-ups.
export const usernameSchema = createReservedNameField({
  reserved: reservedUsernames,
  minLength: 2,
  maxLength: 12,
  errorMessage: "This name is reserved.",
});

export const utmSourceSchema = z
  .string()
  .trim()
  .max(64, "UTM source too long")
  .regex(/^[a-zA-Z0-9_\-.]+$/, {
    error:
      "UTM source can only contain letters, numbers, dashes, underscores, and dots",
  })
  .nullish()
  .catch(() => "");

export const registrationSchema = z.strictObject({
  username: usernameSchema,
  gender: z.enum(genders),
  hair_color: z.enum(colors),
  eye_color: z.enum(eyeColors),
  skin_color: z.enum(skin_colors),
  face: z.enum(faceShapes),
  hairstyle: z.enum(hairstyles),
  facialHair: z.enum(facialHairStyles),
  scar: z.boolean(),
  tattoo: z.boolean(),
  starterClothing: starterClothingValidator,
  read_tos: z.literal(true, { error: "Accept the Terms of Service to continue" }),
  read_privacy: z.literal(true, { error: "Accept the Privacy Policy to continue" }),
  read_earlyaccess: z.literal(true, {
    error: "Accept that the game keeps changing to continue",
  }),
  recruiter_userid: z.string().nullish(),
  bloodlineId: z
    .string({ error: "Bloodline selection is required" })
    .min(1, "Bloodline selection is required"),
  musicOn: z.boolean().optional(),
  sfxOn: z.boolean().optional(),
  buttonSfxOn: z.boolean().optional(),
  /** Returning players start with hints only and are offered Express Trials. */
  playedBefore: z.boolean().optional(),
});
export type RegistrationSchema = z.infer<typeof registrationSchema>;

export const userSearchSchema = z.object({
  username: usernameFormatSchema,
});
export type UserSearchSchema = z.infer<typeof userSearchSchema>;

const searchUserResultSchema = z.object({
  userId: z.string(),
  username: usernameFormatSchema,
  avatar: z.url().nullish(),
  rank: z.enum(UserRanks),
  isElder: z.boolean().optional(),
  level: z.number(),
  federalStatus: z.enum(FederalStatuses),
  role: z.enum(UserRoles).optional(),
  isOutlaw: z.boolean().optional(),
  displayTitle: z.string().optional(),
  nRecruited: z.number().nullish(),
  tavernMessages: z.number().nullish(),
  tavernUsernameColor: z.enum(TavernColorPresets).optional(),
  tavernTitleColor: z.enum(TavernColorPresets).optional(),
  village: z
    .object({
      name: z.string(),
      hexColor: z.string(),
      kageId: z.string().nullish(),
    })
    .nullish(),
});
export type UserSearchResult = z.infer<typeof searchUserResultSchema>;

export const getSearchValidator = (props: { max: number }) => {
  return z.object({
    username: usernameFormatSchema,
    users: z.array(searchUserResultSchema).min(1).max(props.max),
  });
};
