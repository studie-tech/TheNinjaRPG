import { eq, like } from "drizzle-orm";
import { nanoid } from "nanoid";
import { z } from "zod";
import { GameAssetTypes } from "@/drizzle/constants";
import { gameAsset } from "@/drizzle/schema";
import {
  prepareCharacterSheet,
  validateCharacterImages,
} from "@/libs/characterSprites/import";
import { CHARACTER_CORE_PROFILES } from "@/libs/characterSprites/library";
import { resolveCharacterAsset } from "@/libs/characterSprites/manifest";
import { packCharacterDesigns } from "@/libs/characterSprites/transport";
import {
  deletedReason,
  editedReason,
  outdateProposalsFor,
} from "@/libs/contentReview/outdate";
import { readCharacterModelDefinition } from "@/libs/rendering/world3d/modelLibrary";
import { reservedContentDeletionError } from "@/libs/reservedContent";
import { callDiscordContent } from "@/libs/socials";
import {
  deleteGameAssetForDelete,
  deleteUnreferencedCharacterAsset,
  fetchGameAsset,
  insertActionLogForDelete,
  insertActionLogForUpdate,
  insertGameAssetForCreate,
  listCharacterAssets,
  listGameAssetForGetAllNames,
  listGameAssetForGetNameTags,
  listGameAssetForGetSceneAssets,
  selectCharacterLibrary,
  selectDistinctGameAssetTagForGetAllGameAssetContentTagNames,
  selectGameAssetForGetAll,
  selectGameAssetForGetAllFolders,
  updateGameAssetForUpdate,
} from "@/queries/asset";
import { fetchUser } from "@/queries/profile";
import {
  baseServerResponse,
  createTRPCRouter,
  errorResponse,
  protectedProcedure,
  publicProcedure,
  serverError,
} from "@/server/api/trpc";
import { invalidateBattlefieldAssets } from "@/server/utils/caches/battlefieldAssets";
import {
  fetchCharacterSceneSources,
  invalidateCharacterSceneCatalog,
} from "@/server/utils/caches/characterSceneCatalog";
import {
  publishCharacterModel,
  validateCharacterModelResources,
} from "@/server/utils/characterModels";
import { canonicalJson } from "@/utils/canonicalJson";
import { calculateContentDiff } from "@/utils/diff";
import { canChangeContent } from "@/utils/permissions";
import { gameAssetCreationValidator, gameAssetValidator } from "@/validators/asset";
import {
  characterLayoutValidator,
  characterSheetValidator,
} from "@/validators/characterAsset";
import { characterManifestReferenceValidator } from "@/validators/characterManifest";
import { characterModelProfileValidator } from "@/validators/characterModel";
import { idSchema } from "@/validators/misc";

/** Only a server-side reviewer can restore the asset image from a saved snapshot. */
export type ModelReview = {
  expectedImage: string;
  restoreImage?: string;
  onSaved?: (image: string) => void;
};

// Metadata pages retain the public catalog envelope without packing each row.
const emptyAssetCatalog = packCharacterDesigns([]).catalog;

