import { beforeEach, expect, it } from "bun:test";
import { DMG_SETTING_DEFAULTS } from "@/drizzle/constants";
import { gameSetting } from "@/drizzle/schema";
import { dmgConfig } from "@/libs/combat/constants";
import {
  dmgConfigFromSettings,
  fetchDmgConfig,
  updateDmgConfig,
} from "@/libs/gamesettings";
import { fetchGameSettings } from "@/server/utils/caches/gameSettings";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../setup/testDatabase";

describeWithDatabase("fetchDmgConfig", () => {
  beforeEach(() => resetTables(gameSetting));

  it("creates missing settings with their defaults", async () => {
    const database = await getTestDatabase();

    expect(await fetchDmgConfig(database)).toEqual(dmgConfig);

    const rows = await database.select().from(gameSetting);
    expect(rows.map((row) => row.name).sort()).toEqual(
      Object.keys(DMG_SETTING_DEFAULTS).sort(),
    );
  });

  it("keeps stored values and fills only the gaps", async () => {
    const database = await getTestDatabase();
    await database
      .insert(gameSetting)
      .values({ id: "curve", name: "DMG_CURVE", value: 7, time: new Date() });

    expect(await fetchDmgConfig(database)).toEqual({ ...dmgConfig, curve: 7 });
    expect(await database.select().from(gameSetting)).toHaveLength(
      Object.keys(DMG_SETTING_DEFAULTS).length,
    );
  });

  it("saves concurrent config values and refreshes the shared settings catalogue", async () => {
    const database = await getTestDatabase();
    await fetchDmgConfig(database);
    await fetchGameSettings(database);
    const config = { ...dmgConfig, curve: 7 };

    await updateDmgConfig(database, config);

    expect(await fetchDmgConfig(database)).toEqual(config);
    expect(
      (await fetchGameSettings(database)).find((row) => row.name === "DMG_CURVE")
        ?.value,
    ).toBe(config.curve);
    expect(dmgConfigFromSettings(await fetchGameSettings(database))).toEqual(config);
  });

  it("reads the config from a settings list only while every row exists", async () => {
    const database = await getTestDatabase();
    await database
      .insert(gameSetting)
      .values({ id: "curve", name: "DMG_CURVE", value: 7, time: new Date() });
    expect(dmgConfigFromSettings(await fetchGameSettings(database))).toBeUndefined();
    await fetchDmgConfig(database);
    expect(dmgConfigFromSettings(await database.select().from(gameSetting))).toEqual({
      ...dmgConfig,
      curve: 7,
    });
  });
});
