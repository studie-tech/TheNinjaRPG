import { getGeneratedAvatarPatch } from "@/deltas/avatar";
import {
  AVATAR_UPLOAD_DAILY_LIMIT,
  TAVERN_IMAGE_MAX_SIZE_MB,
  TAVERN_IMAGE_UPLOAD_DAILY_LIMIT,
  type UserRole,
} from "@/drizzle/constants";
import { classifyNsfwImage } from "@/libs/moderator";
import { createThumbnail } from "@/libs/replicate";
import { servedUfsUrl } from "@/libs/uploadthing";
import {
  insertHistoricalAvatarForUploadHistoricalAvatar,
  updateUserAvatar,
} from "@/queries/avatar";
import { findUserById, insertUserUploadForTavernUploader } from "@/queries/profile";
import type { DrizzleClient } from "@/server/db";
import { optimizeAvatarImage } from "@/server/utils/avatarImages";
import { claimImageUploadAllowance } from "@/server/utils/imageUploadAllowance";
import { claimTavernImageUpload } from "@/server/utils/tavernUploads";
import { getUserFederalStatus } from "@/utils/paypal";
import { canChangeContent } from "@/utils/permissions";

/** Image destinations shared by browser uploads and authenticated API clients. */
export const imageUploadRoutes = {
  characterSheetUploader: {
    maxFileSize: "8MB",
    description:
      "Staff character sprite sheet; returns the raw pixel-preserving URL without moderation.",
  },
  spriteAnimationUploader: {
    maxFileSize: "8MB",
    description: "Staff sprite animation atlas; returns a moderated image URL.",
  },
  imageUploader: {
    maxFileSize: "512KB",
    description: "Content artwork; returns a URL to use in a separate content update.",
  },
  conceptArtFrameUploader: {
    maxFileSize: "256KB",
    description: "Concept-art video frame; returns an image URL.",
  },
  tavernUploader: {
    maxFileSize: `${TAVERN_IMAGE_MAX_SIZE_MB}MB`,
    description: "Post image; records the upload in your image library.",
  },
  anbuUploader: {
    maxFileSize: "512KB",
    description:
      "ANBU image; records image history. Apply the URL with the ANBU endpoint.",
  },
  clanUploader: {
    maxFileSize: "512KB",
    description:
      "Clan image; records image history. Apply the URL with the clan endpoint.",
  },
  tournamentUploader: {
    maxFileSize: "512KB",
    description:
      "Tournament image; records image history. Apply the URL with the tournament endpoint.",
  },
  avatarNormalUploader: {
    maxFileSize: "512KB",
    description: "NORMAL federal status avatar; immediately changes your avatar.",
  },
  avatarSilverUploader: {
    maxFileSize: "1MB",
    description: "SILVER federal status avatar; immediately changes your avatar.",
  },
  avatarDiamondUploader: {
    maxFileSize: "2MB",
    description: "DIAMOND federal status avatar; immediately changes your avatar.",
  },
  avatarGoldUploader: {
    maxFileSize: "2MB",
    description: "GOLD federal status avatar; immediately changes your avatar.",
  },
} as const;

export type ImageUploadRoute = keyof typeof imageUploadRoutes;
export type UploadedImage = { key: string; ufsUrl: string; customId?: string | null };

/** Return the byte limit from the same size string enforced by UploadThing. */
export const imageUploadMaxBytes = (route: ImageUploadRoute) => {
  const size = imageUploadRoutes[route].maxFileSize;
  return Number.parseInt(size, 10) * (size.endsWith("KB") ? 1024 : 1024 * 1024);
};

