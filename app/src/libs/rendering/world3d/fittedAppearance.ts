import { defaultCharacterHead } from "@/libs/characterSprites/appearance";
import { visibleSpriteLayers } from "@/libs/characterSprites/catalog";
import { resolveCharacterFeatures } from "@/libs/characterSprites/features";
import { hasFittedBody } from "@/libs/rendering/world3d/characterRig";
import actions from "@/libs/rendering/world3d/fittedActions.json";
import {
  type FittedAttachment,
  isFittedSlashWeapon,
  isFittedVisage,
  slashWeapons,
  wornFittedAttachments,
} from "@/libs/rendering/world3d/fittedAttachment";
import blades from "@/libs/rendering/world3d/fittedBlades.json";
import blocks from "@/libs/rendering/world3d/fittedBlocks.json";
import { wornFittedParts } from "@/libs/rendering/world3d/fittedClothing";
import {
  clearsRaisedArm,
  crossesGuardStraps,
  volleyStraps,
} from "@/libs/rendering/world3d/fittedCombatLoader";
import {
  fittedMaterialColors,
  fittedSwatch,
  wornFittedDyes,
} from "@/libs/rendering/world3d/fittedDyes";
import { fitEquipment } from "@/libs/rendering/world3d/fittedEquipment";
import { wornFittedFace } from "@/libs/rendering/world3d/fittedFace";
import falls from "@/libs/rendering/world3d/fittedFalls.json";
import {
  canTuckVolleyHair,
  type FittedWardrobe,
  fitsCombatOutfit,
  fitsEncounterStance,
  fitsScarfSlash,
} from "@/libs/rendering/world3d/fittedGuard";
import {
  hairShades,
  isFittedHeadStyle,
  wornFittedBeard,
  wornFittedHair,
} from "@/libs/rendering/world3d/fittedHair";
import { createFittedLook, type FittedLook } from "@/libs/rendering/world3d/fittedLook";
import { wornFittedMarks } from "@/libs/rendering/world3d/fittedMarks";
import punches from "@/libs/rendering/world3d/fittedPunches.json";
import {
  bindFittedThrow,
  drawFittedProjectile,
} from "@/libs/rendering/world3d/fittedThrow";
import throws from "@/libs/rendering/world3d/fittedThrows.json";
import {
  foxTailPants,
  foxTailShorts,
  foxTailSkirt,
  foxTails,
  longFoxEars,
  shortFoxEars,
} from "@/libs/rendering/world3d/foxEquipment";
import { readCharacterModelLibrary } from "@/libs/rendering/world3d/modelLibrary";
import type { CharacterModelSources } from "@/libs/rendering/world3d/modelProfile";
import type { CharacterManifestReference } from "@/validators/characterManifest";
import type { CharacterModelDetail } from "@/validators/characterModel";
import type { CharacterBody, SpriteAppearance } from "@/validators/characterSprites";
/** Apply wardrobe replacements before choosing meshes, dyes and baked markings. */
export const fittedAppearance = (
  saved: SpriteAppearance,
  catalog: Parameters<typeof visibleSpriteLayers>[0],
) => {
  const appearance = { ...saved, layers: fittedLayers(catalog, saved) };
  return resolveLayers(appearance, saved);
};

// Costume profiles supply their own hair cut or leg garment when they replace a slot.
const resolveLayers = (
  visible: SpriteAppearance,
  saved: SpriteAppearance,
  beltDagger = false,
) => {
  const layers = [...visible.layers];
  for (const layer of visible.layers) {
    const id = layer.profile;
    if (id === longFoxEars || id === shortFoxEars) {
      const color = saved.layers.find((part) => part.slot === "hair")?.color ?? "black";
      layers.push({
        slot: "hair",
        profile: id === longFoxEars ? "hair-ponytail" : "hair-short",
        color,
      });
    }
    if (id === foxTailSkirt || id === foxTailPants || id === foxTailShorts) {
      layers.push({
        ...layer,
        slot: "legs",
        profile:
          id === foxTailSkirt ? "skirt" : id === foxTailShorts ? "shorts" : "pants",
        color: layer.color === "prismatic" ? "black" : layer.color,
      });
    }
  }
  const appearance = { ...visible, layers };
  return {
    body: appearance.body,
    face: wornFittedFace(appearance),
    parts: wornFittedParts(appearance),
    hair: wornFittedHair(appearance),
    beard: wornFittedBeard(appearance),
    dyes: wornFittedDyes(appearance),
    attachments: wornFittedAttachments(appearance, beltDagger),
    marks: wornFittedMarks(appearance),
  };
};

