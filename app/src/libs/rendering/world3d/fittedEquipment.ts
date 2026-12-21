import type { CharacterBody, SpriteLayer } from "@/validators/characterSprites";

/** Resolve shared cuts and combined shells from the visible, dyed equipment. */
export const fitEquipment = (layers: SpriteLayer[], body: CharacterBody) => {
  const dressed = fitFrostGuard(fitCowl(layers, body));
  const cut = fitEnclosedMask(fitEmberArmour(dressed)).map(fitCoordinatedLayer);
  return fitAccessories(fitLacqueredPlates(cut));
};

const signatureGear = [
  {
    profile: "moon-crescent",
    requires: ["tide-regalia", "crown"],
    replace: "elemental-staff",
  },
  {
    profile: "solstice-wheel",
    requires: ["clockwork-robe", "mask"],
    replace: "jewel-staff",
  },
  {
    profile: "dune-trident",
    requires: ["lacquer-pauldrons", "ridged-guard-visor"],
    replace: "caged-crystal-staff",
  },
  {
    profile: "warden-key",
    requires: ["votive-cuirass", "chapel-helm"],
    replace: "caged-crystal-staff",
  },
  {
    profile: "conductor-fork",
    requires: ["court-tailcoat"],
    replace: "resonance-fork",
  },
  {
    profile: "gallery-frame",
    requires: ["court-tailcoat", "skeletal-visage", "hair-windswept-skull"],
  },
  { profile: "cask-hammer", requires: ["cellar-apron", "skeletal-visage"] },
  {
    profile: "swept-katana",
    requires: [
      "long-sleeved-field-coat",
      "belt-double",
      "hair-low-knot",
      "beard-trimmed",
    ],
  },
  {
    profile: "night-hooks",
    requires: [
      "field-cowl",
      "sleeved-segmented-cuirass",
      "left-lapped-pauldron",
      "long-field-scarf",
      "scarf",
    ],
  },
  {
    profile: "silk-reaper",
    requires: ["cloak", "long-field-scarf"],
    replace: "sickle",
  },
  {
    profile: "salvage-reel",
    requires: ["kerchief", "long-sleeved-field-wrap", "field-sash-pouch"],
  },
  { profile: "crown-tags", requires: ["ragged-wrap-tunic"], replace: "seal-card-fan" },
  {
    profile: "scribe-tablet",
    requires: ["long-sleeved-field-wrap"],
    replace: "scribe-kit",
  },
  {
    profile: "reed-basket",
    requires: ["conical-travel-hat"],
    replace: "industrial-tank-pack",
  },
  {
    profile: "prism-gauge",
    requires: ["industrial-tank-pack", "inspection-canister", "ampoule-toolcase"],
  },
  {
    profile: "furnace-gauge",
    requires: ["industrial-tank-pack", "caged-crystal-staff", "foundry-crucible"],
  },
] as const;
const quillMantles = [
  {
    requires: [
      "close-segmented-armour",
      "frayed-shoulder-mantle",
      "plain-travel-cloak",
    ],
    palette: ["black", "black", "gray"],
  },
  {
    requires: ["edged-field-coat", "frayed-shoulder-mantle"],
    palette: ["brown", "black", "gray"],
  },
  {
    requires: ["icebranch-crown", "frayed-shoulder-mantle"],
    palette: ["white", "blue", "silver"],
  },
] as const;

const rangerPalette = (has: (id: string) => boolean) => {
  if (has("ragged-wrap-tunic") && has("neck-wrap")) {
    if (has("notched-field-blade")) return ["brown", "black", "brown"] as const;
    if (has("archer-quiver")) return ["gray", "black", "brown"] as const;
  }
  if (has("field-cowl") && has("long-sleeved-field-coat")) {
    if (has("leaf-spear")) return ["#676739", "green", "gold"] as const;
    if (has("fingerless-gloves")) return ["#393454", "black", "#765d9d"] as const;
  }
};

