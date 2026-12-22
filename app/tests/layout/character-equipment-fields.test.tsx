import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, renderHook } from "@testing-library/react";
import { useForm } from "react-hook-form";
import * as characterHooks from "@/hooks/characterModels";
import { CharacterEquipmentFields } from "@/layout/CharacterEquipmentFields";
import * as characterPreview from "@/layout/CharacterPreview";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import {
  buildCharacterCatalog,
  spriteLayerSheets,
} from "@/libs/characterSprites/catalog";
import type {
  CharacterColor,
  CharacterMaterialColors,
  SpriteAppearance,
} from "@/validators/characterSprites";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";
import { characterAssets } from "../setup/characterSprites";
import { customCharacterConfig } from "../setup/customCharacters";
import { nativeCharacterDesign } from "../setup/nativeCharacterDesign";

type Fields = {
  characterProfile: string | null;
  characterColor: CharacterColor | null;
  characterMaterialColors?: CharacterMaterialColors | null;
};
const item = {
  id: "staff-preview",
  name: "Blue armour",
  slot: "CHEST",
  itemType: "ARMOR",
  characterProfile: "plate",
  characterColor: "blue" as const,
};

beforeEach(() => {
  installBrowserGlobals({ scrollIntoView: true });
  vi.spyOn(characterHooks, "useCharacterDesigns").mockReturnValue({
    data: characterAssets,
    error: null,
  } as unknown as ReturnType<typeof characterHooks.useCharacterDesigns>);
  vi.spyOn(characterPreview, "CharacterPreview").mockImplementation(
    ({ user, label, animation }) => (
      <output data-testid="appearance" aria-label={label} data-animation={animation}>
        {JSON.stringify(resolveSpriteAppearance(user))}
      </output>
    ),
  );
});
afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

