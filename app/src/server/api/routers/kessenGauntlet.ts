import { z } from "zod";
import { kessenCatalogCards } from "@/libs/kessen/catalog";
import { catalogById, normalizeDeckCards, validateDeck } from "@/libs/kessen/deck";
import { EMPTY_KESSEN_GAUNTLET } from "@/libs/kessen/gauntlet";
import { listKessenCards } from "@/queries/kessen";
import {
  findKessenGauntlet,
  insertKessenGauntlet,
  insertKessenGauntletLog,
  listKessenGauntletAi,
  updateKessenGauntlet,
} from "@/queries/kessenGauntlet";
import { fetchUser } from "@/queries/profile";
import {
  createTRPCRouter,
  errorResponse,
  protectedProcedure,
  serverError,
} from "@/server/api/trpc";
import { calculateContentDiff } from "@/utils/diff";
import { canChangeContent } from "@/utils/permissions";
import { kessenGauntletConfigurationSchema } from "@/validators/kessenGauntlet";

/** Staff configuration of Circuit artwork and additional Gauntlet AI decks. */
export const kessenGauntletRouter = createTRPCRouter({
  get: protectedProcedure.query(async ({ ctx }) => {
    const [user, rows, ais] = await Promise.all([
      fetchUser(ctx.drizzle, ctx.userId),
      findKessenGauntlet(ctx.drizzle),
      listKessenGauntletAi(ctx.drizzle),
    ]);
    if (!canChangeContent(user.role))
      throw serverError("FORBIDDEN", "Content editing permission required.");
    return {
      revision: rows[0]?.revision ?? 0,
      configuration: rows[0]?.configuration ?? EMPTY_KESSEN_GAUNTLET,
      ais,
    };
  }),
  save: protectedProcedure
    .input(
      z.object({
        revision: z.int().min(0),
        configuration: kessenGauntletConfigurationSchema,
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const [user, ais, rows, configurations] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        listKessenGauntletAi(ctx.drizzle),
        listKessenCards(ctx.drizzle),
        findKessenGauntlet(ctx.drizzle),
      ]);
      if (!canChangeContent(user.role))
        return errorResponse("Content editing permission required.");
      const catalog = catalogById(kessenCatalogCards(rows));
      const configuration = {
        ...input.configuration,
        opponents: input.configuration.opponents.map((opponent) => ({
          ...opponent,
          cards: normalizeDeckCards(opponent.cards),
        })),
      };
      for (const opponent of configuration.opponents) {
        const ai = ais.find((entry) => entry.userId === opponent.aiId);
        if (!ai)
          return errorResponse("Choose an AI marked as Gauntlet in the AI editor.");
        const validation = validateDeck(
          { leaderId: opponent.leaderId, cards: opponent.cards },
          catalog,
        );
        if (!validation.ok)
          return errorResponse(
            `${ai.username}: ${validation.errors.map((error) => error.message).join(" ")}`,
          );
      }
      const result =
        input.revision === 0
          ? await insertKessenGauntlet(ctx.drizzle, configuration)
          : await updateKessenGauntlet(ctx.drizzle, input.revision, configuration);
      if (result.rowsAffected !== 1)
        return errorResponse(
          "Another editor saved changes. Reload the configuration before saving again.",
        );
      await insertKessenGauntletLog(
        ctx.drizzle,
        ctx.userId,
        calculateContentDiff(
          configurations[0]?.configuration ?? EMPTY_KESSEN_GAUNTLET,
          configuration,
        ),
      );
      return {
        success: true,
        message: "Gauntlet saved.",
        revision: input.revision + 1,
        configuration,
      };
    }),
});