// Some equipment shares the same cut with a different assignment of dye channels.
const fittedLayers = (
  catalog: Parameters<typeof visibleSpriteLayers>[0],
  saved: SpriteAppearance,
) => {
  const layers = visibleSpriteLayers(catalog, {
    ...saved,
    layers: saved.layers.map((raw) => {
      // Fixed actor looks can specify a feature by design alone.
      if (raw.slot === "HAIR") return { ...raw, slot: "hair" };
      if (raw.slot) return raw;
      const category = catalog.designs[raw.profile]?.category;
      return category === "hair" || category === "beard"
        ? { ...raw, slot: category }
        : raw;
    }),
  }).map((raw, _index, visible) => {
    // A skinned mask includes its locks and uses the hair palette.
    if (isFittedHeadStyle(raw.profile)) return raw;
    const layer = fittedMaterialColors(
      raw,
      catalog.designs[raw.profile]?.materialPalette,
    );
    const { profile, materialColors: paint } = layer;
    if (
      (profile === "hair-flowing" || profile === "hair-windswept") &&
      visible.some((x) => x.profile === "skeletal-visage")
    )
      return { ...layer, profile: `${profile}-skull` };
    if (profile === "open-travel-kimono" && visible.some((x) => x.profile === "skirt"))
      return { ...layer, profile: "open-travel-kimono-short" };
    if (profile === "trousers-dc67cb83f6")
      return {
        ...layer,
        profile: "panelled-field-trousers",
        materialColors: {
          ...paint,
          metal: paint?.secondary,
          secondary: paint?.leather,
        },
      };
    if (
      profile === "sleeved-segmented-cuirass" &&
      paint?.cloth === "blue" &&
      paint.secondary === "gray"
    )
      return { ...layer, profile: "sleeved-segmented-cuirass-neutral" };
    return layer;
  });
  return fitEquipment(layers, saved.body);
};

