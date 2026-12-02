import { beforeEach, expect, it } from "bun:test";
import { readFile } from "node:fs/promises";
import { eq } from "drizzle-orm";
import source from "@/drizzle/data/characterSprites/index.json";
import { gameAsset } from "@/drizzle/schema";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
  runRawSql,
} from "../setup/testDatabase";

const migration = await readFile(
  new URL("../../drizzle/migrations/0210_aspiring_felicia_hardy.sql", import.meta.url),
  "utf8",
);
const statements = migration
  .split(/;\n/)
  .map((entry) => entry.replace(/^\s*--.*$/gm, "").trim())
  .filter((entry) => /`characterManifest`/.test(entry));
const profiles = source.profiles as Record<
  string,
  { name: string; manifest: { url: string; sha256: string } }
>;
/** The long hair's manifest before the edition that adds violet. */
const PREVIOUS_HAIR = {
  url: "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwvcmBCT2j854CWbaITZyegfXimvd7s16cO0h",
  sha256: "240d9ec8c9acee6b852085a823c96c754f6930d355bc30af8c03ed7e619320cc",
  bytes: 2378,
  category: "hair" as const,
};
const RETIRED = {
  type: "CHARACTER" as const,
  image: "https://ui0arpl8sm.ufs.sh/f/retired",
  url: "",
  hidden: false,
  folder: "LPC",
  licenseDetails: "",
  characterConfig: { version: 2, category: "equipment", variants: {} } as never,
  characterManifest: null,
};

describeWithDatabase("character catalog migration", () => {
  beforeEach(async () => {
    await resetTables(gameAsset);
    const database = await getTestDatabase();
    await database.insert(gameAsset).values([
      { ...RETIRED, id: "armarmour", name: "LPC armarmour" },
      {
        ...RETIRED,
        id: "hair-long",
        name: "Character hair long",
        characterConfig: null,
        characterManifest: PREVIOUS_HAIR,
        folder: "Characters",
      },
      // A staff edit of a published design keeps its own configuration.
      {
        ...RETIRED,
        id: "axe",
        name: "Staff axe",
        characterManifest: profiles.axe!.manifest as never,
      },
    ]);
    for (const statement of statements) await runRawSql(statement);
  });

  it("publishes designs still in the retired format and adds every missing design", async () => {
    const database = await getTestDatabase();
    const rows = await database.query.gameAsset.findMany({
      where: eq(gameAsset.type, "CHARACTER"),
    });
    expect(rows.length).toBe(Object.keys(profiles).length);
    const armour = rows.find((row) => row.id === "armarmour");
    expect(armour).toEqual(
      expect.objectContaining({
        name: profiles.armarmour!.name,
        characterConfig: null,
        characterManifest: expect.objectContaining({
          sha256: profiles.armarmour!.manifest.sha256,
        }),
      }),
    );
    const axe = rows.find((row) => row.id === "axe");
    expect(axe?.name).toBe("Staff axe");
    expect(axe?.characterConfig).not.toBeNull();
  });

  it("advances the published long hair to the edition with violet", async () => {
    const database = await getTestDatabase();
    const hair = await database.query.gameAsset.findFirst({
      where: eq(gameAsset.id, "hair-long"),
    });
    expect(hair?.characterManifest?.sha256).toBe(
      profiles["hair-long"]!.manifest.sha256,
    );
    expect(hair?.characterManifest?.sha256).not.toBe(PREVIOUS_HAIR.sha256);
  });
});
