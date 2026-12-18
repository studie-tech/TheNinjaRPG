import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import sharp from "sharp";
import * as uploadthing from "uploadthing/server";
import { UTApi } from "uploadthing/server";
import { MAX_IMAGE_SOURCE_BYTES } from "@/libs/replicate";
import {
  optimizeAvatarImage,
  publishAvatarWithThumbnail,
} from "@/server/utils/avatarImages";
import { restoreEnvAfterEach } from "../../setup/env";

const source = { ufsUrl: "https://ui0arpl8sm.ufs.sh/f/original.png" };
const uploaded = {
  data: { ufsUrl: "https://ui0arpl8sm.ufs.sh/f/new-key", customId: "optimized.webp" },
  error: null,
};
let savedWindow: PropertyDescriptor | undefined;
restoreEnvAfterEach("UPLOADTHING_TOKEN");
beforeEach(() => {
  savedWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  Reflect.deleteProperty(globalThis, "window");
  process.env.UPLOADTHING_TOKEN = Buffer.from(
    JSON.stringify({
      apiKey: "sk_test_not_a_real_key",
      appId: "avatar-test",
      regions: ["fra1"],
    }),
  ).toString("base64");
});
afterEach(() => {
  vi.restoreAllMocks();
  if (savedWindow) Object.defineProperty(globalThis, "window", savedWindow);
  else Reflect.deleteProperty(globalThis, "window");
});

const makePortrait = () =>
  sharp({ create: { width: 64, height: 64, channels: 4, background: "#c0804060" } })
    .png({ compressionLevel: 0 })
    .toBuffer();