describe("staff equipment preview", () => {
  it.each([false, true])(
    "previews either physical hand without changing the item or variant draft (variant: %s)",
    (isVariant) => {
      const { result } = renderHook(() =>
        useForm<Fields>({
          defaultValues: {
            characterProfile: isVariant ? null : "katana",
            characterColor: null,
            characterMaterialColors: null,
          },
        }),
      );
      const weapon = {
        ...item,
        slot: "HAND",
        characterProfile: "katana",
        characterMaterialColors: { metal: "silver" as const },
      };
      const variant = isVariant ? { name: "Inherited blade" } : undefined;
      const view = render(
        <CharacterEquipmentFields
          control={result.current.control}
          item={weapon}
          variant={variant}
        />,
      );
      const appearance = () =>
        JSON.parse(view.getByTestId("appearance").textContent!) as SpriteAppearance;
      const layer = () =>
        appearance().layers.find((entry) => entry.profile === "katana")!;
      const draft = structuredClone(result.current.getValues());
      expect(layer()).toMatchObject({ slot: "HAND_1" });
      expect(layer().mirror).toBeUndefined();
      fireEvent.click(view.getByRole("button", { name: "Left hand" }));
      expect(layer()).toMatchObject({ slot: "HAND_2", mirror: true });
      expect(
        view.getByRole("button", { name: "Left hand" }).getAttribute("aria-pressed"),
      ).toBe("true");
      fireEvent.click(view.getByRole("button", { name: "Female" }));
      expect(appearance().body).toBe("female");
      expect(layer()).toMatchObject({ slot: "HAND_2", mirror: true });
      if (isVariant) expect(layer().materialColors).toEqual({ metal: "silver" });
      view.rerender(
        <CharacterEquipmentFields
          control={result.current.control}
          item={{ ...weapon, slot: "CHEST" }}
          variant={variant}
        />,
      );
      expect(view.queryByRole("group", { name: "Preview hand" })).toBeNull();
      expect(layer().slot).toBe("CHEST");
      expect(layer().mirror).toBeUndefined();
      expect(result.current.getValues()).toEqual(draft);
    },
  );

  it("describes automatic base colour while retaining gray before a custom design default", async () => {
    const source = structuredClone(
      characterAssets.find((asset) => asset.id === "shirt")!,
    );
    source.characterConfig.defaultColor = "blue";
    vi.spyOn(characterHooks, "useCharacterDesigns").mockReturnValue({
      data: [source],
      error: null,
    } as unknown as ReturnType<typeof characterHooks.useCharacterDesigns>);
    const { result } = renderHook(() =>
      useForm<Fields>({
        defaultValues: { characterProfile: "shirt", characterColor: null },
      }),
    );
    const view = render(
      <CharacterEquipmentFields control={result.current.control} item={item} />,
    );
    const help = "Uses gray when available, otherwise the design default.";
    expect(
      view
        .getByRole("button", { name: "Equipment colour: Automatic colour" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(view.getByText(help)).toBeTruthy();
    const appearance = JSON.parse(
      view.getByTestId("appearance").textContent!,
    ) as SpriteAppearance;
    const layer = appearance.layers.find((entry) => entry.slot === "CHEST")!;
    expect(
      spriteLayerSheets(buildCharacterCatalog([source]), appearance, layer)[0]!.image,
    ).toBe(source.characterConfig.variants["male/gray/blue"]![0]!.image);
    await act(async () => result.current.setValue("characterColor", "blue"));
    expect(view.queryByText(help)).toBeNull();
    await act(async () => result.current.setValue("characterColor", null));
    view.rerender(
      <CharacterEquipmentFields
        control={result.current.control}
        item={item}
        variant={{ name: "Inherited" }}
      />,
    );
    expect(
      view
        .getByRole("button", { name: "Equipment colour: Inherit item colour" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(view.queryByText(help)).toBeNull();
  });

  it("updates coverage with inherited and unsaved material palettes on either body", async () => {
    const source = structuredClone(
      characterAssets.find((asset) => asset.id === "shirt")!,
    );
    source.characterConfig = customCharacterConfig("shirt");
    for (const [key, sheets] of Object.entries(source.characterConfig.variants))
      for (const sheet of sheets) {
        sheet.part = "fabric";
        sheet.component = "fabric";
        sheet.material = "cloth";
        if (key.split("/")[1] === "blue") delete sheet.layout.clips.idle;
      }
    vi.spyOn(characterHooks, "useCharacterDesigns").mockReturnValue({
      data: [source],
      error: null,
    } as unknown as ReturnType<typeof characterHooks.useCharacterDesigns>);
    const { result } = renderHook(() =>
      useForm<Fields>({
        defaultValues: {
          characterProfile: null,
          characterColor: null,
          characterMaterialColors: null,
        },
      }),
    );
    const view = render(
      <CharacterEquipmentFields
        control={result.current.control}
        item={{
          ...item,
          characterProfile: "shirt",
          characterColor: "gray",
          characterMaterialColors: { cloth: "blue" },
        }}
        variant={{ name: "Inherited" }}
      />,
    );
    expect(view.getByText(/Held-pose fallback: idle(?:,|\.)/)).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Female" }));
    expect(view.getByText(/Held-pose fallback: idle(?:,|\.)/)).toBeTruthy();
    await act(async () =>
      result.current.setValue("characterMaterialColors", { cloth: "gray" }),
    );
    expect(view.queryByText(/Held-pose fallback: idle(?:,|\.)/)).toBeNull();
    expect(view.getByText(/^Authored:/).textContent).toContain("idle");
  });

  it("searches the visual library and applies a design without changing saved item data", async () => {
    const { result } = renderHook(() =>
      useForm<Fields>({
        defaultValues: { characterProfile: null, characterColor: "blue" },
      }),
    );
    const view = render(
      <CharacterEquipmentFields control={result.current.control} item={item} />,
    );
    fireEvent.click(view.getByRole("button", { name: "Choose design" }));
    expect(view.queryByRole("combobox", { name: "Equipment appearance" })).toBeNull();
    fireEvent.change(view.getByRole("textbox", { name: "Search equipment designs" }), {
      target: { value: "Character leather" },
    });
    expect(await view.findByText("1 design · Select to preview")).toBeTruthy();
    expect(
      view.getByRole("img", {
        name: `${characterAssets.find((asset) => asset.id === "leather")!.name}, male`,
      }),
    ).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: /Choose leather/i }));
    expect(result.current.getValues()).toMatchObject({
      characterProfile: "leather",
      characterColor: "blue",
    });
    expect(view.queryByRole("dialog")).toBeNull();
    expect(item.characterProfile).toBe("plate");
  });

  it("previews material inheritance with independent palettes on both bodies", async () => {
    const source = structuredClone(
      characterAssets.find((asset) => asset.id === "plate")!,
    );
    delete source.characterConfig.variants["female/red/blue"];
    vi.spyOn(characterHooks, "useCharacterDesigns").mockReturnValue({
      data: [source],
      error: null,
    } as unknown as ReturnType<typeof characterHooks.useCharacterDesigns>);
    const { result } = renderHook(() =>
      useForm<Fields>({
        defaultValues: {
          characterProfile: null,
          characterColor: null,
          characterMaterialColors: null,
        },
      }),
    );
    const view = render(
      <CharacterEquipmentFields
        control={result.current.control}
        item={{ ...item, characterMaterialColors: { metal: "gold" } }}
        variant={{ name: "Inherited" }}
      />,
    );
    const appearance = () =>
      JSON.parse(view.getByTestId("appearance").textContent!) as SpriteAppearance;
    expect(
      appearance().layers.find((layer) => layer.profile === "plate")?.materialColors,
    ).toEqual({ metal: "gold" });
    fireEvent.click(view.getByText("Individual colours"));
    expect(view.getByRole("button", { name: "Plate colour: Red" })).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Plate colour: Silver" }));
    expect(result.current.getValues("characterMaterialColors")).toEqual({
      metal: "silver",
    });
    expect(
      appearance().layers.find((layer) => layer.profile === "plate")?.materialColors,
    ).toEqual({ metal: "silver" });
    fireEvent.click(
      view.getByRole("button", { name: "Plate colour: Inherit item material" }),
    );
    expect(
      appearance().layers.find((layer) => layer.profile === "plate")?.materialColors,
    ).toEqual({ metal: "gold" });
  });

  it("updates unsaved equipment fields and hides unconfigured base equipment", async () => {
    const { result } = renderHook(() =>
      useForm<Fields>({
        defaultValues: { characterProfile: "leather", characterColor: "gold" },
      }),
    );
    const view = render(
      <CharacterEquipmentFields control={result.current.control} item={item} />,
    );
    const appearance = () =>
      JSON.parse(view.getByTestId("appearance").textContent!) as SpriteAppearance;
    expect(
      appearance().layers.find((layer) => layer.profile === "leather"),
    ).toMatchObject({ profile: "leather", color: "gold" });

    await act(async () => {
      result.current.setValue("characterProfile", null);
      result.current.setValue("characterColor", null);
    });
    expect(appearance().layers.find((layer) => layer.slot === "shirt")).toMatchObject({
      profile: "shirt",
      color: "black",
    });

    await act(async () => {
      result.current.setValue("characterProfile", "NONE");
    });
    expect(view.getByLabelText("Hidden on character")).toBeTruthy();
    expect(appearance().layers.find((layer) => layer.slot === "shirt")?.profile).toBe(
      "shirt",
    );
  });

  it("inherits saved item fields independently of variant names and previews either body", async () => {
    const { result } = renderHook(() =>
      useForm<Fields>({
        defaultValues: { characterProfile: null, characterColor: null },
      }),
    );
    const view = render(
      <CharacterEquipmentFields
        control={result.current.control}
        item={item}
        variant={{ name: "Crimson edition" }}
      />,
    );
    const appearance = () =>
      JSON.parse(view.getByTestId("appearance").textContent!) as SpriteAppearance;
    expect(
      appearance().layers.find((layer) => layer.profile === "plate"),
    ).toMatchObject({ profile: "plate", color: "blue" });

    await act(async () => {
      result.current.setValue("characterProfile", "robe");
      result.current.setValue("characterColor", "green");
    });
    expect(appearance().layers.find((layer) => layer.profile === "robe")).toMatchObject(
      { profile: "robe", color: "green" },
    );
    fireEvent.click(view.getByRole("button", { name: "Female" }));
    expect(appearance().body).toBe("female");
    expect(
      view.getByRole("button", { name: "Female" }).getAttribute("aria-pressed"),
    ).toBe("true");

    await act(async () => {
      result.current.setValue("characterProfile", null);
      result.current.setValue("characterColor", null);
    });
    view.rerender(
      <CharacterEquipmentFields
        control={result.current.control}
        item={item}
        variant={{ name: "Standard edition" }}
      />,
    );
    expect(
      appearance().layers.find((layer) => layer.profile === "plate"),
    ).toMatchObject({ profile: "plate", color: "blue" });
    expect(item.characterProfile).toBe("plate");
    expect(item.characterColor).toBe("blue");
  });
});

it("keeps hiding, inheritance and preview animation independent from palette overrides", async () => {
  const { result } = renderHook(() =>
    useForm<Fields>({
      defaultValues: {
        characterProfile: "robe",
        characterColor: "red",
        characterMaterialColors: { cloth: "blue" },
      },
    }),
  );
  const view = render(
    <CharacterEquipmentFields
      control={result.current.control}
      item={item}
      variant={{ name: "Variant" }}
    />,
  );
  fireEvent.click(view.getByRole("button", { name: "Hide on character" }));
  expect(result.current.getValues()).toEqual({
    characterProfile: "NONE",
    characterColor: "red",
    characterMaterialColors: { cloth: "blue" },
  });
  fireEvent.click(view.getByRole("button", { name: "Inherit item design" }));
  expect(result.current.getValues("characterProfile")).toBeNull();
  expect(
    view.getByText(
      "Inherits the item's design. Colours can be overridden independently.",
    ),
  ).toBeTruthy();
  const look = JSON.parse(
    view.getByTestId("appearance").textContent!,
  ) as SpriteAppearance;
  expect(look.layers.find((layer) => layer.profile === "plate")).toMatchObject({
    color: "red",
    materialColors: { cloth: "blue" },
  });
  const before = result.current.getValues();
  fireEvent.click(view.getByRole("combobox", { name: "Preview animation" }));
  fireEvent.click(view.getByRole("option", { name: "Melee attack" }));
  expect(view.getByTestId("appearance").getAttribute("data-animation")).toBe("slash");
  expect(result.current.getValues()).toEqual(before);
});

it("only offers standalone hand fits when assigning a hand item", () => {
  const katana = characterAssets.find((asset) => asset.id === "katana");
  if (!katana) throw new Error("Missing katana fixture");
  vi.spyOn(characterHooks, "useCharacterDesigns").mockReturnValue({
    data: [katana, { ...katana, id: "great-katana", name: "Great katana" }],
    error: null,
  } as unknown as ReturnType<typeof characterHooks.useCharacterDesigns>);
  const { result } = renderHook(() =>
    useForm<Fields>({
      defaultValues: { characterProfile: null, characterColor: null },
    }),
  );
  const view = render(
    <CharacterEquipmentFields control={result.current.control} item={item} />,
  );
  fireEvent.click(view.getByRole("button", { name: "Choose design" }));
  fireEvent.click(view.getByRole("button", { name: "Headwear" }));
  fireEvent.change(view.getByRole("textbox", { name: "Search equipment designs" }), {
    target: { value: "helmet" },
  });
  view.rerender(
    <CharacterEquipmentFields
      control={result.current.control}
      item={{ ...item, slot: "HAND" }}
    />,
  );
  fireEvent.click(view.getByRole("button", { name: "Choose design" }));
  expect(view.queryByLabelText("Design category")).toBeNull();
  expect(view.getByPlaceholderText("Search hand designs…")).toBeTruthy();
  expect(view.queryByRole("button", { name: /Choose great katana/i })).toBeNull();
  fireEvent.click(view.getByRole("button", { name: /Choose katana/i }));
  expect(result.current.getValues("characterProfile")).toBe("katana");
});

it("opens body-specific visual categories and keeps natural features out of equipment choices", () => {
  const { result } = renderHook(() =>
    useForm<Fields>({
      defaultValues: { characterProfile: null, characterColor: null },
    }),
  );
  const view = render(
    <CharacterEquipmentFields control={result.current.control} item={item} />,
  );
  expect(characterHooks.useCharacterDesigns).toHaveBeenCalledWith({
    profiles: ["NONE"],
    enabled: false,
  });
  fireEvent.click(view.getByRole("button", { name: "Female" }));
  fireEvent.click(view.getByRole("button", { name: "Choose design" }));
  expect(characterHooks.useCharacterDesigns).toHaveBeenCalledWith({ enabled: true });
  fireEvent.click(view.getByRole("button", { name: "Weapons" }));
  expect(view.queryByRole("button", { name: /Choose plate/i })).toBeNull();
  expect(view.queryByRole("button", { name: /Choose Hair/i })).toBeNull();
  fireEvent.change(view.getByRole("textbox", { name: "Search equipment designs" }), {
    target: { value: "katana" },
  });
  expect(
    view.getByRole("img", {
      name: `${characterAssets.find((asset) => asset.id === "katana")!.name}, female`,
    }),
  ).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: /Choose katana/i }));
  expect(result.current.getValues("characterProfile")).toBe("katana");
  expect(view.queryByRole("dialog")).toBeNull();
});