/** An unsupported visible layer keeps the whole outfit on the catalogue renderer. */
export const completeFittedAppearance = (
  saved: SpriteAppearance,
  catalog: Parameters<typeof visibleSpriteLayers>[0],
  beltDagger = false,
) => {
  const layers = fittedLayers(catalog, saved);
  const body = layers.find((layer) => layer.slot === "body");
  const head =
    layers.find((layer) => layer.slot === "head") ??
    layers.find(
      (layer) =>
        (isFittedVisage(layer.profile) || isFittedHeadStyle(layer.profile)) &&
        catalog.designs[layer.profile]?.replacementSlots.includes("head"),
    );
  if (!body || !head) return;
  const shell = isFittedVisage(head.profile) || isFittedHeadStyle(head.profile);
  if (!shell && body.color !== head.color && head.color !== "light") return;
  if (
    shell &&
    layers.some(
      (x) =>
        x.slot === "hair" &&
        x.profile !== "hair-flowing-skull" &&
        x.profile !== "hair-windswept-skull",
    )
  )
    return;
  const shadow =
    body.profile === "shadow-body" &&
    body.color === "shadow" &&
    (head.profile === "shadow-head" || shell);
  if (!shadow && body.profile !== "body") return;
  const look = resolveLayers({ ...saved, layers }, saved, beltDagger);
  if (
    !shadow &&
    !shell &&
    !look.face &&
    head.profile !== defaultCharacterHead(saved.body)
  )
    return;
  if (body.color !== "light" && !look.dyes.skin) return;
  if (head.eyes && !fittedSwatch(head.eyes)) return;
  const supported = new Set<string>([
    body.profile,
    head.profile,
    ...look.parts,
    ...look.attachments.map((item) => item.profile),
    ...look.marks.map((item) => item.profile),
  ]);
  // Full-length tips cross a hooded cloak on either shoulder, or a male tail
  // on the right. The miniature replica has its own mount clear of the fabric.
  if (saved.body === "male") {
    const tail = foxTails.some((profile) => supported.has(profile));
    for (const { profile, socket } of look.attachments) {
      if (profile !== "bow" && profile !== "saber") continue;
      if (socket !== "LeftStow" && socket !== "RightStow") continue;
      if (supported.has("hooded-cloak") || (tail && socket === "RightStow")) return;
    }
  }
  if (look.dyes.glow) {
    supported.add("glowing-eyes");
    if (supported.has("hood-sack")) delete look.dyes.glow;
  }
  if (look.beard && hairShades(look.beard.color)) supported.add(look.beard.profile);
  if (look.hair) {
    if (!hairShades(look.hair.color)) return;
    supported.add(look.hair.profile);
  }
  for (const layer of layers) {
    if (!supported.has(layer.profile)) return;
    if (layer === body || layer === head) continue;
    if (
      layer.color === "prismatic" &&
      (layer.profile === longFoxEars ||
        layer.profile === shortFoxEars ||
        layer.profile === foxTailPants ||
        layer.profile === foxTailShorts ||
        layer.profile === foxTailSkirt)
    )
      continue;
    if (layer.slot === "hair" || layer.slot === "beard") {
      if (!hairShades(layer.color)) return;
    } else if (layer.color !== "original" && !fittedSwatch(layer.color)) return;
  }
  return look;
};

let baseline: ReturnType<typeof readCharacterModelLibrary> | undefined;

// Share the immutable wardrobe across a crowd. Revised designs still come from each scene.
const fittedLibrary = () => {
  if (!baseline) {
    const loading = readCharacterModelLibrary(AbortSignal.timeout(30_000));
    baseline = loading;
    void loading.catch(() => {
      if (baseline === loading) baseline = undefined;
    });
  }
  return baseline;
};

/** Resolve saved layers against the available fitted designs before acquiring a rig. */
export const readFittedAppearance = async (
  saved: SpriteAppearance,
  signal: AbortSignal,
  sources?: CharacterModelSources,
  beltDagger = false,
) => {
  if (!hasFittedBody(saved)) return;
  signal.throwIfAborted();
  const [library, references] = await Promise.all([fittedLibrary(), sources?.()]);
  signal.throwIfAborted();
  const available = (id: string) =>
    Object.hasOwn(library.designs, id) &&
    (!references || Object.hasOwn(references, id));
  const appearance = resolveCharacterFeatures(
    saved,
    available,
    (id) => references?.[id] === null,
  );
  const ids = new Set(["body", ...appearance.layers.map((layer) => layer.profile)]);
  let revisions: [string, CharacterManifestReference][] | undefined;
  // An explicit null awaits publication. An omitted design is unavailable on this scene.
  for (const id of ids) {
    if (!available(id)) return;
    const revision = references?.[id];
    if (
      revision?.format === "model" &&
      revision.sha256 !== library.references[id]?.manifest.sha256
    ) {
      revisions ??= [];
      revisions.push([id, revision]);
    }
  }
  const look = completeFittedAppearance(appearance, library, beltDagger);
  if (!look || !revisions) return look;
  // Load the outfit catalogue only when a scene overrides an otherwise supported look.
  const { matchesFittedRevision } = await import(
    "@/libs/rendering/world3d/fittedModelReferences"
  );
  signal.throwIfAborted();
  const checks = await Promise.all(
    revisions.flatMap(([id, revision]) => {
      const colors = appearance.layers
        .filter((layer) => layer.profile === id)
        .map((layer) => layer.color);
      // The base rig is also required by looks with a replacement body.
      if (!colors.length) colors.push("original");
      return colors.map((color) =>
        matchesFittedRevision(id, revision, color, library.references[id]?.manifest),
      );
    }),
  );
  signal.throwIfAborted();
  if (checks.every(Boolean)) return look;
};

