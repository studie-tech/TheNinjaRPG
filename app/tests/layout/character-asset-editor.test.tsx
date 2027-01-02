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
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import * as client from "@/app/_trpc/client";
import * as models from "@/hooks/characterModels";
import { CharacterAssetEditor } from "@/layout/CharacterAssetEditor";
import * as preview from "@/layout/CharacterPreview";
import type { ZodGameAssetInput, ZodGameAssetType } from "@/validators/asset";
import { gameAssetValidator } from "@/validators/asset";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";
import { nativeCharacterModel } from "../setup/nativeCharacterModel";

const source = nativeCharacterModel(),
  publish = vi.fn(async (input: { model: typeof source }) => ({
    success: true,
    message: "Prepared",
    model: input.model,
    manifest: {
      url: "https://uploadthing.b-cdn.net/f/native-prepared-fixture",
      sha256: "b".repeat(64),
      bytes: 200,
      category: "equipment" as const,
      format: "model" as const,
    },
  }));
beforeEach(() => {
  installBrowserGlobals();
  publish.mockClear();
  vi.spyOn(models, "useCharacterModelProfile").mockReturnValue({
    data: source,
    isPending: false,
    error: null,
    refetch: vi.fn(),
  } as unknown as ReturnType<typeof models.useCharacterModelProfile>);
  Object.assign(vi.spyOn(client, "api" as never), {
    gameAsset: {
      prepareCharacterModel: {
        useMutation: () => ({ mutateAsync: publish, isPending: false }),
      },
    },
  });
  vi.spyOn(preview, "CharacterPreview").mockImplementation(
    ({ modelDrafts, appearance, onAnimationDuration }) => {
      useEffect(() => onAnimationDuration?.(1.6), [modelDrafts, onAnimationDuration]);
      return (
        <output data-testid="native-model">
          {JSON.stringify({ model: modelDrafts?.get("shirt"), appearance })}
        </output>
      );
    },
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});
const setup = (characterManifest: ZodGameAssetInput["characterManifest"] = null) => {
  const asset: ZodGameAssetInput = {
    name: "Shirt",
    type: "CHARACTER",
    characterConfig: null,
    characterManifest,
    image: "https://uploadthing.b-cdn.net/f/native-poster",
    frames: 1,
    speed: 1,
    licenseDetails: "",
    onInitialBattleField: false,
  };
  const { result, rerender } = renderHook(
    (values: ZodGameAssetInput) =>
      useForm<ZodGameAssetInput, unknown, ZodGameAssetType>({
        defaultValues: asset,
        values,
        resolver: zodResolver(gameAssetValidator),
      }),
    { initialProps: asset },
  );
  const view = render(
    <CharacterAssetEditor
      id="shirt"
      name="Shirt"
      form={result.current}
      disabled={false}
      onBusyChange={() => {}}
    />,
  );
  return { view, form: result.current, refetch: rerender };
};
it("does not prompt to save a model that is already on the asset", () => {
  const { view } = setup({
    url: "https://uploadthing.b-cdn.net/f/native-saved-fixture",
    sha256: "a".repeat(64),
    bytes: 200,
    category: "equipment",
    format: "model",
  });
  expect(view.getByText("No unsaved model changes.")).toBeDefined();
});
it("previews native metadata on either body and publishes it before the asset can be saved", async () => {
  const { view, form } = setup();
  await waitFor(() =>
    expect(
      (view.getByRole("button", { name: "Prepare changes" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );
  expect(view.getByText("Prepare the model before saving the asset.")).toBeDefined();
  expect(models.useCharacterModelProfile).toHaveBeenLastCalledWith("shirt", null, true);
  expect(gameAssetValidator.safeParse(form.getValues()).success).toBe(false);
  fireEvent.click(view.getByRole("button", { name: "Female" }));
  expect(
    JSON.parse(view.getByTestId("native-model").textContent!).appearance.body,
  ).toBe("female");
  fireEvent.click(view.getByText("Dye names"));
  fireEvent.change(view.getByLabelText("Cloth"), { target: { value: "Main panel" } });
  expect(models.useCharacterModelProfile).toHaveBeenLastCalledWith(
    "shirt",
    null,
    false,
  );
  expect(
    JSON.parse(view.getByTestId("native-model").textContent!).model.metadata
      .materialLabels.cloth,
  ).toBe("Main panel");
  await act(async () =>
    fireEvent.click(view.getByRole("button", { name: "Prepare changes" })),
  );
  expect(publish.mock.lastCall?.[0].model.metadata.materialLabels?.cloth).toBe(
    "Main panel",
  );
  expect(form.getValues("characterManifest")).toMatchObject({
    format: "model",
    sha256: "b".repeat(64),
  });
  expect(models.useCharacterModelProfile).toHaveBeenLastCalledWith(
    "shirt",
    form.getValues("characterManifest"),
    false,
  );
  expect(gameAssetValidator.safeParse(form.getValues()).success).toBe(true);
  expect(source.metadata.materialLabels).toBeUndefined();
});
it("blocks saving a different manifest returned by a same-asset refetch", async () => {
  const { view, form, refetch } = setup();
  const prepare = view.getByRole("button", {
    name: "Prepare changes",
  }) as HTMLButtonElement;
  await act(async () => fireEvent.click(prepare));
  expect(view.getByText(/save the asset to apply it/i)).toBeDefined();
  const values = form.getValues();
  refetch(values);
  expect(view.getByText("No unsaved model changes.")).toBeDefined();
  expect(prepare.disabled).toBe(true);
  await act(async () =>
    refetch({
      ...values,
      characterManifest: { ...values.characterManifest!, sha256: "a".repeat(64) },
    }),
  );
  expect(prepare.disabled).toBe(false);
  const save = vi.fn();
  await act(async () => form.handleSubmit(save)());
  expect(save).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(prepare));
  await act(async () => form.handleSubmit(save)());
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({ characterManifest: values.characterManifest }),
    undefined,
  );
});
it("imports bounded native definitions and retains the draft when publication is rejected", async () => {
  const { view, form } = setup();
  fireEvent.click(view.getByText("Model definition"));
  const imported = {
    ...nativeCharacterModel("another-profile"),
    metadata: { ...source.metadata, defaultColor: "blue" },
  };
  fireEvent.change(view.getByRole("textbox", { name: "Native model definition" }), {
    target: { value: JSON.stringify(imported) },
  });
  fireEvent.click(view.getByRole("button", { name: "Load definition" }));
  const model = JSON.parse(view.getByTestId("native-model").textContent!).model;
  expect(model.profile).toBe("shirt");
  expect(model.metadata.defaultColor).toBe("blue");
  publish.mockResolvedValueOnce({
    success: false,
    message: "Could not verify the model",
    model: undefined,
    manifest: undefined,
  } as never);
  await act(async () =>
    fireEvent.click(view.getByRole("button", { name: "Prepare changes" })),
  );
  expect(view.getByRole("alert").textContent).toContain("Could not verify the model");
  expect(form.getValues("characterManifest")).toBeNull();
  expect(
    JSON.parse(view.getByTestId("native-model").textContent!).model.metadata
      .defaultColor,
  ).toBe("blue");
});