describe("avatar image optimization", () => {
  it("publishes a smaller WebP without resizing or losing alpha, retaining the original", async () => {
    const bytes = await makePortrait();
    const fetching = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(bytes));
    const uploading = vi
      .spyOn(UTApi.prototype, "uploadFiles")
      .mockResolvedValue(uploaded as never);
    const deleting = vi.spyOn(UTApi.prototype, "deleteFiles");
    expect(await optimizeAvatarImage(source)).toBe(
      "https://ui0arpl8sm.ufs.sh/f/optimized.webp",
    );
    const file = uploading.mock.calls[0]![0] as unknown as File & { customId: string };
    const optimized = Buffer.from(await file.arrayBuffer());
    expect(optimized.length).toBeLessThan(bytes.length);
    expect(await sharp(optimized).metadata()).toMatchObject({
      width: 64,
      height: 64,
      format: "webp",
      hasAlpha: true,
    });
    expect(file.type).toBe("image/webp");
    expect(file.customId).toMatch(/\.webp$/);
    expect(fetching.mock.calls[0]![1]).toMatchObject({ redirect: "error" });
    expect(deleting).not.toHaveBeenCalled();
  });

  it.each(["gif", "webp"] as const)(
    "keeps every animated %s frame, duration and loop setting",
    async (format) => {
      const width = 64;
      const raw = Buffer.alloc(width * width * 3 * 4);
      let seed = 123456;
      for (let frame = 0; frame < 3; frame++) {
        for (let pixel = 0; pixel < width * width; pixel++) {
          const index = (frame * width * width + pixel) * 4;
          for (let channel = 0; channel < 3; channel++) {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            raw[index + channel] = seed >>> 24;
          }
          raw[index + 3] = 255;
        }
      }
      const animation = sharp(raw, {
        raw: { width, height: width * 3, channels: 4, pageHeight: width },
      });
      const bytes = await (format === "gif"
        ? animation.gif({ delay: [80, 160, 240], loop: 3 })
        : animation.webp({ lossless: true, delay: [80, 160, 240], loop: 3 })
      ).toBuffer();
      vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(bytes));
      const uploading = vi
        .spyOn(UTApi.prototype, "uploadFiles")
        .mockResolvedValue(uploaded as never);
      expect(await optimizeAvatarImage(source)).toBe(
        "https://ui0arpl8sm.ufs.sh/f/optimized.webp",
      );
      const file = uploading.mock.calls[0]![0] as unknown as File;
      const result = await sharp(Buffer.from(await file.arrayBuffer()), {
        animated: true,
      }).metadata();
      const original = await sharp(bytes, { animated: true }).metadata();
      expect(result.pages).toBe(3);
      expect(result.delay).toEqual(original.delay);
      expect(result.loop).toBe(original.loop);
      expect(result.width).toBe(original.width);
      expect(result.height).toBe(original.height);
    },
  );

  it("keeps an already smaller original instead of uploading a larger conversion", async () => {
    const bytes = await sharp({
      create: { width: 1, height: 1, channels: 3, background: "red" },
    })
      .webp({ lossless: true })
      .toBuffer();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(bytes));
    const uploading = vi.spyOn(UTApi.prototype, "uploadFiles");
    expect(await optimizeAvatarImage(source)).toBe(source.ufsUrl);
    expect(uploading).not.toHaveBeenCalled();
  });

  it("retains APNG animation rather than publishing its first frame", async () => {
    const bytes = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAACGFjVEwAAAACAAAAAh2D8lwAAAAaZmNUTAAAAAAAAAAIAAAACAAAAAAAAAAAAAIAGQAAq47dmwAAABZJREFUeJxj/M/A8J8BD2DCJzl8FAAAElsCDh9KSV0AAAAaZmNUTAAAAAEAAAAIAAAACAAAAAAAAAAAAAQAGQAAv73C7wAAABpmZEFUAAAAAnicY2Rg+P+fAQ9gwic5fBQAABBdAg7EQ+AwAAAAAElFTkSuQmCC",
      "base64",
    );
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(bytes));
    const uploading = vi.spyOn(UTApi.prototype, "uploadFiles");
    expect(await optimizeAvatarImage(source)).toBe(source.ufsUrl);
    expect(uploading).not.toHaveBeenCalled();
  });

  it("retains the presentation of EXIF-oriented portraits", async () => {
    const bytes = await sharp(await makePortrait())
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(bytes));
    const uploading = vi.spyOn(UTApi.prototype, "uploadFiles");
    expect(await optimizeAvatarImage(source)).toBe(source.ufsUrl);
    expect(uploading).not.toHaveBeenCalled();
  });

  it.each(["download", "decode", "upload"])(
    "keeps the accepted original after a %s failure",
    async (failure) => {
      const fetching = vi.spyOn(globalThis, "fetch");
      if (failure === "download") fetching.mockRejectedValue(new Error("Offline"));
      else
        fetching.mockResolvedValue(
          new Response(failure === "decode" ? "invalid" : await makePortrait()),
        );
      vi.spyOn(UTApi.prototype, "uploadFiles").mockRejectedValue(
        new Error("Upload unavailable"),
      );
      expect(await optimizeAvatarImage(source)).toBe(source.ufsUrl);
    },
  );

  it.each([
    "https://example.com/avatar.png",
    "https://ui0arpl8sm.ufs.sh.evil.example/f/image",
    "https://user:password@ui0arpl8sm.ufs.sh/f/image",
    "http://ui0arpl8sm.ufs.sh/f/image",
  ])("does not download an untrusted source %s", async (ufsUrl) => {
    const fetching = vi.spyOn(globalThis, "fetch");
    expect(await optimizeAvatarImage({ ufsUrl })).toBe(ufsUrl);
    expect(fetching).not.toHaveBeenCalled();
  });

  it("cancels downloads larger than the byte budget", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(8 * 1024 * 1024 + 1));
      },
      cancel,
    });
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(body));
    const uploading = vi.spyOn(UTApi.prototype, "uploadFiles");
    expect(await optimizeAvatarImage(source)).toBe(source.ufsUrl);
    expect(cancel).toHaveBeenCalled();
    expect(uploading).not.toHaveBeenCalled();
  });
});