/** Standing height in metres used to frame the selected body. */
export const fittedHeight = (body: CharacterBody) => (body === "male" ? 1.81 : 1.71);

type PortraitMotion =
  | "stand"
  | "idle"
  | "walk"
  | "combat"
  | "die"
  | "punch"
  | "block"
  | "spellcast"
  | "hurt"
  | "slash"
  | "thrust"
  | "throw";

const guardWeapons = new Set<string>([
  "axe",
  "bow",
  "club",
  "dagger",
  "fan",
  "flail",
  "hachiwara",
  "katana",
  "paired-daggers",
  "saber",
  "sickle",
  "spear",
  "sword",
  "trident",
  "weapon-a40f5c2bc7",
  "whip",
]);

const blockedSlashHeadwear = new Set<string>([
  "headwear-85d99e4047",
  "headwear-67c0b038be",
  "hood-sack",
  "cross-visor",
]);
const blockedSlashParts = new Set<string>([
  "backwear-a82035900a",
  "road-shoulders",
  "field-sash-pouch",
  "reef-pauldrons",
]);

const bladeProfiles = { Slash: slashWeapons, Thrust: ["dagger"] } as const;

const carriedBlade = (
  items: readonly FittedAttachment[],
  clip: keyof typeof bladeProfiles,
) => {
  if (clip === "Slash") {
    const saber = items.find(
      (p) =>
        (p.socket === "LeftStow" || p.socket === "RightStow") &&
        p.profile === "saber" &&
        p.mainHand,
    );
    if (saber) return saber;
  }
  for (const profile of bladeProfiles[clip]) {
    const match =
      items.find((item) => item.profile === profile && item.socket === "RightStow") ??
      items.find((item) => item.profile === profile && item.socket === "LeftStow") ??
      items.find((item) => item.profile === profile && item.socket === "WaistStow");
    if (match) return match;
  }
};

/** Draw one matching blade. Preserve the opposite weapon, spare and their dyes. */
export const drawFittedBlade = (
  items: readonly FittedAttachment[],
  clip: keyof typeof bladeProfiles,
) => {
  const blade = carriedBlade(items, clip);
  return items.map(
    (item): FittedAttachment =>
      item === blade && (isFittedSlashWeapon(item) || item.profile === "dagger")
        ? { ...item, socket: "RightHand" }
        : item,
  );
};

// The raised hand passes the brow while the opposite shoulder rotates
// under the stowed weapons. Long hair can catch the grip or bowstring.
const clearsInwardBlock = (
  attachments: readonly FittedAttachment[],
  wardrobe?: FittedWardrobe,
) =>
  !wardrobe?.parts.includes("cooper-regalia") &&
  attachments.every(({ socket, profile }) => {
    switch (socket) {
      case "Head":
        return profile !== "headwear-1937fffde3";
      case "Hips":
        return !foxTails.includes(profile);
      case "RightForeArm":
        // The small shield sits outside the wrist. The long scabbards
        // cross the back as that shoulder turns inward.
        return (
          profile === "shield" &&
          !!wardrobe?.parts.includes("pants") &&
          !attachments.some(
            (item) =>
              item.profile === "beard-long" ||
              (item.socket === "RightStow" &&
                (item.profile === "katana" || item.profile === "sword")),
          )
        );
      case "LeftForeArm":
        return true;
      case "LeftStow":
        return (
          profile !== "bow" || (!!wardrobe && wardrobe.hair?.profile !== "hair-long")
        );
      case "RightStow":
        if (profile === "hachiwara") return false;
        if (profile === "dagger") {
          if (!wardrobe || wardrobe.hair?.profile === "hairstyle-1cfcf00a94")
            return false;
          // A short sheath can rest clear of the hip when the raised
          // mount lacks a belt. Preserve the guard strap where it fits.
          return (
            wardrobe.body === "male" ||
            ((wardrobe.parts.includes("shirt") || wardrobe.parts.includes("leather")) &&
              wardrobe.parts.includes("pants") &&
              (!wardrobe.parts.includes("belt") ||
                !fitsCombatOutfit({ ...wardrobe, attachments })))
          );
        }
        return wardrobe?.body === "male" || !["sword", "katana"].includes(profile);
      default:
        return false;
    }
  });