const duelistPalette = (has: (id: string) => boolean) => {
  if (has("katana")) {
    if (has("sash") && (has("sleeved-segmented-cuirass") || has("open-travel-kimono")))
      return ["red", "black", "gold"] as const;
    if (has("left-lapped-pauldron") && has("long-field-scarf")) {
      if (has("long-sleeved-field-wrap")) return ["white", "black", "red"] as const;
      if (has("brawler-wrap-tunic") || has("long-sleeved-field-coat"))
        return ["black", "red", "gold"] as const;
    }
  }
  if (
    has("left-lapped-pauldron") &&
    has("sword") &&
    has("frayed-shoulder-mantle") &&
    has("close-segmented-armour")
  )
    return ["black", "red", "silver"] as const;
};

// Select compatible mounts from the assembled outfit so a change of weapon
// or garment also removes any hardware that depends on its clearance.
const fitAccessories = (layers: SpriteLayer[]) => {
  const profiles = new Set(layers.map((x) => x.profile));
  const has = (id: string) => profiles.has(id);
  const gear = signatureGear.find(
    (rule) => (!("replace" in rule) || has(rule.replace)) && rule.requires.every(has),
  );
  const tails = duelistPalette(has);
  const fringe = rangerPalette(has);
  const stole =
    has("paired-katana") && has("scarf") && has("tunic-aad010a02b")
      ? (["orange", "black", "gold"] as const)
      : has("long-sleeved-field-coat") &&
          has("fingerless-gloves") &&
          has("belt-double") &&
          has("neck-wrap")
        ? (["red", "black", "brown"] as const)
        : undefined;
  const road =
    has("katana") &&
    has("conical-travel-hat") &&
    has("tunic-43ca6c36b9") &&
    !has("long-field-scarf") &&
    !layers.some((x) => x.slot === "SHOULDERS");
  const shins =
    has("tunic-08a834ade5") && has("studded-war-club") && !has("bound-shin-guards");
  const mantle =
    has("frayed-shoulder-mantle") &&
    !layers.some(
      (x) => x.slot === "SHOULDERS" && x.profile !== "frayed-shoulder-mantle",
    ) &&
    quillMantles.find((rule) => rule.requires.every(has));
  const faceWrap =
    has("tunic-aad010a02b") &&
    has("headband") &&
    !has("mask") &&
    !layers.some((x) => x.slot === "FACE") &&
    layers.find((x) => x.profile === "scarf");
  if (!gear && !tails && !mantle && !fringe && !stole && !road && !shins && !faceWrap)
    return layers;
  const fitted = [...layers];
  if (faceWrap)
    fitted.push({
      profile: "mask",
      slot: "FACE",
      color: stole ? "black" : faceWrap.color,
    });
  if (gear) {
    const piece = { profile: gear.profile, color: "gray" } as const;
    if ("replace" in gear) {
      const index = fitted.findIndex((x) => x.profile === gear.replace);
      fitted[index] = { slot: fitted[index]?.slot, ...piece };
    } else fitted.push(piece);
  }
  if (road)
    fitted.push({
      profile: "road-shoulders",
      slot: "SHOULDERS",
      color: "brown",
      materialColors: { metal: "brown", cloth: "black", trim: "gold" },
    });
  if (shins)
    fitted.push({
      profile: "bound-shin-guards",
      color: "brown",
      materialColors: { metal: "brown", leather: "gold" },
    });
  const drape = tails ?? fringe ?? stole;
  if (drape) {
    const [cloth, secondary, trim] = drape;
    fitted.push({
      profile: tails ? "duelist-tails" : fringe ? "ranger-fringe" : "crosswind-stole",
      color: cloth,
      materialColors: { cloth, secondary, trim },
    });
  }
  if (mantle) {
    const [metal, cloth, trim] = mantle.palette;
    fitted.push({
      profile: "quill-mantle",
      slot: "SHOULDERS",
      color: metal,
      materialColors: { metal, cloth, trim },
    });
  }
  return fitted;
};