describe("publishAvatarWithThumbnail", () => {
  const uploadedPair = [
    {
      data: {
        key: "avatar-key",
        ufsUrl: "https://ui0arpl8sm.ufs.sh/f/avatar-key",
        customId: "avatar.webp",
      },
      error: null,
    },
    {
      data: {
        key: "thumb-key",
        ufsUrl: "https://ui0arpl8sm.ufs.sh/f/thumb-key",
        customId: "thumbnail-123.png",
      },
      error: null,
    },
  ];

  it("optimizes a PNG to WebP and uploads avatar and 64px thumbnail concurrently without fetching", async () => {
    const bytes = await makePortrait();
    const fetching = vi.spyOn(globalThis, "fetch");
    const uploading = vi
      .spyOn(UTApi.prototype, "uploadFiles")
      .mockResolvedValue(uploadedPair as never);
    expect(await publishAvatarWithThumbnail(bytes)).toEqual({
      avatarUrl: "https://ui0arpl8sm.ufs.sh/f/avatar.webp",
      thumbnailUrl: "https://ui0arpl8sm.ufs.sh/f/thumbnail-123.png",
    });
    expect(fetching).not.toHaveBeenCalled();
    expect(uploading).toHaveBeenCalledTimes(1);
    const [files, opts] = uploading.mock.calls[0] as unknown as [
      Array<File & { customId: string }>,
      { concurrency?: number; signal?: AbortSignal },
    ];
    expect(files).toHaveLength(2);
    expect(opts.concurrency).toBe(2);
    const [avatarFile, thumbFile] = files;
    expect(avatarFile!.type).toBe("image/webp");
    expect(avatarFile!.customId).toMatch(/\.webp$/);
    const avatarBytes = Buffer.from(await avatarFile!.arrayBuffer());
    expect(avatarBytes.length).toBeLessThan(bytes.length);
    expect(await sharp(avatarBytes).metadata()).toMatchObject({
      width: 64,
      height: 64,
      format: "webp",
      hasAlpha: true,
    });
    expect(thumbFile!.type).toBe("image/png");
    expect(thumbFile!.customId).toMatch(/^thumbnail-.*\.png$/);
    const thumbBytes = Buffer.from(await thumbFile!.arrayBuffer());
    expect(await sharp(thumbBytes).metadata()).toMatchObject({
      width: 64,
      height: 64,
      format: "png",
    });
  });

  it("keeps an already smaller original format with matching extension and MIME", async () => {
    const bytes = await sharp({
      create: { width: 1, height: 1, channels: 3, background: "red" },
    })
      .jpeg({ quality: 20 })
      .toBuffer();
    // EXIF orientation 6 guarantees optimization preserves the original JPEG bytes.
    const oriented = await sharp(bytes).withMetadata({ orientation: 6 }).toBuffer();
    const uploading = vi.spyOn(UTApi.prototype, "uploadFiles").mockResolvedValue([
      {
        data: { ufsUrl: "https://ui0arpl8sm.ufs.sh/f/raw", customId: "kept.jpg" },
        error: null,
      },
      uploadedPair[1],
    ] as never);
    expect(await publishAvatarWithThumbnail(oriented)).toEqual({
      avatarUrl: "https://ui0arpl8sm.ufs.sh/f/kept.jpg",
      thumbnailUrl: "https://ui0arpl8sm.ufs.sh/f/thumbnail-123.png",
    });
    const [files] = uploading.mock.calls[0] as unknown as [
      Array<File & { customId: string }>,
    ];
    expect(files[0]!.type).toBe("image/jpeg");
    expect(files[0]!.customId).toMatch(/\.jpg$/);
    expect(Buffer.from(await files[0]!.arrayBuffer()).equals(oriented)).toBe(true);
  });

  it("falls back thumbnailUrl to avatarUrl when the thumbnail upload fails", async () => {
    const bytes = await makePortrait();
    vi.spyOn(UTApi.prototype, "uploadFiles").mockResolvedValue([
      uploadedPair[0],
      { data: null, error: { code: "UPLOAD_FAILED", message: "Thumb failed" } },
    ] as never);
    expect(await publishAvatarWithThumbnail(bytes)).toEqual({
      avatarUrl: "https://ui0arpl8sm.ufs.sh/f/avatar.webp",
      thumbnailUrl: "https://ui0arpl8sm.ufs.sh/f/avatar.webp",
    });
  });

  it("cleans up an orphaned thumbnail on avatar upload failure and rejects empty or oversized input", async () => {
    const uploading = vi.fn();
    const deleting = vi.fn().mockResolvedValue({ success: true, deletedCount: 1 });
    // UTApi.deleteFiles is an own instance field rather than a prototype method.
    vi.spyOn(
      uploadthing as unknown as { UTApi: () => uploadthing.UTApi },
      "UTApi",
    ).mockImplementation(
      () =>
        ({
          uploadFiles: uploading,
          deleteFiles: deleting,
        }) as unknown as uploadthing.UTApi,
    );
    expect(await publishAvatarWithThumbnail(Buffer.alloc(0))).toEqual({
      avatarUrl: undefined,
      thumbnailUrl: null,
    });
    expect(
      await publishAvatarWithThumbnail(Buffer.alloc(MAX_IMAGE_SOURCE_BYTES + 1)),
    ).toEqual({
      avatarUrl: undefined,
      thumbnailUrl: null,
    });
    expect(uploading).not.toHaveBeenCalled();
    expect(deleting).not.toHaveBeenCalled();

    uploading.mockResolvedValue([
      { data: null, error: { code: "UPLOAD_FAILED", message: "Avatar failed" } },
      uploadedPair[1],
    ] as never);
    expect(await publishAvatarWithThumbnail(await makePortrait())).toEqual({
      avatarUrl: undefined,
      thumbnailUrl: null,
    });
    expect(deleting).toHaveBeenCalledWith("thumb-key");

    // Best-effort cleanup failure must not mask the failed publish return.
    deleting.mockRejectedValueOnce(new Error("Delete unavailable"));
    expect(await publishAvatarWithThumbnail(await makePortrait())).toEqual({
      avatarUrl: undefined,
      thumbnailUrl: null,
    });
  });

  it("preserves source format metadata when WebP conversion fails and rejects unreadable bytes", async () => {
    const uploading = vi.spyOn(UTApi.prototype, "uploadFiles");
    expect(await publishAvatarWithThumbnail(Buffer.from("not an image"))).toEqual({
      avatarUrl: undefined,
      thumbnailUrl: null,
    });
    expect(uploading).not.toHaveBeenCalled();

    const pngBytes = await makePortrait();
    vi.spyOn(sharp.prototype, "webp").mockImplementationOnce(() => {
      throw new Error("webp encode failed");
    });
    uploading.mockResolvedValueOnce([
      {
        data: { ufsUrl: "https://ui0arpl8sm.ufs.sh/f/raw", customId: "kept.png" },
        error: null,
      },
      uploadedPair[1],
    ] as never);
    expect(await publishAvatarWithThumbnail(pngBytes)).toEqual({
      avatarUrl: "https://ui0arpl8sm.ufs.sh/f/kept.png",
      thumbnailUrl: "https://ui0arpl8sm.ufs.sh/f/thumbnail-123.png",
    });
    const [files] = uploading.mock.calls[0] as unknown as [
      Array<File & { customId: string }>,
    ];
    expect(files[0]!.type).toBe("image/png");
    expect(files[0]!.customId).toMatch(/\.png$/);
    expect(Buffer.from(await files[0]!.arrayBuffer()).equals(pngBytes)).toBe(true);
  });

  it("cleans up batch custom IDs before rethrowing when uploadFiles rejects", async () => {
    const uploading = vi.fn().mockRejectedValue(new Error("Upload timed out"));
    const deleting = vi.fn().mockResolvedValue({ success: true, deletedCount: 1 });
    vi.spyOn(
      uploadthing as unknown as { UTApi: () => uploadthing.UTApi },
      "UTApi",
    ).mockImplementation(
      () =>
        ({
          uploadFiles: uploading,
          deleteFiles: deleting,
        }) as unknown as uploadthing.UTApi,
    );
    await expect(publishAvatarWithThumbnail(await makePortrait())).rejects.toThrow(
      "Upload timed out",
    );
    const [files] = uploading.mock.calls[0] as unknown as [
      Array<File & { customId: string }>,
    ];
    expect(deleting).toHaveBeenCalledWith(
      files.map((file) => file.customId),
      { keyType: "customId" },
    );
  });
});