it("browses clipped native cells and only offers dye channels present on both bodies", () => {
  vi.spyOn(characterHooks, "useCharacterDesigns").mockReturnValue({
    data: [
      {
        id: "plate",
        name: "Plate",
        hidden: false,
        characterConfig: nativeCharacterDesign(),
      },
    ],
    error: null,
  } as unknown as ReturnType<typeof characterHooks.useCharacterDesigns>);
  const { result } = renderHook(() =>
    useForm<Fields>({
      defaultValues: {
        characterProfile: "plate",
        characterColor: "red",
        characterMaterialColors: null,
      },
    }),
  );
  const view = render(
    <CharacterEquipmentFields control={result.current.control} item={item} />,
  );
  fireEvent.click(view.getByText("Individual colours"));
  expect(view.getByRole("button", { name: "Cloth colour: Red" })).toBeTruthy();
  expect(view.queryByRole("button", { name: "Trim colour: Red" })).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "Female" }));
  fireEvent.click(view.getByRole("button", { name: "Change design" }));
  const cell = view.getByRole("img", { name: "Plate, female" });
  expect(cell.getAttribute("viewBox")).toBe("256 0 128 128");
  expect(cell.querySelector("image")?.getAttribute("href")).toBe(
    "https://uploadthing.b-cdn.net/f/native-design-fixture",
  );
  expect(cell.querySelector("clipPath rect")?.getAttribute("x")).toBe("256");
  expect(cell.querySelector("canvas")).toBeNull();
});