const lacqueredKits = [
  { requires: ["cellar-apron", "skeletal-visage"], palette: ["brown", "red", "gold"] },
  {
    requires: ["paired-katana", "scarf", "tunic-26461ceca3"],
    palette: ["black", "black", "gold"],
    scarf: true,
  },
  {
    requires: ["paired-serpent-pauldrons", "ridged-guard-visor"],
    palette: ["gold", "blue", "white"],
    replace: "paired-serpent-pauldrons",
  },
  { requires: ["tunic-26461ceca3", "headband"], palette: ["red", "black", "red"] },
  {
    requires: ["segmented-field-vest", "long-field-scarf"],
    palette: ["black", "black", "green"],
  },
  {
    requires: ["tunic-499b33e637", "shoulders-4844969b1d", "headband"],
    palette: ["brown", "black", "brown"],
    replace: "shoulders-4844969b1d",
  },
  {
    requires: ["tunic-499b33e637", "shoulders-90ddb9d770", "great-katana"],
    palette: ["black", "red", "red"],
    replace: "shoulders-90ddb9d770",
  },
  { requires: ["votive-cuirass", "chapel-helm"], palette: ["black", "red", "gold"] },
  {
    requires: ["long-sleeved-field-coat", "belt-double", "hair-low-knot"],
    palette: ["black", "black", "gray"],
    belt: "red",
  },
] as const;

const fitLacqueredPlates = (layers: SpriteLayer[]) => {
  const byId = new Map(layers.map((x) => [x.profile, x]));
  const has = (id: string) => byId.has(id);
  const guards = byId.get("field-shoulder-guards");
  if (guards) {
    if (
      has("bell-hammer") ||
      (has("plate") && has("axe") && has("back-polearm")) ||
      (has("close-segmented-armour") && has("headwear-85d99e4047") && has("sword")) ||
      (has("tunic-43ca6c36b9") && has("cinder-sabre")) ||
      (has("sleeved-segmented-cuirass") && has("headwear-67c0b038be") && has("katana"))
    )
      return layers.map((x) =>
        x === guards ? { ...guards, profile: "lacquer-pauldrons" } : x,
      );
    return layers;
  }
  const match = lacqueredKits.find(
    (rule) =>
      rule.requires.every(has) &&
      (!("belt" in rule) || byId.get("belt-double")?.color === rule.belt),
  );
  if (!match) return layers;
  const current = "replace" in match ? byId.get(match.replace) : undefined;
  if (!current && layers.some((x) => x.slot === "SHOULDERS")) return layers;
  const [metal, cloth, trim] = match.palette;
  const plates: SpriteLayer = {
    slot: "SHOULDERS",
    profile: "lacquer-pauldrons",
    color: metal,
    materialColors: { metal, cloth, trim },
  };
  const uniform = current
    ? layers.map((x) => (x === current ? plates : x))
    : [...layers, plates];
  if ("scarf" in match && !has("long-field-scarf"))
    uniform.push({
      profile: "long-field-scarf",
      color: "purple",
      materialColors: { trim: byId.get("scarf")?.color },
    });
  return uniform;
};

const fitEmberArmour = (layers: SpriteLayer[]) => {
  const has = (id: string) => layers.some((x) => x.profile === id);
  const grunt =
    has("flame-aura") &&
    has("hood-sack") &&
    has("headwear-43568c5d3f") &&
    has("tunic-26461ceca3");
  if (!grunt && !has("cinder-mail")) return layers;
  const reaper =
    !grunt &&
    has("skeletal-visage") &&
    has("flame-fists") &&
    has("ragged-serpent-cloak") &&
    has("hood");
  const talon =
    has("field-shoulder-guards") &&
    has("cinder-sabre") &&
    has("frayed-shoulder-mantle");
  if (!grunt && !reaper && !talon) return layers;
  if (!talon && layers.some((x) => x.slot === "SHOULDERS")) return layers;
  const plates: SpriteLayer = {
    slot: "SHOULDERS",
    profile: grunt ? "flare-pauldrons" : "talon-pauldrons",
    color: "black",
    materialColors: {
      metal: "black",
      cloth: "charcoal",
      trim: grunt ? "red" : "ember",
    },
  };
  if (grunt) {
    const uniform = layers
      .filter((x) => x.profile !== "hood-sack" && x.profile !== "glowing-eyes")
      .map((x) =>
        x.profile === "headwear-43568c5d3f"
          ? {
              ...x,
              profile: "ember-cowl",
              color: "black",
              materialColors: { cloth: "black", trim: "red" },
            }
          : x,
      );
    return [...uniform, plates];
  }
  if (reaper) {
    const uniform = layers
      .filter((x) => x.profile !== "hood")
      .map((x) =>
        x.profile === "skeletal-visage"
          ? {
              ...x,
              profile: "pyre-cowl",
              color: "black",
              materialColors: { cloth: "black", trim: "#ed5517" },
            }
          : x,
      );
    const scythe: SpriteLayer = {
      profile: "pyre-scythe",
      color: "black",
      materialColors: { trim: "#f56217" },
    };
    return [...uniform, plates, scythe];
  }
  const hood = layers.find((x) => x.profile === "field-cowl");
  const veil = hood && layers.find((x) => x.profile === "mask");
  return layers
    .filter((x) => x !== veil)
    .map((x) => {
      if (x.profile === "field-shoulder-guards") return plates;
      if (veil && x === hood)
        return {
          ...hood,
          profile: "talon-cowl",
          materialColors: { cloth: "black", trim: "#d03721" },
        };
      return x;
    });
};

