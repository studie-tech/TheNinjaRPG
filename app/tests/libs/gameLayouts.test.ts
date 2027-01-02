import { describe, expect, it } from "bun:test";
import { runInNewContext } from "node:vm";
import {
  GAME_LAYOUTS,
  type GameLayoutId,
  getFrameLayout,
  getGameLayoutScript,
  getWelcomeLayout,
  toGameLayoutId,
} from "@/libs/gameLayouts";
import { storedValueToLayout } from "@/libs/layoutPreference";

describe("unified game layout identity", () => {
  it("normalizes saved World Centric preferences to its canonical identity", () => {
    expect(toGameLayoutId("experimental")).toBe("sector");
    expect(storedValueToLayout("experimental")).toBe("sector");
    expect(storedValueToLayout('"experimental"')).toBe("sector");
    expect(GAME_LAYOUTS.find((layout) => layout.id === "sector")?.name).toBe(
      "World Centric",
    );
  });

  it.each([...GAME_LAYOUTS])(
    "restores $name from either preference representation",
    ({ id }) => {
      expect(toGameLayoutId(id)).toBe(id);
      expect(storedValueToLayout(JSON.stringify(id))).toBe(id);
      expect(getWelcomeLayout(id)).toBe(id);
    },
  );

  it.each([null, undefined, "themed", "unknown", '{"id":"pixel"}'])(
    "rejects invalid or incomplete choices %j",
    (value) => {
      expect(toGameLayoutId(value)).toBeUndefined();
      expect(getWelcomeLayout(value)).toBe("default");
    },
  );
});

describe("layout before first paint", () => {
  const run = (id: GameLayoutId, readStorage: () => string | null = () => null) => {
    const attributes: Record<string, string> = {};
    const classes = new Set<string>();
    runInNewContext(getGameLayoutScript(id), {
      localStorage: { getItem: readStorage },
      document: {
        documentElement: {
          setAttribute: (name: string, value: string) => {
            attributes[name] = value;
          },
          classList: {
            toggle: (name: string, enabled: boolean) => {
              if (enabled) classes.add(name);
              else classes.delete(name);
            },
          },
        },
      },
    });
    return {
      id: attributes["data-game-layout"],
      frame: attributes["data-game-frame"],
      dark: classes.has("dark"),
    };
  };

  it.each([...GAME_LAYOUTS])(
    "paints $name with its document's identity and color scheme",
    (layout) => {
      expect(run(layout.id)).toEqual({
        id: layout.id,
        frame: layout.frame,
        dark: layout.tone === "dark",
      });
    },
  );

  it.each(["default", "sector"] as const)(
    "honors %s saved color mode without changing layout identity",
    (id) => {
      expect(run(id, () => "light").dark).toBe(false);
      expect(run(id, () => "dark")).toEqual({
        id,
        frame: id === "default" ? "classic" : "sector",
        dark: true,
      });
    },
  );

  it.each([...GAME_LAYOUTS])("keeps $name usable when storage is blocked", (layout) => {
    expect(
      run(layout.id, () => {
        throw new Error("Storage blocked");
      }).id,
    ).toBe(layout.id);
  });
});

it.each([...GAME_LAYOUTS])(
  "preserves $name on signed-in refresh and keeps the world private",
  ({ id }) => {
    expect(getFrameLayout(id, true)).toBe(id);
    expect(getFrameLayout(id, false)).toBe(id === "sector" ? "default" : id);
  },
);
