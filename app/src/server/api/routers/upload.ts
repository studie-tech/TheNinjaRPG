import { z } from "zod";
import {
  baseServerResponse,
  createTRPCRouter,
  errorResponse,
  protectedProcedure,
} from "@/server/api/trpc";
import {
  MAX_INLINE_IMAGE_BYTES,
  prepareImageUpload,
} from "@/server/utils/imageUploadSource";
import {
  authorizeImageUpload,
  completeImageUpload,
  type ImageUploadRoute,
  imageUploadMaxBytes,
  imageUploadRoutes,
} from "@/server/utils/imageUploads";

export const uploadRouter = createTRPCRouter({
  getImageUploadOptions: protectedProcedure
    .meta({
      mcp: {
        description:
          "List image upload destinations, byte limits and side effects. All uploads enforce the website's account permissions. Images are moderated except staff-only character sprite sheets, which return raw pixel-preserving URLs.",
      },
    })
    .query(() => ({
      maxInlineBytes: MAX_INLINE_IMAGE_BYTES,
      destinations: Object.entries(imageUploadRoutes).map(([destination, config]) => ({
        destination,
        ...config,
        maxBytes: imageUploadMaxBytes(destination as ImageUploadRoute),
      })),
    })),
  image: protectedProcedure
    .meta({
      mcp: {
        description:
          "Upload an image from raw base64 (about 3 MB; see maxInlineBytes) or a direct public HTTPS URL (full destination limit). Inspect upload.getImageUploadOptions first. Returns fileUrl for a separate content edit; avatar destinations immediately change your avatar. Local paths are not accessible to this remote server.",
      },
    })
    .input(
      z.object({
        destination: z.enum(
          Object.keys(imageUploadRoutes) as [ImageUploadRoute, ...ImageUploadRoute[]],
        ),
        fileName: z
          .string()
          .min(1)
          .max(180)
          .regex(
            /^[^\p{Cc}/\\]+$/u,
            "Use a file name without paths or control characters",
          ),
        source: z.discriminatedUnion("type", [
          z.object({
            type: z.literal("base64"),
            data: z
              .string()
              .min(1)
              .max(4 * Math.ceil(MAX_INLINE_IMAGE_BYTES / 3)),
          }),
          z.object({ type: z.literal("url"), url: z.url().max(2048) }),
        ]),
      }),
    )
    .output(
      baseServerResponse.extend({
        fileUrl: z.string().optional(),
        userPatch: z
          .object({ avatar: z.string(), avatarLight: z.string().nullable() })
          .optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { UploadThingError, UTApi } = await import("uploadthing/server");
      try {
        await authorizeImageUpload(ctx.drizzle, ctx.userId, input.destination);
        const file = await prepareImageUpload(
          input.destination,
          input.fileName,
          input.source,
        );
        const uploaded = await new UTApi().uploadFiles(file);
        if (uploaded.error) return errorResponse(uploaded.error.message);
        const result = await completeImageUpload(
          ctx.drizzle,
          input.destination,
          ctx.userId,
          uploaded.data,
        );
        if (result.error) return errorResponse(result.error);
        return { success: true, message: "Image uploaded", ...result };
      } catch (error) {
        if (error instanceof UploadThingError) return errorResponse(error.message);
        throw error;
      }
    }),
});