const celestialAccessories = new Set([
  "echo-fan",
  "crystal-guardian-armor",
  "jewel-staff",
  "gloves",
  "blossom-wheel",
  "radiant-wheel",
  "elemental-staff",
]);

// A longer hem or flared cuff needs clearance from the rest of the kit.
const fitCoordinatedLayer = (
  layer: SpriteLayer,
  _index: number,
  layers: SpriteLayer[],
) => {
  const { profile, color } = layer;
  if (
    (profile === "plain-travel-cloak" || profile === "field-shoulder-guards") &&
    layers.some((x) => x.profile === "single-shoulder-wrap") &&
    layers.some(
      (x) =>
        x.profile ===
        (profile === "plain-travel-cloak"
          ? "field-shoulder-guards"
          : "plain-travel-cloak"),
    )
  ) {
    return profile === "plain-travel-cloak"
      ? {
          ...layer,
          profile: "reef-mantle",
          color: "green",
          materialColors: { cloth: "green", secondary: "black", trim: "gold" },
        }
      : {
          ...layer,
          profile: "reef-pauldrons",
          color: "gold",
          materialColors: { metal: "gold", cloth: "green", trim: "silver" },
        };
  }
  if (profile === "beard-stubble" || profile === "hairstyle-484f0b39fa") {
    const has = (id: string) => layers.some((x) => x.profile === id);
    const headband =
      has("tunic-499b33e637") && has("shoulders-4844969b1d") && has("headband");
    if (profile === "hairstyle-484f0b39fa")
      return headband ? { ...layer, profile: "hairstyle-524853730a" } : layer;
    if (
      headband ||
      (has("tunic-08a834ade5") && has("studded-war-club")) ||
      (has("long-sleeved-field-coat") &&
        has("hair-low-knot") &&
        layers.some((x) => x.profile === "belt-double" && x.color === "red"))
    )
      return { ...layer, profile: "beard-trimmed" };
  }

  if (
    profile === "robe" &&
    layers.some((x) => x.profile === "jewel-staff") &&
    layers.some((x) => x.profile === "mask")
  )
    return { ...layer, profile: "clockwork-robe" };
  if (
    profile === "leather-work-apron" &&
    layers.some((x) => x.profile === "skeletal-visage")
  )
    return { ...layer, profile: "cellar-apron" };
  if (
    profile === "field-shoulder-guards" &&
    layers.some((x) => x.profile === "wind-robe") &&
    layers.some((x) => x.profile === "frost-crescent-cleaver")
  )
    return {
      ...layer,
      profile: "reef-pauldrons",
      color: "white",
      materialColors: { metal: "white", cloth: "blue", trim: "silver" },
    };
  if (profile === "court-coat" && (color === "red" || color === "black"))
    return { ...layer, profile: "court-tailcoat" };
  if (
    profile === "ceremonial-wrap" &&
    layers.some((x) => celestialAccessories.has(x.profile))
  )
    return { ...layer, profile: "celestial-wrap" };
  if (
    profile === "tide-robe" &&
    layers.some((x) => x.profile === "elemental-staff" || x.profile === "tide-trident")
  )
    return { ...layer, profile: "tide-regalia" };
  if (
    profile === "robe" &&
    layers.some((x) => x.profile === "plain-travel-cloak") &&
    layers.some((x) => x.profile === "sash")
  )
    return { ...layer, profile: "pleiades-robe" };
  return layer;
};

const fieldTops = new Set([
  "long-sleeved-field-wrap",
  "spiral-scout-wrap",
  "tunic-aad010a02b",
  "ragged-wrap-tunic",
  "wind-robe",
  "tunic-08a834ade5",
  "long-sleeved-field-coat",
  "edged-field-coat",
  "tunic-43ca6c36b9",
  "sleeved-segmented-cuirass",
  "cinder-mail",
  "ceremonial-wrap",
]);

