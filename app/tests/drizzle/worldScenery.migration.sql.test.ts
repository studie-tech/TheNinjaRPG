import { expect, it } from "bun:test";
import type mysql from "mysql2/promise";
import { readMigration, withMigrationSandbox } from "../setup/migrations";
import { describeWithDatabase } from "../setup/testDatabase";

const sourceId = "RJl-uOXFYoHlxcgkptJF3";
const sourceHash = "5885bdf64db8d6304bb156113f3c8bc7f9f278a87dfdbc95254557aa15dd6bb8";
const fittedId = "WorldSkyglassFitV1";
const migration = (await readMigration("0240_dusty_mole_man.sql")).split(/;\n/);
const statements = migration.filter((statement) => statement.includes(`'${fittedId}'`));
if (statements.length !== 2)
  throw new Error("Expected the two map revision statements");
const insert = statements[0]!;
const archive = statements[1]!;
const insertSource = `INSERT INTO SectorMap
  (id,sector,name,width,height,status,version,sourceHash,rawTiledJson,normalizedJson)
  VALUES (?,210,'Wreck shoreline',26,26,'PUBLISHED',8,?,?,?)`;
const readRows = `SELECT id,status,version,sourceHash,rawTiledJson,normalizedJson FROM SectorMap ORDER BY id`;

/** Authored source: id, raw/normalized index, asset, tile, pixel, scale and offsets. */
const placements: (readonly [
  string,
  number,
  number,
  string,
  number,
  number,
  number,
  number,
  number,
  number | null,
  number | null,
])[] = [
  ["148", 53, 53, "cargo", 12, 4, 608, 252, 1.5, -0.2, 0.1],
  ["232", 137, 137, "cargo", 13, 3, 656, 224, 1.35, 0.22, -0.05],
  ["215", 120, 120, "cargo", 18, 6, 896, 364, 1.33, 0.07, -0.13],
  ["221", 126, 126, "cargo", 20, 6, 992, 364, 1.32, 0.29, -0.14],
  ["151", 56, 56, "cargo", 14, 3, 704, 196, 1.3, -0.1, null],
  ["217", 122, 122, "cargo", 19, 6, 944, 392, 1.27, 0.31, -0.13],
  ["162", 67, 67, "cargo", 0, 1, 32, 84, 1.27, -0.24, 0.26],
  ["220", 125, 125, "cargo", 20, 6, 992, 364, 1.24, -0.34, -0.02],
  ["224", 129, 129, "cargo", 20, 7, 992, 420, 1.23, 0.07, -0.11],
  ["211", 116, 116, "cargo", 17, 5, 848, 336, 1.23, -0.22, 0.1],
  ["149", 54, 54, "cargo", 12, 4, 608, 252, 1.2, 0.25, -0.2],
  ["230", 135, 135, "cargo", 6, 2, 320, 140, 1.2, 0.1, 0.05],
  ["169", 74, 74, "cargo", 9, 2, 464, 168, 1.13, 0.08, -0.31],
  ["166", 71, 71, "cargo", 1, 2, 80, 168, 1.12, -0.04, -0.13],
  ["233", 138, 138, "cargo", 13, 3, 656, 224, 1.1, 0.32, 0.12],
  ["234", 139, 139, "cargo", 13, 3, 656, 224, 0.9, 0.2, 0.3],
  ["225", 130, 130, "cargo", 20, 7, 992, 420, 0.69, 0.1, -0.02],
  ["219", 124, 124, "cargo", 19, 6, 944, 392, 0.67, -0.01, 0.17],
  ["223", 128, 128, "cargo", 20, 6, 992, 364, 0.67, 0.16, -0.27],
  ["218", 123, 123, "cargo", 19, 6, 944, 392, 0.59, 0.17, -0.22],
  ["222", 127, 127, "cargo", 20, 6, 992, 364, 0.59, -0.05, 0.19],
  ["212", 117, 117, "cargo", 17, 5, 848, 336, 0.58, -0.08, -0.14],
  ["216", 121, 121, "cargo", 18, 6, 896, 364, 0.57, -0.08, -0.25],
  ["210", 115, 115, "cargo", 16, 5, 800, 308, 0.57, 0.35, -0.13],
  ["214", 119, 119, "cargo", 18, 5, 896, 308, 0.56, 0.33, -0.26],
  ["227", 132, 132, "cargo", 21, 5, 1040, 336, 0.55, -0.36, -0.16],
  ["187", 92, 92, "planks", 22, 8, 1088, 476, 1.11, 0.08, -0.1],
  ["181", 86, 86, "planks", 21, 7, 1040, 448, 1.35, 0.03, 0.08],
  ["185", 90, 90, "planks", 23, 7, 1136, 448, 1.23, 0.09, -0.03],
  ["182", 87, 87, "planks", 21, 7, 1040, 448, 1.31, 0.31, -0.1],
  ["184", 89, 89, "planks", 22, 7, 1088, 420, 1.34, 0.16, -0.11],
  ["183", 88, 88, "planks", 22, 7, 1088, 420, 1.12, 0.06, -0.24],
  ["180", 85, 85, "planks", 20, 7, 992, 420, 1.33, 0.39, -0.3],
  ["177", 82, 82, "planks", 19, 6, 944, 392, 1.19, -0.31, 0.14],
  ["179", 84, 84, "planks", 23, 6, 1136, 392, 1.32, -0.03, -0.04],
  ["178", 83, 83, "planks", 20, 6, 992, 364, 1.15, 0.11, -0.03],
  ["173", 78, 78, "planks", 19, 5, 944, 336, 1.14, -0.19, 0.17],
  ["176", 81, 81, "planks", 21, 5, 1040, 336, 1.39, -0.19, -0.29],
  ["175", 80, 80, "planks", 20, 5, 992, 308, 1.22, -0.29, -0.08],
  ["174", 79, 79, "planks", 20, 5, 992, 308, 1.36, 0.11, -0.3],
  ["170", 75, 75, "planks", 7, 3, 368, 224, 1.37, 0.03, 0.18],
  ["167", 72, 72, "planks", 1, 2, 80, 168, 1.39, -0.27, -0.35],
  ["161", 66, 66, "planks", 0, 1, 32, 84, 1.16, -0.1, 0.14],
  ["160", 65, 65, "planks", 5, 0, 272, 56, 1.25, -0.01, -0.02],
];