// The rear fist tucks below the chin. As the torso turns, the lead arm
// passes the hair and the opposite shoulder swings under the right stow.
const blockedJabHeadwear = new Set<string>([
  "facial-hair-e5f850fd49",
  "facial-hair-f471dfa0a1",
  "headwear-1937fffde3",
  "cask-visage",
  "cross-visor",
  "lynx-cowl",
  "thatch-hat",
  "tide-cowl",
]);

// Gather loose locks behind the collar before the forearm crosses the chest.
const tuckedJab = (
  attachments: readonly FittedAttachment[],
  wardrobe: FittedWardrobe,
) =>
  !clearsRaisedArm(wardrobe.hair) &&
  canTuckVolleyHair(wardrobe) &&
  wardrobe.parts.includes("shirt") &&
  wardrobe.parts.includes("pants") &&
  !wardrobe.parts.includes("scarf") &&
  attachments.every(
    ({ profile }) =>
      profile === "shuriken" ||
      profile === "beard-full" ||
      (profile === "beard-long" &&
        wardrobe.body === "male" &&
        wardrobe.hair?.profile === "hairstyle-9ccd189326" &&
        !wardrobe.parts.includes("necklace") &&
        !wardrobe.parts.includes("beads")),
  );

const clearsJab = (
  attachments: readonly FittedAttachment[],
  { body, hair, parts }: FittedWardrobe,
  fittedPlate = false,
) => {
  if (
    // The stiff stole turns upright with the upper spine on the forward lean.
    parts.includes("crosswind-stole") ||
    (!fittedPlate && body === "female" && parts.includes("plate")) ||
    !clearsRaisedArm(hair) ||
    ((parts.includes("armarmour") || parts.includes("wrapped-forearm-plates")) &&
      (parts.includes("lacquer-pauldrons") || parts.includes("quill-mantle")))
  )
    return false;
  return attachments.every(({ socket, profile }) => {
    switch (socket) {
      case "Head":
        // The chin clears a plain collar. Beads and raised neckwear catch
        // the lower strands as the fist draws back.
        if (profile === "beard-long")
          return (
            parts.includes("shirt") &&
            parts.includes("pants") &&
            !parts.includes("beads") &&
            !parts.includes("necklace") &&
            !parts.includes("scarf")
          );
        if (profile === "field-cowl")
          return (
            !parts.includes("backwear-a82035900a") &&
            attachments.some((item) => item.profile === "mask")
          );
        return !blockedJabHeadwear.has(profile);
      case "LeftStow":
        return profile !== "bow" || hair?.profile !== "hair-long";
      case "RightStow":
        if (profile === "hachiwara" || (body === "female" && profile === "sword"))
          return false;
        if (profile === "dagger" && hair?.profile === "hair-long") return false;
        return (
          hair?.profile !== "hairstyle-1cfcf00a94" ||
          (profile !== "dagger" && profile !== "katana")
        );
      case "ReplicaStow":
      case "WaistStow":
      case "RightHand":
      case "LeftHand":
        return false;
      default:
        return true;
    }
  });
};

// A folded bow on the left shoulder or below a shield uses the low
// strap. On the short belt the knife also needs to stay below the buckle.
const lowStrap = (
  motion: "punch" | "block",
  attachments: readonly FittedAttachment[],
  wardrobe: FittedWardrobe,
) =>
  wardrobe.body === "female" &&
  (attachments.some(
    ({ socket, profile }) =>
      profile === "bow" && (socket === "LeftStow" || socket === "ReplicaStow"),
  ) ||
    (motion === "block" &&
      wardrobe.parts.includes("shorts") &&
      attachments.some(
        ({ socket, profile }) => socket === "RightStow" && profile === "dagger",
      )));