// Closed cowls replace both cloth layers. Open cowls keep an independent mask.
const fitCowl = (layers: SpriteLayer[], body: CharacterBody) => {
  const head = layers.find((x) => x.slot === "HEAD");
  const face = layers.find((x) => x.slot === "FACE");
  if (!head && face?.profile !== "smooth-face-mask") return layers;
  const hair = layers.find((x) => x.slot === "hair");
  const find = (profile: string) => layers.find((x) => x.profile === profile);
  if (!head) {
    if (
      !face ||
      !find("sleeved-segmented-cuirass") ||
      !find("katana") ||
      (hair?.profile !== "hair-high-spikes" && hair?.profile !== "hair-topknot")
    )
      return layers;
    const trim = find("hanging-side-sash")?.color;
    return layers.map((x) =>
      x === face
        ? { ...face, profile: "fox-visor", materialColors: { cloth: face.color, trim } }
        : x,
    );
  }
  const hood = head.profile === "hood";
  if (hair || (!hood && head.profile !== "rounded-hood")) return layers;
  const closed = (profile: string, color: string, trim?: string) =>
    layers
      .filter((x) => x !== face)
      .map((x) =>
        x === head
          ? { ...head, profile, color, materialColors: { cloth: color, trim } }
          : x,
      );
  if (face?.profile === "smooth-face-mask" && find("segmented-field-vest"))
    return closed("dusk-visor", "black");
  if (face && face.profile !== "mask") return layers;
  if (!hood && find("long-sleeved-field-wrap") && find("katana"))
    return closed("cross-visor", "black");
  if (hood && !face && find("student-wrap-top") && find("cloak"))
    return closed("lynx-cowl", "black");
  if (hood && find("water-wrap-tunic")) return closed("tide-cowl", "blue");
  const scarf = find("long-field-scarf");
  if (hood && scarf && find("ragged-serpent-cloak"))
    return closed("void-cowl", "black", scarf.color === "purple" ? "purple" : "gold");
  const chest = layers.find((x) => x.slot === "CHEST");
  if (
    !chest ||
    !fieldTops.has(chest.profile) ||
    find("crystal-visage") ||
    find("skeletal-visage") ||
    find("streamered-leaf-spear") ||
    (body === "female" && find("frayed-shoulder-mantle"))
  )
    return layers;
  return layers.map((x) => (x === head ? { ...head, profile: "field-cowl" } : x));
};

const watchArmour = {
  "panelled-field-trousers": "watch-greaves",
  "padded-forearm-plates": "watch-bracers",
  "field-shoulder-guards": "watch-pauldrons",
};
const sentinelArmour = {
  "wrapped-forearm-plates": "watch-bracers",
  "rounded-knee-greaves": "skyglass-greaves",
  "field-shoulder-guards": "watch-pauldrons",
};
const captainArmour = {
  armarmour: "glacier-bracers",
  boots: "glacier-boots",
  "field-shoulder-guards": "watch-pauldrons",
};

const fitArmour = (layer: SpriteLayer, kit: Readonly<Record<string, string>>) => {
  const profile = Object.hasOwn(kit, layer.profile) ? kit[layer.profile] : undefined;
  return profile ? { ...layer, profile } : layer;
};

