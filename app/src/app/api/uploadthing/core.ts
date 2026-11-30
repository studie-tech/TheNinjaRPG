import { auth } from "@clerk/nextjs/server";
import { createUploadthing, type FileRouter } from "uploadthing/next";

import { UploadThingError, UTFiles } from "uploadthing/server";
import { z } from "zod";
import { extensionCustomId, servedUfsUrl } from "@/libs/uploadthing";
import { insertHistoricalSoundEffect } from "@/queries/audio";
import { findUserById } from "@/queries/profile";
import { drizzleDB } from "@/server/db";
import {
  authorizeImageUpload,
  completeImageUpload,
  type ImageUploadRoute,
  imageUploadRoutes,
} from "@/server/utils/imageUploads";
import { canChangeContent } from "@/utils/permissions";

const f = createUploadthing({
  errorFormatter: (err) => {
    console.log("error", err);
    console.log("cause", err.cause);
    return {
      message: err.message,
    };
  },
});

/**
 * Give every incoming file a customId that carries its extension, so the
 * served URL path has one and the Bunny CDN optimizer can engage on it.
 */
const withExtensionIds = (files: readonly { name: string; type?: string }[]) => ({
  [UTFiles]: files.map((file) => ({
    ...file,
    customId: extensionCustomId(file.name, file.type),
  })),
});

/** Require a signed-in, unbanned user who may change game content. */
const adminMiddleware = async () => {
  const user = await fetchUploadUser();
  if (!canChangeContent(user.role)) {
    throw new UploadThingError(
      `You do not have permission to upload content files. Your role: ${user.role}`,
    );
  }
  return { userId: user.userId };
};

/** Apply the shared image destination policy using the browser's authenticated account. */
const imageUploader = (route: ImageUploadRoute) =>
  f({ image: { maxFileSize: imageUploadRoutes[route].maxFileSize } })
    .middleware(async ({ files }) => {
      const { userId } = await auth();
      if (!userId) throw new UploadThingError("Unauthorized");
      return {
        ...(await authorizeImageUpload(drizzleDB, userId, route)),
        ...(route === "characterSheetUploader" ? {} : withExtensionIds(files)),
      };
    })
    .onUploadComplete(({ metadata, file }) =>
      completeImageUpload(drizzleDB, route, metadata.userId, file),
    );

/** Staff-only audio recorded as a sound effect of the given relation. */
const audioUploader = (maxFileSize: "64KB" | "4MB") =>
  f({ audio: { maxFileSize } })
    .input(z.object({ relationId: z.string() }))
    .middleware(async ({ input, files }) => {
      const { userId } = await adminMiddleware();
      return { userId, relationId: input.relationId, ...withExtensionIds(files) };
    })
    .onUploadComplete(async ({ metadata, file }) => {
      await insertHistoricalSoundEffect(
        drizzleDB,
        metadata.userId,
        servedUfsUrl(file),
        {
          relationId: metadata.relationId,
          secondsTotal: 1,
          prompt: "",
          negativePrompt: "",
        },
      );
      return { fileUrl: servedUfsUrl(file), userId: metadata.userId };
    });

export const ourFileRouter = {
  characterSheetUploader: imageUploader("characterSheetUploader"),
  spriteAnimationUploader: imageUploader("spriteAnimationUploader"),
  imageUploader: imageUploader("imageUploader"),
  conceptArtFrameUploader: imageUploader("conceptArtFrameUploader"),
  tavernUploader: imageUploader("tavernUploader"),
  anbuUploader: imageUploader("anbuUploader"),
  clanUploader: imageUploader("clanUploader"),
  tournamentUploader: imageUploader("tournamentUploader"),
  avatarNormalUploader: imageUploader("avatarNormalUploader"),
  avatarSilverUploader: imageUploader("avatarSilverUploader"),
  avatarGoldUploader: imageUploader("avatarGoldUploader"),
  avatarDiamondUploader: imageUploader("avatarDiamondUploader"),
  // SFX audio (small files)
  audioSfxUploader: audioUploader("64KB"),
  // MUSIC audio (larger files)
  audioMusicUploader: audioUploader("4MB"),
} satisfies FileRouter;

export type OurFileRouter = typeof ourFileRouter;

/** Shared identity and ban checks; each upload route owns its own allowance. */
const fetchUploadUser = async () => {
  // Fetch & Guard
  const { userId } = await auth();
  if (!userId) throw new UploadThingError("Unauthorized");
  const user = await findUserById(drizzleDB, userId);
  if (!user) throw new UploadThingError("User not found");
  if (user.isBanned) throw new UploadThingError("You are banned");
  return user;
};
