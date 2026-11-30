/** Run with an explicitly configured target: make bun run scripts/sync-character-assets.ts. */
import "dotenv/config";
import {
  compactPublishedCharacterAssets,
  seedCharacterAssets,
} from "../drizzle/seeds/characterSprites";
import { drizzleDB } from "../src/server/db";

const target = new URL(process.env.DATABASE_URL ?? "");
console.log(`Syncing character designs into ${target.hostname}${target.pathname}`);
console.log(await seedCharacterAssets(drizzleDB));
if (process.argv.includes("--compact"))
  console.log(await compactPublishedCharacterAssets(drizzleDB));