// The watch wraps the veil into its hood. The captains and blade guards
// tie their hair above the scarf to keep the back of the collar clear.
const fitFrostGuard = (layers: SpriteLayer[]) => {
  const has = (name: string) => layers.some((x) => x.profile === name);
  if (
    has("ridged-guard-visor") &&
    has("lapped-guard-cuirass") &&
    has("rounded-knee-greaves")
  )
    return layers.map((x) => fitArmour(x, sentinelArmour));
  const face = layers.find((x) => x.slot === "FACE");
  if (!face) return layers;
  const head = layers.find((x) => x.slot === "HEAD");
  const hair = layers.find((x) => x.slot === "hair");
  const tieHair = (x: SpriteLayer) =>
    x === hair ? { ...x, profile: "hair-high-tail" } : x;
  if (
    face.profile === "mask" &&
    has("tidebound-travel-coat") &&
    ((head?.profile === "rounded-hood" &&
      (has("wayfinder-compass-spike-kit") || has("oathkeeper-lantern-kit"))) ||
      (head?.profile === "hood" && has("hanging-side-sash")))
  ) {
    const dressed = layers
      .filter((x) => x !== face && x !== hair)
      .map((x) => {
        if (x === head) return { ...x, profile: "shoal-cowl" };
        if (x.profile === "wrapped-forearm-plates")
          return { ...x, profile: "watch-bracers" };
        return fitArmour(x, watchArmour);
      });
    const plates = dressed.find((x) => x.profile === "watch-bracers");
    if (plates && !dressed.some((x) => x.slot === "SHOULDERS"))
      dressed.push({ ...plates, slot: "SHOULDERS", profile: "watch-pauldrons" });
    if (head.profile === "hood") {
      const sash = dressed.find((x) => x.profile === "hanging-side-sash");
      if (sash) dressed.push({ profile: "seal-tags", color: sash.color });
    }
    return dressed;
  }
  if (has("shadow-head") && face.profile === "mask" && has("glowing-eyes")) {
    if (head?.profile === "rounded-hood" && has("streamered-leaf-spear") && !hair)
      return layers
        .filter((x) => x !== face)
        .map((x) =>
          x === head ? { ...x, profile: "watch-hood" } : fitArmour(x, watchArmour),
        );
    if (
      hair?.profile === "hairstyle-fc1d81d2e1" &&
      has("frayed-shoulder-mantle") &&
      has("frost-crescent-cleaver")
    )
      return layers.map((x) =>
        x.profile === "frost-crescent-cleaver"
          ? { ...x, profile: "ice-cleaver" }
          : fitArmour(tieHair(x), watchArmour),
      );
  }
  const blade = layers.find((x) => x.profile === "katana");
  if (!blade || !has("ragged-serpent-cloak") || !has("long-field-scarf")) return layers;
  const crowned =
    face.profile === "smooth-face-mask" &&
    head?.profile === "crown" &&
    hair?.profile === "hair-windswept";
  if (
    !crowned &&
    !(
      face.profile === "mask" &&
      has("left-lapped-pauldron") &&
      hair?.profile === "hair-ponytail"
    )
  )
    return layers;
  return layers
    .filter((x) => !crowned || x !== head)
    .map((x) => {
      if (x === face)
        return {
          ...x,
          profile: crowned ? "ice-crown" : "ice-mask",
          materialColors: {
            ...x.materialColors,
            metal: blade.materialColors?.metal ?? null,
          },
        };
      if (x === blade)
        return {
          ...x,
          profile: "ice-katana",
          materialColors: {
            ...x.materialColors,
            metal: "ice",
            trim: "frost",
            cloth: x.materialColors?.cloth ?? "blue",
          },
        };
      if (x.profile === "footarmour") {
        const metal = x.materialColors?.metal ?? x.color;
        return {
          ...x,
          profile: "glacier-boots",
          materialColors: { ...x.materialColors, cloth: metal, secondary: metal },
        };
      }
      return fitArmour(tieHair(x), captainArmour);
    });
};

// A matched visor and headband form a single shell on the mechanical suit.
// Unpaired pieces keep their own sockets and leave the wearer's skin visible.
const fitEnclosedMask = (layers: SpriteLayer[]) => {
  const mask = layers.find(
    (x) => x.profile === "smooth-face-mask" && x.slot === "FACE",
  );
  if (
    mask?.materialColors?.gem !== "blue" ||
    !layers.some((x) => x.profile === "panelled-field-trousers")
  )
    return layers;
  const band = layers.find((x) => x.profile === "headband-tied" && x.slot === "HEAD");
  if (!band || layers.some((x) => x.slot === "hair")) return layers;
  const metal = mask.materialColors.trim;
  const cloth = band.materialColors?.cloth;
  const profile =
    metal === "silver" && cloth === "blue"
      ? "relay-helm"
      : metal === "black" && cloth === "purple"
        ? "blade-helm"
        : undefined;
  if (!profile) return layers;
  return layers
    .filter((x) => x !== mask)
    .map((x) =>
      x === band
        ? { slot: "HEAD", profile, color: band.color, materialColors: { metal, cloth } }
        : x,
    );
};
