import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import sharp from "sharp";
import { extractRouterConfig, UTApi, UTFile } from "uploadthing/server";
import { ourFileRouter } from "@/app/api/uploadthing/core";
import { AVATAR_UPLOAD_DAILY_LIMIT } from "@/drizzle/constants";
import * as moderator from "@/libs/moderator";
import * as replicate from "@/libs/replicate";
import { servedUfsUrl } from "@/libs/uploadthing";
import { uploadRouter } from "@/server/api/routers/upload";
import {
  MAX_INLINE_IMAGE_BYTES,
  prepareImageUpload,
} from "@/server/utils/imageUploadSource";
import { imageUploadMaxBytes } from "@/server/utils/imageUploads";
import * as ssrf from "@/server/utils/ssrf";
import * as tavernUploads from "@/server/utils/tavernUploads";
import { resetServerModuleStubs } from "../../../setup/serverModules";
import { callerForDatabase } from "../../../setup/testDatabase";

const userId = "upload-user";
const stored = {
  key: "test-upload-key",
  ufsUrl: "https://example.com/raw-key",
  customId: "image.png",
};
const png = await sharp({
  create: { width: 2, height: 2, channels: 4, background: "red" },
})
  .png()
  .toBuffer();
const input = {
  destination: "imageUploader" as const,
  fileName: "art.png",
  source: { type: "base64" as const, data: png.toString("base64") },
};
let account:
  | {
      userId: string;
      role: "CONTENT" | "USER";
      isBanned: boolean;
      federalStatus: "NORMAL" | "SILVER" | "GOLD" | "DIAMOND";
      staffAccount: boolean;
    }
  | undefined;
let count = 0;
let affected = 1;
let writes: { table: unknown; values: unknown }[];
let savedWindow: PropertyDescriptor | undefined;
let savedToken: string | undefined;

const database = () => ({
  query: { userData: { findFirst: async () => account } },
  select: () => ({ from: () => ({ where: async () => [{ count }] }) }),
  insert: (table: unknown) => ({
    values: async (values: unknown) => {
      writes.push({ table, values });
      return { rowsAffected: 1 };
    },
  }),
  update: (table: unknown) => ({
    set: (values: unknown) => ({
      where: async () => {
        writes.push({ table, values });
        return { rowsAffected: affected };
      },
    }),
  }),
});
const api = () => callerForDatabase(uploadRouter, userId, database() as never);
const uploadedFile = () => {
  const file: unknown = vi.spyOn(UTApi.prototype, "uploadFiles").mock.calls[0]?.[0];
  if (!(file instanceof UTFile)) throw new Error("Expected a single uploaded UTFile");
  return file;
};

