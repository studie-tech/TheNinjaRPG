import { afterEach, describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import {
  acquireCharacterModelProfile,
  decodeCharacterModelProfile,
} from "@/libs/rendering/world3d/modelProfile";

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});
const fixture = (name: string) => {
  const variant = (bone: string) => ({
    media: {
      url: "https://uploadthing.b-cdn.net/f/model-profile-geometry",
      sha256: "a".repeat(64),
      bytes: 100,
      decodedBytes: 200,
      textures: [
        {
          url: "https://uploadthing.b-cdn.net/f/model-profile-image",
          sha256: "b".repeat(64),
          bytes: 80,
          width: 16,
          height: 16,
        },
      ],
    },
    parts: [{ node: "part-0", skinned: false }],
    attachments: [{ node: "attachment-0", bone }],
  });
  const main = [variant("hand_r")],
    offhand = [variant("hand_l")];
  const data = {
    version: 1,
    format: "model",
    profile: name,
    metadata: {
      category: "equipment" as const,
      replacementSlots: [],
      replacesBodyParts: ["hands"],
      defaultColor: "black",
      defaultEyes: "blue",
      twoHandedAnimations: ["block"],
    },
    identity: { skin: { light: [0.8, 0.6, 0.4] } },
    variants: { male: { main, offhand }, female: { main, offhand } },
  };
  const packed = gzipSync(JSON.stringify(data));
  const reference = {
    url: `https://uploadthing.b-cdn.net/f/model-profile-${name}`,
    sha256: createHash("sha256").update(packed).digest("hex"),
    bytes: packed.length,
    category: "equipment" as const,
  };
  return { data, packed, reference };
};

describe("3D character profile definitions", () => {
  it("preserves gender, physical hands, coverage and identity palettes without requesting geometry", async () => {
    const input = fixture("profile-shared");
    let requests = 0;
    globalThis.fetch = Object.assign(async (url: unknown) => {
      expect(url).toBe(input.reference.url);
      requests++;
      return new Response(input.packed);
    }, originalFetch);
    const one = acquireCharacterModelProfile(input.data.profile, input.reference);
    const two = acquireCharacterModelProfile(input.data.profile, input.reference);
    one.release();
    try {
      const [a, b] = await Promise.all([one.resource, two.resource]);
      expect(a).toBe(b);
      expect(requests).toBe(1);
      expect(a.variants.male.main[0]?.attachments[0]?.bone).toBe("hand_r");
      expect(a.variants.female.offhand?.[0]?.attachments[0]?.bone).toBe("hand_l");
      expect(a.metadata.replacesBodyParts).toEqual(["hands"]);
      expect(a.identity.skin?.light).toEqual([0.8, 0.6, 0.4]);
    } finally {
      one.release();
      two.release();
    }
  });

  it("does not cache transport failures and binds definitions to their requested identity", async () => {
    const input = fixture("profile-retry");
    let calls = 0;
    globalThis.fetch = Object.assign(async () => {
      if (++calls === 1) throw new Error("Unavailable");
      return new Response(input.packed);
    }, originalFetch);
    const failed = acquireCharacterModelProfile(input.data.profile, input.reference);
    await expect(failed.resource).rejects.toThrow("Unavailable");
    failed.release();
    const retry = acquireCharacterModelProfile(input.data.profile, input.reference);
    await expect(retry.resource).resolves.toBeDefined();
    retry.release();
    expect(calls).toBe(2);
    expect(() =>
      decodeCharacterModelProfile("another-profile", input.reference, input.data),
    ).toThrow("another design");
    expect(() =>
      decodeCharacterModelProfile(
        input.data.profile,
        { ...input.reference, category: "hair" },
        input.data,
      ),
    ).toThrow("another design");
  });

  it("rejects unsafe dependencies and equipment-only animation flags before resource loading", () => {
    const input = fixture("profile-invalid");
    const invalid = structuredClone(input.data);
    const media = invalid.variants.male.main[0]?.media;
    if (!media) throw new Error("Missing fixture media");
    const image = media.textures[0];
    if (!image) throw new Error("Missing fixture image");
    image.url = "https://example.com/image.png";
    expect(() =>
      decodeCharacterModelProfile(input.data.profile, input.reference, invalid),
    ).toThrow();
    image.url = "https://uploadthing.b-cdn.net/f/model-profile-image";
    image.width = 4096;
    expect(() =>
      decodeCharacterModelProfile(input.data.profile, input.reference, invalid),
    ).toThrow();
    const wrongCategory = {
      ...input.data,
      metadata: { ...input.data.metadata, category: "hair" },
    };
    expect(() =>
      decodeCharacterModelProfile(input.data.profile, input.reference, wrongCategory),
    ).toThrow("Two-handed");
  });
});
