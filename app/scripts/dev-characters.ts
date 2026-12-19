/** Prepare the bundled character designs before a managed local Next server starts. */
import { characterModelSeedAssets } from "../drizzle/data/characterModels/seed";
import type { DrizzleClient } from "../src/server/db";
import { characterManifestReferenceValidator } from "../src/validators/characterManifest";

/** Exact loopback and Compose proxy names; a remote database is never backfilled automatically. */
export const isLocalCharacterDatabase = (value: string | undefined) => {
  try {
    const url = new URL(value ?? "");
    return (
      ["http:", "https:"].includes(url.protocol) &&
      ["localhost", "127.0.0.1", "[::1]", "planetscale", "tnr_planetscale"].includes(
        url.hostname,
      )
    );
  } catch {
    return false;
  }
};

/** Read catalog readiness, optionally backfilling missing designs in local development. */
export const prepareDevCharacter = async ({
  databaseUrl,
  readOnly = false,
  client,
}: {
  databaseUrl: string | undefined;
  readOnly?: boolean;
  client?: DrizzleClient;
}): Promise<DevCharacterReport> => {
  if (
    process.env.NODE_ENV === "production" ||
    process.env.VERCEL ||
    process.env.VERCEL_ENV
  )
    return {
      status: "skipped",
      message: "character setup runs only in local development.",
    };
  try {
    new URL(databaseUrl ?? "");
  } catch {
    return {
      status: "unavailable",
      message: "Configure a valid DATABASE_URL in app/.env.",
    };
  }
  if (!isLocalCharacterDatabase(databaseUrl))
    return {
      status: "skipped",
      message: "DATABASE_URL is not a local development proxy.",
    };

  try {
    // Loading the application client only after the guard also keeps remote doctor runs offline.
    const database = client ?? (await import("../src/server/db")).drizzleDB;
    const { listCharacterAssets } = await import("../src/queries/asset");
    if (!readOnly) {
      const { seedCharacterAssets } = await import("../drizzle/seeds/characterModels");
      await seedCharacterAssets(database);
    }
    const [assets, baseline] = await Promise.all([
      listCharacterAssets(database),
      characterModelSeedAssets(),
    ]);
    const required = baseline.map((asset) => asset.id);
    const saved = new Map(assets.map((asset) => [asset.id, asset]));
    const missing = required.filter((id) => !saved.has(id));
    const invalid = required.filter((id) => {
      const asset = saved.get(id);
      // Existing sheet edits need an explicit native migration; startup must preserve staff data.
      return asset && (
        asset.characterConfig !== null ||
        asset.characterManifest?.format !== "model" ||
        !characterManifestReferenceValidator.safeParse(asset.characterManifest).success
      );
    });
    // A valid staff edit can differ from the bundle and still be usable locally.
    const invalidIds = new Set(invalid);
    const differingManifests = baseline.flatMap(({ id, characterManifest }) => {
      const current = saved.get(id)?.characterManifest;
      return current && !invalidIds.has(id) && current.sha256 !== characterManifest.sha256
        ? [id]
        : [];
    });
    const ready = missing.length === 0 && invalid.length === 0;
    return {
      status: ready ? "ready" : "incomplete",
      designs: required.length - missing.length,
      expectedDesigns: required.length,
      missing,
      invalid,
      differingManifests,
      message: ready
        ? differingManifests.length > 0
          ? `${differingManifests.length} local character manifests differ from the bundle. Existing artwork is preserved. Check these IDs before visual comparisons.`
          : "Native character designs and model references are configured."
        : readOnly && missing.length > 0
          ? "Run make dev-prepare to add missing character designs. Restart an already running server with make dev-down then make dev-up to refresh its scene catalog. Existing designs are preserved."
          : "Repair the listed character designs in the asset editor; existing artwork is preserved.",
    };
  } catch (error) {
    // Driver errors can include SQL, full artwork JSON or connection details.
    return {
      status: "unavailable",
      message:
        error instanceof Error &&
        /^GameAsset ID [a-zA-Z0-9_-]{1,32} belongs to another media type; character sync stopped\.$/.test(
          error.message,
        )
          ? error.message
          : "Could not prepare character designs. Check the local database connection, access to the native CDN index, and current schema migrations, including GameAsset.characterManifest and the native character catalog, then run make dev-prepare.",
    };
  }
};

type DevCharacterReport = {
  status: "ready" | "incomplete" | "unavailable" | "skipped";
  message: string;
  designs?: number;
  expectedDesigns?: number;
  missing?: string[];
  invalid?: string[];
  differingManifests?: string[];
};

if (import.meta.main) {
  const report = await prepareDevCharacter({ databaseUrl: process.env.DATABASE_URL });
  console.log(`dev-characters: ${JSON.stringify(report)}`);
  if (report.status !== "ready" && report.status !== "skipped") process.exitCode = 1;
}