/** Include all guarded source placements alongside unrelated map data. */
const sourceValues = () => {
  const rawObjects: Record<string, unknown>[] = Array.from({ length: 140 }, (_, i) => ({
    id: -i - 1,
    type: "landmark",
  }));
  const objects: Record<string, unknown>[] = Array.from({ length: 140 }, (_, i) => ({
    id: `other-${i}`,
    type: "landmark",
    x: 0,
    y: 0,
  }));
  for (const [id, rawIndex, index, asset, x, y, px, py, scale, dx, dy] of placements) {
    const assetKey = `wreck.skyglass.${asset}`;
    const properties: { name: string; value: string | number }[] = [
      { name: "assetKey", value: assetKey },
      { name: "scale", value: scale },
    ];
    const object: Record<string, unknown> = {
      id,
      type: "decoration",
      assetKey,
      x,
      y,
      scale,
    };
    if (dx !== null) {
      properties.push({ name: "offsetX", value: dx });
      object.offsetX = dx;
    }
    if (dy !== null) {
      properties.push({ name: "offsetY", value: dy });
      object.offsetY = dy;
    }
    rawObjects[rawIndex] = {
      id: Number(id),
      type: "decoration",
      x: px,
      y: py,
      properties,
    };
    objects[index] = object;
  }
  const raw = {
    layers: [
      { name: "terrain", data: [1, 2, 3] },
      { name: "objects", objects: rawObjects },
    ],
    width: 26,
    height: 26,
  };
  const normalized = {
    objects,
    tiles: [{ x: 0, y: 0, terrain: "dessert" }],
    anchors: [{ key: "spawn.start", x: 0, y: 0 }],
    exits: [{ targetSector: 211 }],
    metadata: { sourceHash },
  };
  return [sourceId, sourceHash, JSON.stringify(raw), JSON.stringify(normalized)];
};

