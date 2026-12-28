import { z } from "zod";
import { parseSplashVideo, splashVideoLink } from "@/libs/splashVideo";
import { isBunnyCdnUrl, transformImageUrl } from "@/utils/image";

/** Only local game destinations are offered by the welcome board. */
const destination = z
  .string()
  .max(300)
  .regex(/^\/[A-Za-z0-9][A-Za-z0-9/_?=&%#.-]*$/);
const image = z.union([
  z.literal(""),
  z
    .url()
    .max(1000)
    .refine((value) => {
      try {
        const url = new URL(value);
        return (
          url.protocol === "https:" &&
          !url.username &&
          !url.password &&
          !url.port &&
          isBunnyCdnUrl(transformImageUrl(value))
        );
      } catch {
        return false;
      }
    }, "Use an uploaded game image from the game CDN"),
]);

/** One announcement, shared by staff editing and reviewed proposals. */
export const splashSchema = z
  .object({
    topicKey: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase words separated by hyphens"),
    name: z.string().trim().min(1).max(100),
    description: z
      .string()
      .trim()
      .min(1)
      .max(600)
      .refine(
        (value) => !splashVideoLink.test(value),
        "Use the YouTube video field for the video link.",
      ),
    image,
    videoUrl: z
      .string()
      .trim()
      .max(1000)
      .transform((value, ctx) => {
        if (!value) return "";
        const video = parseSplashVideo(value);
        if (video) return video.watchUrl;
        ctx.addIssue({
          code: "custom",
          message: "Paste an HTTPS link to a YouTube video.",
        });
        return z.NEVER;
      })
      .default(""),
    href: z.union([destination, z.literal("")]),
    linkLabel: z.string().trim().max(60),
    priority: z.number().int().min(-1000).max(1000),
    enabled: z.boolean(),
    startsAt: z.iso.datetime().nullable().default(null),
    endsAt: z.iso.datetime().nullable().default(null),
  })
  .refine((data) => data.href || data.videoUrl, {
    message: "Add a game destination or a YouTube video.",
    path: ["href"],
  })
  .refine((data) => !data.href || data.linkLabel, {
    message: "Enter the text for the game link.",
    path: ["linkLabel"],
  })
  .refine(
    (data) =>
      !data.startsAt ||
      !data.endsAt ||
      Date.parse(data.startsAt) < Date.parse(data.endsAt),
    {
      message: "The end must be after the start",
      path: ["endsAt"],
    },
  );
export type SplashFormInput = z.input<typeof splashSchema>;
export type SplashInput = z.infer<typeof splashSchema>;