/** Public asset discovery and authenticated staff mutations through asset query helpers. */
export const gameAssetRouter = createTRPCRouter({
  /** A small discovery index lets staff request bounded groups of full design definitions. */
  getCharacterLibrary: publicProcedure
    .meta({ mcp: { description: "List character design IDs, names and visibility" } })
    .input(z.object({ profiles: z.array(idSchema.shape.id).min(1).max(128) }).nullish())
    .query(({ ctx, input }) => selectCharacterLibrary(ctx.drizzle, input?.profiles)),
  /** Published designs transfer CDN references; only inline drafts carry packed artwork. */
  getCharacterCatalog: publicProcedure
    .meta({
      mcp: { description: "Get character designs and variants" },
    })
    .input(z.object({ profiles: z.array(idSchema.shape.id).min(1).max(32) }))
    .query(async ({ ctx, input }) =>
      packCharacterDesigns(await listCharacterAssets(ctx.drizzle, input.profiles)),
    ),
  /** Renderers share frame layouts and omit design-editor metadata from their network snapshot. */
  getCharacterSceneCatalog: publicProcedure
    .meta({ mcp: { description: "Get the compiled character scene artwork catalog" } })
    .input(z.object({ profiles: z.array(idSchema.shape.id).min(1).max(16) }).nullish())
    .query(({ ctx, input }) =>
      fetchCharacterSceneSources(
        ctx.drizzle,
        input?.profiles ?? CHARACTER_CORE_PROFILES,
      ),
    ),
  /** Prepare immutable image files; only the separate asset save persists their design settings. */
  prepareCharacterSheet: protectedProcedure
    .input(
      z.object({
        image: z.url(),
        layout: characterLayoutValidator,
        z: z.number().int().min(-1000).max(1000),
      }),
    )
    .output(baseServerResponse.extend({ sheet: characterSheetValidator.optional() }))
    .mutation(async ({ ctx, input }) => {
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      if (user.isBanned || !canChangeContent(user.role))
        return errorResponse("Not allowed to upload character sheets.");
      try {
        return {
          success: true,
          message: "Sheet prepared. Save the design to apply it.",
          sheet: await prepareCharacterSheet(input),
        };
      } catch (error) {
        return errorResponse(
          error instanceof Error ? error.message : "Could not process this sheet.",
        );
      }
    }),
  /** Prepare verified model resources without changing the saved design until its asset is submitted. */
  prepareCharacterModel: protectedProcedure
    .input(
      z.object({
        id: z.string().min(1).max(32),
        model: characterModelProfileValidator,
      }),
    )
    .output(
      baseServerResponse.extend({
        manifest: characterManifestReferenceValidator.optional(),
        model: characterModelProfileValidator.optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const [user, asset] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchGameAsset(ctx.drizzle, input.id),
      ]);
      if (!asset || user.isBanned || !canChangeContent(user.role))
        return errorResponse("Not allowed to prepare character models.");
      if (input.model.profile !== input.id)
        return errorResponse("The model must belong to this character design.");
      try {
        const previous = await readCharacterModelDefinition(
          input.id,
          asset.characterManifest,
        );
        const prepared = await publishCharacterModel(input.model, previous);
        return {
          success: true,
          message: "Model prepared. Save the asset to publish this design.",
          ...prepared,
        };
      } catch (error) {
        return errorResponse(
          error instanceof Error
            ? error.message
            : "Could not prepare the character model.",
        );
      }
    }),
  /** Name pieces of matching assets; an empty `exactFolder` selects Unfiled exactly. */
  getNameTags: publicProcedure
    .meta({ mcp: { description: "Get game asset name tags" } })
    .input(
      z.object({
        type: z.enum(GameAssetTypes).optional(),
        selected: z.array(z.string()).optional(),
        exactFolder: z.string().optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const whereClauses = [
        ...(input.type ? [eq(gameAsset.type, input.type)] : []),
        ...(input.exactFolder !== undefined
          ? [eq(gameAsset.folder, input.exactFolder)]
          : []),
        ...(input.selected
          ? input.selected.map((t) => like(gameAsset.name, `%${t}%`))
          : []),
      ];
      const names = await listGameAssetForGetNameTags(ctx.drizzle, whereClauses);

      const tokenSet = new Set<string>();
      for (const n of names) {
        if (!n.name) continue;
        const parts = n.name
          .replace(/\d+/g, "")
          .split(/[-_]+/)
          .map((p) => p.trim())
          .filter((p) => p.length > 1);
        for (const p of parts) tokenSet.add(p);
      }
      const tags = Array.from(tokenSet);
      tags.sort((a, b) => a.localeCompare(b));
      return { tags };
    }),
  getAllNames: publicProcedure
    .meta({ mcp: { description: "Get all game asset names" } })
    .input(
      z.object({
        type: z.enum(GameAssetTypes).optional(),
        folderPrefix: z.boolean().optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      // Query
      let assets = await listGameAssetForGetAllNames(ctx.drizzle, input);
      // Filter by folder prefix
      if (input.folderPrefix) {
        assets = assets.map((a) => ({ ...a, name: `${a.folder}/${a.name}` }));
      }
      // Sort by name
      assets.sort((a, b) => a.name.localeCompare(b.name));
      // Return
      return assets;
    }),
  /** List assigned content tags for discovery and asset filtering. */
  getAllGameAssetContentTagNames: publicProcedure
    .meta({
      mcp: { description: "Get all game asset content tag names" },
    })
    .query(async ({ ctx }) => {
      return await selectDistinctGameAssetTagForGetAllGameAssetContentTagNames(
        ctx.drizzle,
      );
    }),
  getAllFolders: publicProcedure
    .meta({ mcp: { description: "Get all game asset folders" } })
    .input(z.object({ type: z.enum(GameAssetTypes).optional() }).nullish())
    .query(async ({ ctx, input }) => {
      // Return unique folders with counts
      return await selectGameAssetForGetAllFolders(ctx.drizzle, input ?? undefined);
    }),
  getAll: publicProcedure
    .meta({ mcp: { description: "Get all game assets with filtering" } })
    .input(
      z.object({
        name: z.string().optional(),
        tags: z.array(z.string()).optional(),
        type: z.enum(GameAssetTypes).optional(),
        folder: z.string().optional(),
        cursor: z.number().int().min(0).nullish(),
        limit: z.number().int().min(1).max(500),
        nameTokens: z.array(z.string()).optional(),
        includeAnimations: z.boolean().optional(),
        exactFolder: z.string().optional(),
        sort: z.enum(["newest", "oldest", "name-asc", "name-desc"]).optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const currentCursor = input.cursor ?? 0;
      // Use the same page cap for character and mixed library results.
      const limit =
        !input.type || input.type === "CHARACTER"
          ? Math.min(input.limit, 64)
          : input.limit;
      const skip = currentCursor * limit;
      // Look ahead one row to avoid an empty final page or a separate count query.
      const rows = await selectGameAssetForGetAll(ctx.drizzle, input, limit + 1, skip);
      return {
        data: { assets: rows.slice(0, limit), catalog: emptyAssetCatalog },
        nextCursor: rows.length > limit ? currentCursor + 1 : null,
      };
    }),
  getSceneAssets: publicProcedure
    .meta({ mcp: { description: "Get scene assets by IDs" } })
    .input(z.object({ assetIds: z.array(z.string()) }))
    .query(async ({ ctx, input }) => {
      return await listGameAssetForGetSceneAssets(ctx.drizzle, input);
    }),
  get: publicProcedure
    .meta({ mcp: { description: "Get a game asset by ID" } })
    .input(idSchema)
    .query(async ({ ctx, input }) => {
      const result = await fetchGameAsset(ctx.drizzle, input.id);
      if (!result) {
        throw serverError("NOT_FOUND", "gameAsset not found");
      }
      return result.type === "CHARACTER"
        ? { ...result, characterConfig: null }
        : result;
    }),
  update: protectedProcedure
    .input(
      z.object({
        id: z.string(),
        data: gameAssetValidator,
        expectedManifestSha256:
          characterManifestReferenceValidator.shape.sha256.nullish(),
      }),
    )
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const [user, storedEntry] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchGameAsset(ctx.drizzle, input.id),
      ]);
      if (!storedEntry || !canChangeContent(user.role) || user.isBanned) {
        return errorResponse(`Not allowed to edit gameAsset`);
      }
      const native = input.data.characterManifest;
      const { modelReview }: typeof ctx & { modelReview?: ModelReview } = ctx;
      const changed = "The asset changed. Reload it before saving again.";
      if (
        native &&
        (input.expectedManifestSha256 !==
          (storedEntry.characterManifest?.sha256 ?? null) ||
          (modelReview && modelReview.expectedImage !== storedEntry.image))
      )
        return errorResponse(changed);
      const entry = native ? storedEntry : await resolveCharacterAsset(storedEntry);
      if (entry.type === "CHARACTER" && input.data.type !== "CHARACTER")
        return errorResponse("Character designs must remain character assets.");
      if (!native && entry.characterManifest?.format === "model")
        return errorResponse(
          "A native character model cannot be replaced with sprite sheets.",
        );
      if (input.data.type === "CHARACTER" && entry.id.length > 32)
        return errorResponse(
          "Character design IDs must be at most 32 characters. Create a new character asset instead.",
        );
      if (input.data.type === "CHARACTER" && !input.data.characterConfig && !native)
        return errorResponse("Configure both body styles before saving this design.");
      if (input.data.type !== "CHARACTER" && (input.data.characterConfig || native))
        return errorResponse("Character settings require a character asset.");
      if (native) {
        if (input.data.characterConfig)
          return errorResponse("Native designs cannot include sprite sheet settings.");
        try {
          const [model, previous] = await Promise.all([
            readCharacterModelDefinition(entry.id, native),
            readCharacterModelDefinition(entry.id, entry.characterManifest),
          ]);
          if (!model) return errorResponse("The native model is unavailable.");
          const verified = await validateCharacterModelResources(model, previous);
          if (
            canonicalJson(verified.presentation.surfaces) !==
            canonicalJson(model.presentation?.surfaces)
          )
            return errorResponse(
              "Prepare the model to refresh its surface controls before saving.",
            );
          input.data.image =
            modelReview?.restoreImage ?? model.presentation?.poster ?? entry.image;
          input.data.licenseDetails = "";
          input.data.url = "";
        } catch (error) {
          return errorResponse(
            error instanceof Error
              ? error.message
              : "Could not validate this character model.",
          );
        }
      }
      if (input.data.characterConfig) {
        input.data.licenseDetails = "";
        input.data.url = "";
        try {
          await validateCharacterImages(
            input.data.characterConfig,
            entry.characterConfig,
          );
        } catch (error) {
          return errorResponse(
            error instanceof Error
              ? error.message
              : "Could not validate the sprite sheets.",
          );
        }
      }
      if (input.data.characterConfig)
        input.data.image =
          input.data.characterConfig.variants[
            `male/${input.data.characterConfig.defaultColor}/${input.data.characterConfig.defaultEyes}`
          ]![0]!.image;
      // Calculate diff
      const diff = calculateContentDiff(entry, {
        id: entry.id,
        createdAt: entry.createdAt,
        ...input.data,
      });
      const updated = await updateGameAssetForUpdate(ctx.drizzle, input, entry);
      if (!updated.rowsAffected) return errorResponse(changed);
      // Keep rollback possible even when a post-write side effect throws.
      if (native) modelReview?.onSaved?.(input.data.image);
      // Earlier snapshots cannot prove eligibility after overlapping staff writes.
      const writes = await Promise.allSettled([
        entry.type === "CHARACTER" || input.data.type === "CHARACTER"
          ? invalidateCharacterSceneCatalog()
          : null,
        invalidateBattlefieldAssets(),
        insertActionLogForUpdate(ctx.drizzle, ctx, diff, entry),
      ]);
      const failed = writes.find((result) => result.status === "rejected");
      if (failed) throw failed.reason;
      await outdateProposalsFor(
        ctx.drizzle,
        "GAME_ASSET",
        [entry.id],
        editedReason("GAME_ASSET", entry.name, user.username),
      );
      await callDiscordContent(user.username, entry.name, diff, entry.image);
      return { success: true, message: `Data updated: ${diff.join(". ")}` };
    }),
  create: protectedProcedure
    // Preserve no-input placeholder creation alongside named library creation.
    .input(gameAssetCreationValidator.nullish())
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      if (!canChangeContent(user.role) || user.isBanned) {
        return errorResponse(`Not allowed to create gameAsset`);
      }
      const id = nanoid();
      await insertGameAssetForCreate(ctx.drizzle, id, ctx, input ?? undefined);
      if (input?.type === "CHARACTER") await invalidateCharacterSceneCatalog();
      return { success: true, message: id };
    }),
  delete: protectedProcedure
    .input(idSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const [user, entry] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchGameAsset(ctx.drizzle, input.id),
      ]);
      if (!canChangeContent(user.role) || user.isBanned) {
        return errorResponse(`Not allowed to delete gameAsset`);
      }
      if (!entry) {
        // A prior delete may have committed before its shared invalidation failed.
        await invalidateBattlefieldAssets();
        return errorResponse(`Not allowed to delete gameAsset`);
      }
      const reservedError = reservedContentDeletionError("asset", entry.id);
      if (reservedError) return errorResponse(reservedError);
      if (entry.type === "CHARACTER") {
        const deleted = await deleteUnreferencedCharacterAsset(ctx.drizzle, entry.id);
        if (!deleted.rowsAffected)
          return errorResponse(
            "This design is used by an item or variant. Reassign its appearances before deleting it.",
          );
        // Finish shared invalidation before returning an independent log failure.
        const writes = await Promise.allSettled([
          invalidateCharacterSceneCatalog(),
          invalidateBattlefieldAssets(),
          insertActionLogForDelete(ctx.drizzle, ctx, entry),
        ]);
        const failed = writes.find((result) => result.status === "rejected");
        if (failed) throw failed.reason;
      } else {
        // Finish shared invalidation before returning an independent log failure.
        const writes = await Promise.allSettled([
          deleteGameAssetForDelete(ctx.drizzle, input).then(
            invalidateBattlefieldAssets,
          ),
          insertActionLogForDelete(ctx.drizzle, ctx, entry),
        ]);
        const failed = writes.find((result) => result.status === "rejected");
        if (failed) throw failed.reason;
      }
      await outdateProposalsFor(
        ctx.drizzle,
        "GAME_ASSET",
        [entry.id],
        deletedReason("GAME_ASSET", entry.name, user.username),
      );
      return { success: true, message: `gameAsset deleted` };
    }),
});
