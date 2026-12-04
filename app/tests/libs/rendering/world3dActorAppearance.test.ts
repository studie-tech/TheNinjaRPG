import { expect, it } from "bun:test";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import { resolveWorldActorAppearance } from "@/libs/rendering/world3d/actorAppearance";

const avatar =
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-Tpmvt0DPZnIoGM7LFNruG-main-fcbea1b32546.webp";

it("matches authored NPC media across the CDN host and thumbnail rendition", () => {
  const expected = resolveWorldActorAppearance({ isNpc: true, avatar });
  expect(expected?.layers.find((layer) => layer.slot === "CHEST")?.profile).toBe(
    "tunic-aad010a02b",
  );
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatar: `${avatar.replace("ui0arpl8sm.ufs.sh", "uploadthing.b-cdn.net")}?width=128`,
    }),
  ).toBe(expected);
  expect(
    resolveWorldActorAppearance({
      isNpc: true,
      avatarLight: avatar.replace(
        "main-fcbea1b32546.webp",
        "thumbnail-b6b3f4d1f36b.png",
      ),
    }),
  ).toBe(expected);
  expect(resolveWorldActorAppearance({ avatar })).toBeUndefined();
  expect(
    resolveWorldActorAppearance({ isAi: true, avatar: `${avatar}.unrelated` }),
  ).toBeUndefined();
  expect(
    resolveWorldActorAppearance({ isAi: true, avatar: "https://example.com/ninja" }),
  ).toBeUndefined();
});

it("retains viewer-safe outfits and player clones while original summons use their own art", () => {
  const spriteAppearance = resolveSpriteAppearance({ gender: "Female" });
  expect(resolveWorldActorAppearance({ spriteAppearance })).toBe(spriteAppearance);
  expect(
    resolveWorldActorAppearance({
      spriteAppearance,
      isAi: true,
      isSummon: true,
      isOriginal: false,
      avatar,
    }),
  ).toBe(spriteAppearance);
  const summon = resolveWorldActorAppearance({
    spriteAppearance,
    isAi: true,
    isSummon: true,
    isOriginal: true,
    avatar,
  });
  expect(summon?.body).toBe("male");
  expect(
    resolveWorldActorAppearance({
      spriteAppearance,
      isAi: true,
      isSummon: true,
      isOriginal: true,
      avatar: "https://example.com/animal",
    }),
  ).toBeUndefined();
});