// Use the fighter's raised guard mounts where the ordinary strap catches
// a turning shoulder or loose hair. Keep collar and headgear checks intact.
const fitsGuardStraps = (
  motion: "punch" | "block",
  attachments: readonly FittedAttachment[],
  wardrobe?: FittedWardrobe,
) => {
  if (!wardrobe) return false;
  const plate = wardrobe.parts.includes("plate");
  const outfit = { ...wardrobe, attachments };
  // These trims share the guard's chin pivot. The long beard needs
  // its lower edge above the collar as the arm comes back in.
  if (motion === "punch" && wardrobe.body === "male") {
    const trim = attachments.some(
      ({ profile }) =>
        profile === "facial-hair-e5f850fd49" || profile === "facial-hair-f471dfa0a1",
    );
    const long = attachments.some(({ profile }) => profile === "beard-long");
    if (
      (trim || long) &&
      wardrobe.parts.includes("pants") &&
      !wardrobe.parts.includes("scarf") &&
      clearsRaisedArm(wardrobe.hair)
    ) {
      if (
        trim &&
        wardrobe.parts.includes("shirt") &&
        !wardrobe.parts.includes("beads") &&
        !wardrobe.parts.includes("necklace")
      )
        return fitsCombatOutfit(outfit);
      if (long && (plate || wardrobe.parts.includes("kitsune-armor")))
        return fitsCombatOutfit(outfit);
      if (long && wardrobe.parts.includes("hooded-cloak"))
        return fitsCombatOutfit(outfit, "drawn");
      if (
        long &&
        wardrobe.parts.includes("shirt") &&
        wardrobe.parts.includes("beads") &&
        wardrobe.parts.includes("belt") &&
        attachments.some(({ profile }) => profile === "sword")
      )
        return fitsCombatOutfit(outfit);
    }
  }
  if (
    !plate &&
    !wardrobe.parts.includes("leather") &&
    !wardrobe.parts.includes("shirt") &&
    !wardrobe.parts.includes("kitsune-armor")
  )
    return false;
  const plateJab = motion === "punch" && plate && wardrobe.body === "female";
  if (
    !plateJab &&
    !attachments.some(
      ({ socket }) =>
        socket === "RightStow" || socket === "LeftStow" || socket === "ReplicaStow",
    )
  )
    return false;
  // Without a belt the outside sickle lifts off the plate as the torso turns.
  if (
    motion === "block" &&
    plate &&
    !wardrobe.parts.includes("belt") &&
    attachments.some(
      ({ socket, profile }) => socket === "LeftStow" && profile === "sickle",
    )
  )
    return false;
  if (motion === "punch") {
    const head = attachments.filter(({ socket }) => socket === "Head");
    if (!clearsJab(head, wardrobe, plateJab)) return false;
  } else if (
    // The raised strap brings the scabbard too close to the unbelted hip.
    wardrobe.body === "female" &&
    !wardrobe.parts.includes("belt") &&
    attachments.some(
      ({ socket, profile }) => socket === "RightStow" && profile === "dagger",
    )
  )
    return false;

  if (fitsCombatOutfit(outfit)) return true;

  // Stationary poses also fit the layered bow and blade harnesses.
  // Limit them to known combinations with the same belt and armour.
  const belt = wardrobe.parts.includes("belt");
  const right = attachments.find(({ socket }) => socket === "RightStow")?.profile;
  const left = attachments.find(({ socket }) => socket === "LeftStow")?.profile;
  if (
    !belt &&
    !wardrobe.parts.includes("skirt") &&
    !(left && right) &&
    !(right === "hachiwara" && wardrobe.parts.includes("scarf"))
  )
    return false;
  if (
    plateJab &&
    wardrobe.parts.includes("scarf") &&
    !(right === "spear" && left === "paired-daggers")
  )
    return false;
  if (wardrobe.body === "female" && left === "bow" && (!belt || !right)) return false;
  return fitsCombatOutfit(outfit, "volley") || fitsCombatOutfit(outfit, "drawn");
};

