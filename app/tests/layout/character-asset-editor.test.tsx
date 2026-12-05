import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  waitFor,
} from "@testing-library/react";
import { useForm } from "react-hook-form";
import * as client from "@/app/_trpc/client";
import * as characterHooks from "@/hooks/characterSprites";
import { CharacterAssetEditor } from "@/layout/CharacterAssetEditor";
import * as preview from "@/layout/CharacterPreview";
import * as uploads from "@/utils/uploadthing";
import type { ZodGameAssetInput, ZodGameAssetType } from "@/validators/asset";
import { gameAssetValidator } from "@/validators/asset";
import { characterAssets } from "../setup/characterSprites";
import { customCharacterConfig } from "../setup/customCharacters";

beforeEach(() => {
  vi.spyOn(characterHooks, "useCharacterSheetDesigns").mockReturnValue({
    data: characterAssets,
    isPending: false,
    error: undefined,
    refetch: async () => {},
  });
  Object.assign(vi.spyOn(client, "api" as never), {
    gameAsset: {
      getCharacterCatalog: {
        useQuery: () => ({
          data: characterAssets,
          error: null,
          refetch: async () => undefined,
        }),
      },
      prepareCharacterSheet: { useMutation: () => ({ mutateAsync: vi.fn() }) },
    },
  });
  vi.spyOn(preview, "CharacterPreview").mockImplementation(() => <div>Preview</div>);
  vi.spyOn(uploads, "UploadButton").mockImplementation(() => (
    <button type="button">Upload</button>
  ));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("imports validated design settings as an editable draft without changing the source asset", async () => {
  const asset = characterAssets.find((entry) => entry.id === "shirt")!;
  const { result } = renderHook(() =>
    useForm<ZodGameAssetInput, unknown, ZodGameAssetType>({ defaultValues: asset }),
  );
  const view = render(
    <CharacterAssetEditor
      id={asset.id}
      name={asset.name}
      form={result.current}
      disabled={false}
      onBusyChange={() => {}}
    />,
  );
  const config = customCharacterConfig("shirt");
  config.defaultColor = "blue";
  config.replacementSlots = ["shirt", "legs", "hair"];
  const text = JSON.stringify(config);
  await act(async () => {
    fireEvent.change(view.getByLabelText("Import design settings"), {
      target: { files: [{ size: text.length, text: async () => text }] },
    });
  });
  await waitFor(() =>
    expect(result.current.getValues("characterConfig")).toEqual(config),
  );
  expect(result.current.getFieldState("characterConfig").isDirty).toBe(true);
  expect(asset.characterConfig.replacementSlots).toEqual(["shirt"]);
  expect(view.queryByRole("textbox", { name: "Generator recipe" })).toBeNull();
});

it("discards an unapplied layout draft when selecting a variant with an identical saved layout", async () => {
  const asset = {
    ...characterAssets.find((entry) => entry.id === "shirt")!,
    characterConfig: customCharacterConfig("shirt"),
  };
  const { result } = renderHook(() =>
    useForm<ZodGameAssetInput, unknown, ZodGameAssetType>({ defaultValues: asset }),
  );
  const view = render(
    <CharacterAssetEditor
      id={asset.id}
      name={asset.name}
      form={result.current}
      disabled={false}
      onBusyChange={() => {}}
    />,
  );
  const layout = view.getByRole("textbox", {
    name: /Frame layout/,
  }) as HTMLTextAreaElement;
  const original = layout.value;
  await act(async () => {
    fireEvent.change(layout, { target: { value: '{"columns":0}' } });
  });
  expect(layout.value).toBe('{"columns":0}');
  await act(async () => {
    fireEvent.change(view.getByLabelText("Gender"), {
      target: { value: "female" },
    });
  });
  expect(layout.value).toBe(original);
});

it("saves a character design without artist, licence or source-credit fields", async () => {
  const source = characterAssets.find((entry) => entry.id === "shirt")!;
  const asset = {
    ...source,
    frames: 1,
    speed: 50,
    onInitialBattleField: false,
    licenseDetails: "",
    url: "",
  };
  const { result } = renderHook(() =>
    useForm<ZodGameAssetInput, unknown, ZodGameAssetType>({
      defaultValues: asset,
      resolver: zodResolver(gameAssetValidator),
    }),
  );
  const view = render(
    <CharacterAssetEditor
      id={asset.id}
      name={asset.name}
      form={result.current}
      disabled={false}
      onBusyChange={() => {}}
    />,
  );
  expect(view.queryByText("Attribution and source details")).toBeNull();
  expect(view.queryByRole("button", { name: "Add credit" })).toBeNull();
  const save = vi.fn();
  await act(async () => {
    await result.current.handleSubmit(save)();
  });
  expect(save).toHaveBeenCalledTimes(1);
  expect(result.current.getValues("characterConfig.variants")).toEqual(
    asset.characterConfig.variants,
  );
});
