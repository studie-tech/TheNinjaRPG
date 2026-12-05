import { z } from "zod";
import { RYO_CAP } from "@/drizzle/constants";
import { ryoOfferAboveCapMessage } from "@/libs/blackmarket";

/** Reputation and ryo offered in a black market trade; the price must fit in a seller's bank. */
export const blackMarketOfferSchema = z.object({
  reps: z.coerce.number().int().min(1),
  ryo: z.coerce.number().int().min(1).max(RYO_CAP, ryoOfferAboveCapMessage),
});
export type BlackMarketOfferSchemaInput = z.input<typeof blackMarketOfferSchema>;
export type BlackMarketOfferSchema = z.infer<typeof blackMarketOfferSchema>;