describeWithDatabase("immutable wreck map revision", () => {
  it("retires the source file without losing a saved map or its status", async () => {
    await withMigrationSandbox(
      { snapshot: "0219", baseline: ["SectorMap"] },
      async ({ query }) => {
        await query(insertSource, sourceValues());
        const [before] = await query<mysql.RowDataPacket[]>(readRows);
        for (const statement of migration.filter(
          (sql) =>
            sql.includes("JSON_REMOVE(normalizedJson") ||
            sql.includes("DROP COLUMN `rawTiledJson`"),
        ))
          await query(statement);
        const [after] = await query<mysql.RowDataPacket[]>("SELECT * FROM SectorMap");
        expect(after).toHaveLength(1);
        const { rawTiledJson, normalizedJson, ...revision } = before[0]!;
        expect(rawTiledJson).toBeDefined();
        delete normalizedJson.metadata;
        expect(after[0]).not.toHaveProperty("rawTiledJson");
        expect(after[0]).toMatchObject(revision);
        expect(after[0]!.normalizedJson).toEqual(normalizedJson);
      },
    );
  });
  it("publishes before archiving the source and can resume or repeat", async () => {
    await withMigrationSandbox(
      { snapshot: "0219", baseline: ["SectorMap"] },
      async ({ query }) => {
        await query(insertSource, sourceValues());
        const [before] = await query<mysql.RowDataPacket[]>(readRows);
        await query(insert);
        const [published] = await query<mysql.RowDataPacket[]>(readRows);
        expect(published).toHaveLength(2);
        const original = published.find((row) => row.id === sourceId)!;
        const fitted = published.find((row) => row.id === fittedId)!;
        expect(original).toEqual(before[0]!);
        expect(original.status).toBe("PUBLISHED");
        expect(fitted.status).toBe("PUBLISHED");
        expect(fitted.version).toBe(9);
        expect(fitted.sourceHash).not.toBe(sourceHash);
        expect(fitted.normalizedJson.metadata.sourceHash).toBe(fitted.sourceHash);
        expect(fitted.normalizedJson.objects).toHaveLength(140);
        expect(fitted.normalizedJson.objects[130]).toEqual(
          expect.objectContaining({
            id: "225",
            x: 21,
            y: 7,
            offsetX: 0.2,
            offsetY: -0.231325,
          }),
        );
        expect(fitted.rawTiledJson.layers[1].objects[130]).toEqual(
          expect.objectContaining({ id: 225, x: 1040, y: 448 }),
        );
        expect(fitted.normalizedJson.tiles).toEqual(original.normalizedJson.tiles);
        expect(fitted.normalizedJson.anchors).toEqual(original.normalizedJson.anchors);
        expect(fitted.normalizedJson.exits).toEqual(original.normalizedJson.exits);
        expect(fitted.normalizedJson.objects[0]).toEqual(
          original.normalizedJson.objects[0],
        );
        expect(fitted.rawTiledJson.layers[0]).toEqual(original.rawTiledJson.layers[0]);
        await query(archive);
        const [after] = await query<mysql.RowDataPacket[]>(readRows);
        expect(after.find((row) => row.id === sourceId)?.status).toBe("ARCHIVED");
        expect(after.find((row) => row.id === fittedId)).toEqual(fitted);
        await query(insert);
        await query(archive);
        const [repeated] = await query<mysql.RowDataPacket[]>(readRows);
        expect(repeated).toEqual(after);
      },
    );
  });

  it.each([
    "source hash",
    "editable placement",
    "normalized placement",
    "newer draft",
    "newer publication",
  ])("preserves a %s", async (change) => {
    await withMigrationSandbox(
      { snapshot: "0219", baseline: ["SectorMap"] },
      async ({ query }) => {
        await query(insertSource, sourceValues());
        if (change === "source hash")
          await query("UPDATE SectorMap SET sourceHash = 'staff-edit'");
        if (change === "editable placement")
          await query(
            "UPDATE SectorMap SET rawTiledJson = JSON_SET(rawTiledJson, '$.layers[1].objects[130].x', 1)",
          );
        if (change === "normalized placement")
          await query(
            "UPDATE SectorMap SET normalizedJson = JSON_SET(normalizedJson, '$.objects[130].scale', 2)",
          );
        if (change.startsWith("newer"))
          await query(
            `INSERT INTO SectorMap (id,sector,name,width,height,status,version,sourceHash,rawTiledJson,normalizedJson)
        SELECT 'staff-map',sector,name,width,height,?,9,'staff-edit',rawTiledJson,normalizedJson FROM SectorMap`,
            [change === "newer draft" ? "DRAFT" : "PUBLISHED"],
          );
        const [before] = await query<mysql.RowDataPacket[]>(readRows);
        await query(insert);
        await query(archive);
        const [after] = await query<mysql.RowDataPacket[]>(readRows);
        expect(after).toEqual(before);
        expect(after.some((row) => row.id === fittedId)).toBe(false);
      },
    );
  });
});
