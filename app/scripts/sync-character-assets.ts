/** Run with an explicitly configured target: make bun run scripts/sync-character-assets.ts. */
import "dotenv/config";
import { seedCharacterAssets } from "../drizzle/seeds/characterModels";
import { drizzleDB } from "../src/server/db";

if (process.argv.length > 2)
  throw new Error("Usage: make bun run scripts/sync-character-assets.ts");

const target = new URL(process.env.DATABASE_URL ?? "");
console.log(`Syncing character designs into ${target.hostname}${target.pathname}`);
console.log(await seedCharacterAssets(drizzleDB));
