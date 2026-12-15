import { z } from "zod";
import { kessenCatalogCards } from "@/libs/kessen/catalog";
import { catalogById, normalizeDeckCards, validateDeck } from "@/libs/kessen/deck";
import {
  EMPTY_KESSEN_GAUNTLET,
  gauntletChapters,
  opponentKey,
} from "@/libs/kessen/gauntlet";
import { listKessenCards, listKessenPackItems } from "@/queries/kessen";
import {
  findKessenGauntlet,
  insertKessenGauntlet,
  insertKessenGauntletLog,
  listKessenGauntletAi,
  recordChapterWins,
  updateKessenGauntlet,
} from "@/queries/kessenGauntlet";
import { fetchUser } from "@/queries/profile";
import {
  createTRPCRouter,
  errorResponse,
  protectedProcedure,
  serverError,
} from "@/server/api/trpc";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";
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
      const [user, ais, rows, configurations, packs] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        listKessenGauntletAi(ctx.drizzle),
        listKessenCards(ctx.drizzle),
        findKessenGauntlet(ctx.drizzle),
        listKessenPackItems(ctx.drizzle),
      ]);
      if (!canChangeContent(user.role))
        return errorResponse("Content editing permission required.");
      const catalog = catalogById(kessenCatalogCards(rows));
      const configuration = input.configuration;
      const chapters = gauntletChapters(configuration);
      for (const chapter of chapters) {
        for (const reward of [
          ...(chapter.completion ?? []),
          ...chapter.opponents.flatMap((o) => [
            ...(o.firstWin ?? []),
            ...(o.repeat ?? []),
          ]),
        ]) {
          if (
            !catalog[reward.itemId]?.isCollectible &&
            !packs.some((p) => p.id === reward.itemId)
          )
            return errorResponse("Choose an available card or pack for each reward.");
        }
        for (const opponent of chapter.opponents) {
          opponent.cards = normalizeDeckCards(opponent.cards);
          if (
            opponent.dropCardIds?.some(
              (id) =>
                !catalog[id]?.isCollectible ||
                catalog[id]?.kind === "LEADER" ||
                catalog[id]?.variant !== "STANDARD",
            )
          )
            return errorResponse(
              "Choose collectible standard non-leader cards for drops.",
            );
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
      }
      const previous = configurations[0];
      const backfills: { id: string; keys: string[] }[] = [];
      if (previous?.revision === input.revision) {
        for (const chapter of gauntletChapters(previous.configuration)) {
          const keys = chapter.opponents.map((o) => opponentKey(chapter, o));
          const current = chapters.find((c) => c.id === chapter.id);
          if (
            keys.length &&
            chapter.published !== false &&
            (!current ||
              current.published === false ||
              !current.opponents.length ||
              current.opponents.some((o) => !keys.includes(opponentKey(current, o))))
          ) {
            backfills.push({ id: chapter.id ?? "circuit", keys });
          }
        }
      }
      // The revision update and inserts for completed rosters cannot share one SQL statement.
      const result =
        input.revision === 0
          ? await insertKessenGauntlet(ctx.drizzle, configuration)
          : backfills.length === 0
            ? await updateKessenGauntlet(ctx.drizzle, input.revision, configuration)
            : await retryOnDeadlock(() =>
                ctx.drizzle.transaction(async (tx) => {
                  const write = await updateKessenGauntlet(
                    tx,
                    input.revision,
                    configuration,
                  );
                  if (write.rowsAffected !== 1) return write;
                  const now = new Date();
                  for (const { id, keys } of backfills)
                    await recordChapterWins(tx, id, keys, now);
                  return write;
                }),
              );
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