/** Enforce the destination's account checks before accepting or downloading a file. */
export const authorizeImageUpload = async (
  database: DrizzleClient,
  userId: string,
  route: ImageUploadRoute,
) => {
  const { UploadThingError } = await import("uploadthing/server");
  const user = await findUserById(database, userId);
  if (!user) throw new UploadThingError("User not found");
  if (user.isBanned) throw new UploadThingError("You are banned");
  if (
    (route === "characterSheetUploader" || route === "spriteAnimationUploader") &&
    !canChangeContent(user.role)
  ) {
    throw new UploadThingError(
      `You do not have permission to upload content files. Your role: ${user.role}`,
    );
  }
  const federalRequirement =
    route === "avatarNormalUploader"
      ? "NORMAL"
      : route === "avatarSilverUploader"
        ? "SILVER"
        : route === "avatarGoldUploader"
          ? "GOLD"
          : route === "avatarDiamondUploader"
            ? "DIAMOND"
            : undefined;
  if (federalRequirement && getUserFederalStatus(user) !== federalRequirement)
    throw new UploadThingError(
      `You must be ${federalRequirement} to upload this avatar`,
    );
  if (route === "tavernUploader" && !(await claimTavernImageUpload(userId)))
    throw new UploadThingError(
      `Can only make ${TAVERN_IMAGE_UPLOAD_DAILY_LIMIT} tavern image upload attempts per day`,
    );
  // Claimed last, so a request refused by an earlier check keeps its attempt.
  if (
    usesImageUploadAllowance(route, user.role) &&
    !(await claimImageUploadAllowance(userId))
  )
    throw new UploadThingError(
      `Can only make ${AVATAR_UPLOAD_DAILY_LIMIT} image upload attempts per day`,
    );
  return { userId };
};

/**
 * Staff sprite routes and post images (which have their own allowance) skip the shared
 * player allowance, as does content artwork uploaded by staff who edit game content.
 */
const usesImageUploadAllowance = (route: ImageUploadRoute, role: UserRole) =>
  route !== "characterSheetUploader" &&
  route !== "spriteAnimationUploader" &&
  route !== "tavernUploader" &&
  !(route === "imageUploader" && canChangeContent(role));

/** Moderate stored images and remove rejected files before exposing a usable URL. */
const moderateUploadedImage = async (file: UploadedImage) => {
  const { UTApi } = await import("uploadthing/server");
  const utapi = new UTApi();
  try {
    const moderation = await classifyNsfwImage(file.ufsUrl, true);
    if (moderation.isNsfw) {
      await utapi.deleteFiles(file.key);
      return { fileUrl: "", error: moderation.reason };
    }
  } catch {
    await utapi.deleteFiles(file.key);
    return {
      fileUrl: "",
      error: "Unable to validate uploaded image. Please try another image.",
    };
  }
  return { fileUrl: servedUfsUrl(file) };
};

/** Apply the same moderation, history and avatar effects for every upload transport. */
export const completeImageUpload = async (
  database: DrizzleClient,
  route: ImageUploadRoute,
  userId: string,
  file: UploadedImage,
): Promise<{
  fileUrl: string;
  error?: string;
  userPatch?: { avatar: string; avatarLight: string | null };
}> => {
  // Staff sprite sheets must retain their original pixel coordinates and raw file URL.
  if (route === "characterSheetUploader") return { fileUrl: file.ufsUrl };
  const moderation = await moderateUploadedImage(file);
  if (moderation.error) return moderation;
  if (route === "tavernUploader") {
    await insertUserUploadForTavernUploader(database, { userId }, file);
    return moderation;
  }
  if (
    route === "imageUploader" ||
    route === "conceptArtFrameUploader" ||
    route === "spriteAnimationUploader"
  )
    return moderation;
  const historyUserId =
    route === "anbuUploader"
      ? "anbu-image"
      : route === "clanUploader"
        ? "clan-image"
        : route === "tournamentUploader"
          ? "tournament-image"
          : userId;
  const avatarUrl = route.startsWith("avatar")
    ? await optimizeAvatarImage(file)
    : moderation.fileUrl;
  const userPatch = getGeneratedAvatarPatch(
    avatarUrl,
    await createThumbnail(avatarUrl),
  );
  const [, userUpdate] = await Promise.all([
    insertHistoricalAvatarForUploadHistoricalAvatar(
      database,
      userPatch.avatar,
      userPatch.avatarLight,
      historyUserId,
    ),
    updateUserAvatar(database, userPatch, historyUserId),
  ]);
  if (historyUserId !== userId) return moderation;
  return {
    ...moderation,
    fileUrl: avatarUrl,
    userPatch: userUpdate.rowsAffected === 1 ? userPatch : undefined,
  };
};