/** Each action requires free hands and clearance at the occupied mounts. */
export const fittedPortraitClip = (
  animation: PortraitMotion,
  attachments: readonly FittedAttachment[],
  wardrobe?: FittedWardrobe,
) => {
  if (animation === "die")
    return wardrobe && fitsCombatOutfit({ ...wardrobe, attachments })
      ? "Die"
      : undefined;
  if (animation === "walk") return "Walk";
  if (animation === "stand" || animation === "idle") return "Idle";
  if (animation === "punch") {
    if (
      !wardrobe ||
      (!clearsJab(attachments, wardrobe) &&
        !tuckedJab(attachments, wardrobe) &&
        !fitsGuardStraps(animation, attachments, wardrobe))
    )
      return;
    if (fitsEncounterStance(animation, attachments, wardrobe)) return "Punch";
  }
  if (
    (animation === "combat" || animation === "hurt") &&
    fitsEncounterStance(animation, attachments, wardrobe)
  )
    return animation === "combat" ? "Unarmed" : "Hurt";
  if (animation === "slash") {
    // At the top of the swing, tall collars can catch a visor or the
    // raised arm. The off hand also sweeps the waist during recovery.
    if (
      attachments.some(({ profile }) => blockedSlashHeadwear.has(profile)) ||
      wardrobe?.parts.some((part) => blockedSlashParts.has(part))
    )
      return;
    if (wardrobe && attachments.some((part) => part.profile === "long-field-scarf"))
      return fitsScarfSlash(wardrobe, attachments) ? "Slash" : undefined;
  }
  const occupied = new Set<string>();
  for (const { socket, profile } of attachments) {
    if (socket === "Head") continue;
    // A tail and thrown equipment share the parent bone but not a mount.
    const mount = socket === "Hips" && foxTails.includes(profile) ? "tail" : socket;
    if (occupied.has(mount)) return;
    occupied.add(mount);
    switch (mount) {
      case "LeftStow":
      case "RightStow":
        if (
          !guardWeapons.has(profile) &&
          !(animation === "slash" && profile === "great-katana")
        )
          return;
        break;
      case "Hips":
        if (profile !== "shuriken" && profile !== "weapon-c8b41947d7") return;
        break;
      case "LeftForeArm":
        if (profile !== "weapon-f08fab6aa1") return;
        break;
      case "RightForeArm":
        if (profile !== "shield") return;
        break;
      case "tail":
      case "WaistStow":
      case "ReplicaStow":
        break;
      default:
        return;
    }
  }
  if (
    occupied.has("WaistStow") &&
    !(occupied.has("LeftStow") && occupied.has("RightStow"))
  )
    return;
  if (animation === "slash") {
    if (
      wardrobe?.hair?.profile === "hairstyle-0f0698794a" &&
      wardrobe.parts.includes("duelist-tails")
    )
      return;
    if (carriedBlade(attachments, "Slash")) return "Slash";
    // The generic melee action uses the knife thrust when a dagger is the
    // only weapon. A second strap still needs an explicit choice of attack.
    if (
      occupied.has("LeftStow") !== occupied.has("RightStow") &&
      carriedBlade(attachments, "Thrust")
    )
      return "Thrust";
    return;
  }
  if (animation === "thrust")
    return carriedBlade(attachments, "Thrust") ? "Thrust" : undefined;
  if (animation === "throw") return occupied.has("Hips") ? "Throw" : undefined;
  if (animation === "punch") return "Punch";
  if (animation === "block")
    return clearsInwardBlock(attachments, wardrobe) ||
      fitsGuardStraps(animation, attachments, wardrobe)
      ? "Block"
      : undefined;
  if (animation === "spellcast") return "Spellcast";
  if (animation === "hurt") return "Hurt";
  return "Unarmed";
};