beforeEach(() => {
  savedWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  Reflect.deleteProperty(globalThis, "window");
  savedToken = process.env.UPLOADTHING_TOKEN;
  process.env.UPLOADTHING_TOKEN = Buffer.from(
    JSON.stringify({
      apiKey: "sk_test_not_a_real_key",
      appId: "upload-test",
      regions: ["fra1"],
    }),
  ).toString("base64");
  account = {
    userId,
    role: "CONTENT",
    isBanned: false,
    federalStatus: "NORMAL",
    staffAccount: false,
  };
  count = 0;
  affected = 1;
  writes = [];
  vi.spyOn(UTApi.prototype, "uploadFiles").mockResolvedValue({
    data: stored,
    error: null,
  } as never);
  vi.spyOn(moderator, "classifyNsfwImage").mockResolvedValue({
    isNsfw: false,
    reason: "",
  });
  vi.spyOn(replicate, "createThumbnail").mockResolvedValue(
    "https://example.com/thumb.png",
  );
  vi.spyOn(tavernUploads, "claimTavernImageUpload").mockResolvedValue(true);
  vi.spyOn(ssrf, "validateUrlForSsrf").mockResolvedValue(true);
  vi.spyOn(globalThis, "fetch").mockImplementation(async (request) => {
    const url = request instanceof Request ? request.url : String(request);
    if (url.endsWith("/v6/deleteFiles"))
      return Response.json({ success: true, deletedCount: 1 });
    return new Response(new Uint8Array(png));
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  resetServerModuleStubs();
  if (savedWindow) Object.defineProperty(globalThis, "window", savedWindow);
  else Reflect.deleteProperty(globalThis, "window");
  if (savedToken === undefined) delete process.env.UPLOADTHING_TOKEN;
  else process.env.UPLOADTHING_TOKEN = savedToken;
});

describe("authenticated image uploads", () => {
  it("discovers every destination and its full limit", async () => {
    const options = await api().getImageUploadOptions();
    expect(options.destinations.map((route) => route.destination).sort()).toEqual(
      extractRouterConfig(ourFileRouter)
        .filter((route) => "image" in route.config)
        .map((route) => route.slug)
        .sort(),
    );
    expect(options.maxInlineBytes).toBe(MAX_INLINE_IMAGE_BYTES);
    expect(
      options.destinations.find((route) => route.destination === "lpcSheetUploader")
        ?.maxBytes,
    ).toBe(8 * 1024 * 1024);
  });

  it("requires authentication", async () => {
    await expect(
      callerForDatabase(uploadRouter, null as never, database() as never).image(input),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(UTApi.prototype.uploadFiles).not.toHaveBeenCalled();
  });

  it("uploads unchanged image bytes with a detected MIME type and extension-bearing custom ID", async () => {
    expect(await api().image(input)).toEqual({
      success: true,
      message: "Image uploaded",
      fileUrl: servedUfsUrl(stored),
    });
    const file = uploadedFile();
    expect(file).toBeInstanceOf(UTFile);
    expect(file.type).toBe("image/png");
    expect(file.customId).toMatch(/\.png$/);
    expect(Buffer.from(await file.arrayBuffer())).toEqual(png);
    expect(moderator.classifyNsfwImage).toHaveBeenCalledWith(stored.ufsUrl);
    expect(writes).toEqual([]);
  });

  it.each([
    "missing",
    "banned",
    "role",
    "spriteRole",
    "allowance",
    "federal",
    "tavern",
  ])("rejects %s before downloading or uploading bytes", async (reason) => {
    let destination: Parameters<ReturnType<typeof api>["image"]>[0]["destination"] =
      "imageUploader";
    if (reason === "missing") account = undefined;
    if (reason === "banned" && account) account.isBanned = true;
    if (reason === "role" && account) {
      account.role = "USER";
      destination = "lpcSheetUploader";
    }
    if (reason === "spriteRole" && account) {
      account.role = "USER";
      destination = "spriteAnimationUploader";
    }
    if (reason === "allowance") count = AVATAR_UPLOAD_DAILY_LIMIT + 1;
    if (reason === "federal") destination = "avatarGoldUploader";
    if (reason === "tavern") {
      destination = "tavernUploader";
      vi.spyOn(tavernUploads, "claimTavernImageUpload").mockResolvedValue(false);
    }
    expect(
      await api().image({
        ...input,
        destination,
        source: { type: "url", url: "https://example.com/image.png" },
      }),
    ).toMatchObject({ success: false });
    expect(fetch).not.toHaveBeenCalled();
    expect(UTApi.prototype.uploadFiles).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
  });

  it.each([
    "avatarNormalUploader",
    "avatarSilverUploader",
    "avatarGoldUploader",
    "avatarDiamondUploader",
  ] as const)("applies and confirms %s to the OAuth account", async (destination) => {
    if (account)
      account.federalStatus =
        destination === "avatarSilverUploader"
          ? "SILVER"
          : destination === "avatarGoldUploader"
            ? "GOLD"
            : destination === "avatarDiamondUploader"
              ? "DIAMOND"
              : "NORMAL";
    const result = await api().image({ ...input, destination });
    expect(result.userPatch).toEqual({
      avatar: servedUfsUrl(stored),
      avatarLight: "https://example.com/thumb.png",
    });
    expect(writes).toHaveLength(2);
    expect(writes[0]?.values).toMatchObject({ userId });
  });

  it("withholds the avatar cache patch when its write did not succeed", async () => {
    affected = 0;
    expect(
      (await api().image({ ...input, destination: "avatarNormalUploader" })).userPatch,
    ).toBeUndefined();
  });

  it.each(["anbuUploader", "clanUploader", "tournamentUploader"] as const)(
    "records %s without returning a profile patch",
    async (destination) => {
      const result = await api().image({ ...input, destination });
      expect(result.success).toBe(true);
      expect(result.userPatch).toBeUndefined();
      expect(writes[0]?.values).toMatchObject({
        userId: `${destination.replace("Uploader", "")}-image`,
      });
    },
  );

  it("keeps post images independent of the avatar allowance and records ownership", async () => {
    count = AVATAR_UPLOAD_DAILY_LIMIT + 1;
    expect(
      (await api().image({ ...input, destination: "tavernUploader" })).success,
    ).toBe(true);
    expect(tavernUploads.claimTavernImageUpload).toHaveBeenCalledWith(userId);
    expect(writes).toHaveLength(1);
    expect(writes[0]?.values).toMatchObject({ userId, imageUrl: servedUfsUrl(stored) });
  });

  it("moderates staff sprite animations without charging the avatar allowance", async () => {
    count = AVATAR_UPLOAD_DAILY_LIMIT + 1;
    const result = await api().image({
      ...input,
      destination: "spriteAnimationUploader",
    });
    expect(result.fileUrl).toBe(servedUfsUrl(stored));
    expect(moderator.classifyNsfwImage).toHaveBeenCalledWith(stored.ufsUrl);
    expect(writes).toEqual([]);
  });

  it("returns raw sprite URLs without moderation or custom IDs for authorized staff", async () => {
    const result = await api().image({ ...input, destination: "lpcSheetUploader" });
    expect(result.fileUrl).toBe(stored.ufsUrl);
    const file = uploadedFile();
    expect(file.customId).toBeUndefined();
    expect(moderator.classifyNsfwImage).not.toHaveBeenCalled();
  });

  it.each(["unsafe", "unavailable"])(
    "deletes the stored file and returns no URL when moderation is %s",
    async (reason) => {
      if (reason === "unsafe")
        vi.spyOn(moderator, "classifyNsfwImage").mockResolvedValue({
          isNsfw: true,
          reason: "Unsafe image",
        });
      else
        vi.spyOn(moderator, "classifyNsfwImage").mockRejectedValue(
          new Error("Unavailable"),
        );
      const result = await api().image({
        ...input,
        destination: "avatarNormalUploader",
      });
      expect(result.success).toBe(false);
      expect(result.fileUrl).toBeUndefined();
      expect(result.userPatch).toBeUndefined();
      expect(fetch).toHaveBeenCalledTimes(1);
      const request = vi.spyOn(globalThis, "fetch").mock.calls[0]?.[0];
      expect(request instanceof Request ? request.url : String(request)).toEndWith(
        "/v6/deleteFiles",
      );
      expect(writes).toEqual([]);
    },
  );

  it("does not moderate or save a failed storage upload", async () => {
    vi.spyOn(UTApi.prototype, "uploadFiles").mockResolvedValue({
      data: null,
      error: { message: "Storage unavailable" },
    } as never);
    expect(await api().image(input)).toMatchObject({
      success: false,
      message: "Storage unavailable",
    });
    expect(moderator.classifyNsfwImage).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
  });
});

describe("image input transport", () => {
  it("leaves room for the MCP JSON envelope at the maximum inline size", () => {
    const request = {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "callEndpoint",
        arguments: {
          endpointName: "upload.image",
          input: {
            ...input,
            fileName: "x".repeat(180),
            source: {
              type: "base64",
              data: "A".repeat(4 * Math.ceil(MAX_INLINE_IMAGE_BYTES / 3)),
            },
          },
        },
      },
    };
    expect(Buffer.byteLength(JSON.stringify(request))).toBeLessThan(4 * 1024 * 1024);
  });

  it("accepts large LPC sheets by URL above the inline request limit", async () => {
    const largePng = await sharp({
      create: { width: 1024, height: 1024, channels: 4, background: "red" },
    })
      .png({ compressionLevel: 0 })
      .toBuffer();
    expect(largePng.length).toBeGreaterThan(MAX_INLINE_IMAGE_BYTES);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Uint8Array(largePng)),
    );
    const file = await prepareImageUpload("lpcSheetUploader", "sheet.png", {
      type: "url",
      url: "https://example.com/sheet.png",
    });
    expect(file.size).toBe(largePng.length);
    expect(Buffer.from(await file.arrayBuffer())).toEqual(largePng);
  });

  it.each([
    "%%%",
    "a===",
    "AB==",
    `data:image/png;base64,${input.source.data}`,
    Buffer.from("not an image").toString("base64"),
  ])("rejects malformed or non-image bytes: %s", async (data) => {
    expect(
      (await api().image({ ...input, source: { type: "base64", data } })).success,
    ).toBe(false);
    expect(UTApi.prototype.uploadFiles).not.toHaveBeenCalled();
  });

  it("rejects oversized data before decoding it", async () => {
    await expect(
      prepareImageUpload("imageUploader", "large.png", {
        type: "base64",
        data: Buffer.alloc(imageUploadMaxBytes("imageUploader") + 4).toString("base64"),
      }),
    ).rejects.toThrow("upload limit");
    await expect(
      prepareImageUpload("lpcSheetUploader", "large.png", {
        type: "base64",
        data: "A".repeat(4 * Math.ceil(MAX_INLINE_IMAGE_BYTES / 3) + 4),
      }),
    ).rejects.toThrow("upload limit");
  });

  it.each([
    "http://example.com/image.png",
    "https://user:secret@example.com/image.png",
    "https://example.com:1234/image.png",
  ])("rejects unsupported URLs before fetching: %s", async (url) => {
    expect(
      (await api().image({ ...input, source: { type: "url", url } })).success,
    ).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("honors shared SSRF validation before fetching", async () => {
    vi.spyOn(ssrf, "validateUrlForSsrf").mockResolvedValue(false);
    expect(
      (
        await api().image({
          ...input,
          source: { type: "url", url: "https://127.0.0.1/image.png" },
        })
      ).success,
    ).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("fetches direct URLs without following redirects and preserves image bytes", async () => {
    expect(
      (
        await api().image({
          ...input,
          source: { type: "url", url: "https://example.com/image.png" },
        })
      ).success,
    ).toBe(true);
    expect(fetch).toHaveBeenCalledWith("https://example.com/image.png", {
      redirect: "error",
      signal: expect.any(AbortSignal),
    });
  });

  it.each([true, false])(
    "bounds remote bytes even without a truthful content-length (declared: %s)",
    async (declared) => {
      vi.spyOn(globalThis, "fetch").mockResolvedValue(
        new Response(new Uint8Array(imageUploadMaxBytes("imageUploader") + 1), {
          headers: declared
            ? { "content-length": String(imageUploadMaxBytes("imageUploader") + 1) }
            : {},
        }),
      );
      expect(
        (
          await api().image({
            ...input,
            source: { type: "url", url: "https://example.com/large.png" },
          })
        ).success,
      ).toBe(false);
      expect(UTApi.prototype.uploadFiles).not.toHaveBeenCalled();
    },
  );

  it("returns a recoverable failure for an unavailable URL", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Fetch failed"));
    expect(
      (
        await api().image({
          ...input,
          source: { type: "url", url: "https://example.com/image.png" },
        })
      ).success,
    ).toBe(false);
    expect(UTApi.prototype.uploadFiles).not.toHaveBeenCalled();
  });
});
