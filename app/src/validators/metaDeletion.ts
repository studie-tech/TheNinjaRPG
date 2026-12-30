import { z } from "zod";

export const metaDeletionPayloadSchema = z.object({
  algorithm: z.literal("HMAC-SHA256"),
  user_id: z.string().regex(/^[1-9]\d{0,31}$/),
  issued_at: z.number().int().positive(),
});

export type MetaDeletionPayload = z.infer<typeof metaDeletionPayloadSchema>;

export const clerkLinkTimestampSchema = z.number().int().positive();

// The SDK's user list lacks provider_user_id filtering. The raw account also
// includes created_at, needed to protect a subsequent Facebook authorization.
const userSchema = z.object({
  id: z.string().regex(/^user_[A-Za-z0-9]+$/),
  created_at: z.number(),
  updated_at: z.number(),
  username: z.string().nullish(),
  first_name: z.string().nullable(),
  last_name: z.string().nullable(),
  has_image: z.boolean(),
  image_url: z.string(),
  email_addresses: z.array(
    z.object({
      email_address: z.string().min(1),
      verification: z
        .object({ strategy: z.string().nullish(), status: z.string().nullish() })
        .nullish(),
      linked_to: z.array(z.object({ id: z.string() })),
    }),
  ),
  external_accounts: z.array(
    z.object({
      id: z.string(),
      external_account_id: z.string().nullish(),
      identification_id: z.string().nullish(),
      provider: z.string(),
      provider_user_id: z.string(),
      created_at: z.unknown().optional(),
      email_address: z.string().nullish(),
      first_name: z.string().nullish(),
      last_name: z.string().nullish(),
      image_url: z.string().nullish(),
    }),
  ),
});

export const clerkLookupSchema = z.array(userSchema).max(1);