/** Assemble the requested preview pose with the same fit and detail rules as the live actor. */
export const loadFittedPortrait = async (
  appearance: SpriteAppearance,
  animation: PortraitMotion,
  detail: CharacterModelDetail,
  signal: AbortSignal,
  sources?: CharacterModelSources,
  invalidate?: () => void,
) => {
  // Fall previews use the same belt and release paths as a stowed fighter.
  const beltDagger = animation === "die" && appearance.body === "male";
  const look = await readFittedAppearance(appearance, signal, sources, beltDagger);
  if (!look) return;
  const name = fittedPortraitClip(animation, look.attachments, look);
  if (!name) return;
  let actionClips: FittedLook["actionClips"];
  let attachments: readonly FittedAttachment[] = look.attachments;
  if (name === "Slash" || name === "Thrust") {
    actionClips = blades[look.body];
    attachments = drawFittedBlade(look.attachments, name);
  } else if (name === "Throw") {
    actionClips = throws[look.body];
    attachments = look.attachments.map(drawFittedProjectile);
  } else if (name === "Die") {
    actionClips = falls[look.body];
  } else if (name === "Punch") {
    actionClips = punches[look.body];
  } else if (name === "Block") {
    actionClips = blocks[look.body];
  } else if (name === "Spellcast" || name === "Hurt") {
    actionClips = actions[look.body];
  }
  const portraitGuard =
    (name === "Punch" && !clearsJab(attachments, look)) ||
    (name === "Block" && !clearsInwardBlock(attachments, look));
  const guardStraps =
    portraitGuard && !lowStrap(name === "Punch" ? "punch" : "block", attachments, look);
  if ((name === "Die" || guardStraps) && crossesGuardStraps(look.body, attachments))
    attachments = volleyStraps(attachments, look.hair?.profile, look.body);
  const fitted = await createFittedLook(
    {
      ...look,
      hairFit:
        name === "Punch" && tuckedJab(look.attachments, look) ? "tucked" : undefined,
      attachments,
      baseMotion:
        name === "Unarmed"
          ? "guard"
          : name === "Idle" || name === "Walk"
            ? "travel"
            : undefined,
      actionClips,
      portraitGuard,
      plateJab:
        name === "Punch" && look.body === "female" && look.parts.includes("plate"),
      beardHeight:
        name === "Punch" && attachments.some(({ profile }) => profile === "beard-long")
          ? fittedHeight(look.body)
          : undefined,
      combatHeight: name === "Die" || guardStraps ? fittedHeight(look.body) : undefined,
      stowMotion: name === "Hurt" || name === "Spellcast" ? name : undefined,
    },
    detail,
    signal,
    invalidate,
  );
  const clip = fitted.animations.find((item) => item.name === name);
  if (signal.aborted || !clip) {
    fitted.dispose();
    signal.throwIfAborted();
    throw new Error("Missing portrait clip");
  }
  const root = fitted.scene;
  root.scale.setScalar(fittedHeight(look.body));
  let projectile: ReturnType<typeof bindFittedThrow> | undefined;
  try {
    if (name === "Throw")
      projectile = bindFittedThrow(root, look.body, clip, fitted.sampleGarment);
  } catch (error) {
    fitted.dispose();
    throw error;
  }
  return {
    root,
    clip,
    skeleton: fitted.skeleton,
    setProjection: (pixels: number) => fitted.setDetail(detail, pixels),
    sampleGarment: (time = 0, framing = false) => {
      if (name === "Die") fitted.sampleGarment(time / clip.duration, "fall", "die");
      else
        fitted.sampleGarment(
          time / clip.duration,
          "feet",
          name === "Punch"
            ? "punch"
            : name === "Block" && guardStraps
              ? "block"
              : undefined,
        );
      // Frame the body and held equipment. Flight continues beyond the portrait.
      projectile?.(framing ? 0 : time);
    },
    dispose: () => {
      root.removeFromParent();
      fitted.dispose();
    },
  };
};
