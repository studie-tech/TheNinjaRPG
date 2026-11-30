import { z } from "zod";
import { characterMediaCatalogValidator } from "@/validators/characterMedia";

/** Lower-density movement media is bound to the exact full-detail design it represents. */
export const characterMapManifestValidator = z.object({
  version: z.literal(1),
  profile: z.string().min(1).max(32),
  source: z.string().regex(/^[a-f0-9]{64}$/),
  density: z.union([z.literal(32), z.literal(64)]),
  catalog: characterMediaCatalogValidator,
});
