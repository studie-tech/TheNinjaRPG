/**
 * Exercise the real AI route and form hook while isolating unrelated panels and transport.
 * The reset test also renders the shared dropdown controls to verify the submitted values.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import {
  QueryClient,
  QueryClientProvider,
  type UseMutationOptions,
  useMutation,
} from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  waitFor,
} from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import * as navigation from "next/navigation";
import { type ReactNode, Suspense } from "react";
import * as client from "@/app/_trpc/client";
import ManualAisEdit from "@/app/[shell]/manual/ai/edit/[aiid]/page";
import * as ais from "@/hooks/ai";
import * as AiProfileEdit from "@/layout/AiProfileEdit";
import * as AiSpriteAnimations from "@/layout/AiSpriteAnimations";
import * as AiTransformationEdit from "@/layout/AiTransformationEdit";
import * as ContentBox from "@/layout/ContentBox";
import * as ContentHelp from "@/layout/ContentHelp";
import * as EditContent from "@/layout/EditContent";
import * as NindoChange from "@/layout/NindoChange";
import * as StatusBar from "@/layout/StatusBar";
import * as SuggestChange from "@/layout/SuggestChange";
import type { AiWithRelations } from "@/routers/profile";
import { humanizeIdentifier } from "@/utils/string";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";
import { mockUserContextValue } from "../../setup/userContext";

type SaveInput = client.RouterInputs["ai"]["saveWardrobe"];
type SaveResult = client.RouterOutputs["ai"]["saveWardrobe"];
const saveWardrobe = vi.fn<(input: SaveInput) => Promise<SaveResult>>();
const save = vi.fn();
const getWardrobe = vi.fn(() => ({ data: null, isPending: false }));
const names = { useQuery: () => ({ data: [], isPending: false }) };
const useAiEditForm = ais.useAiEditForm;
const ActualEditContent = EditContent.EditContent;
let editor: ReturnType<typeof useAiEditForm>;
let ai: AiWithRelations;

beforeEach(() => {
  vi.clearAllMocks();
  installBrowserGlobals({ resizeObserver: true, scrollIntoView: true });
  // Only editor and validation inputs are needed; unrelated user columns stay absent.
  ai = {
    userId: "ai",
    username: "Test AI",
    npcTitle: "",
    gender: "Unknown",
    level: 100,
    regeneration: 60,
    offence: 10,
    defence: 10,
    ninjutsuMastery: 10,
    genjutsuMastery: 10,
    taijutsuMastery: 10,
    bukijutsuMastery: 10,
    bloodlineMastery: 10,
    sageMastery: 10,
    strength: 10,
    intelligence: 10,
    willpower: 10,
    speed: 10,
    statsMultiplier: 1,
    poolsMultiplier: 1,
    isSummon: false,
    activeTrainedElement: null,
    preferredGeneral1: null,
    preferredGeneral2: null,
    primaryElement: null,
    secondaryElement: null,
    effects: [],
    jutsus: [],
    items: [],
  } as unknown as AiWithRelations;
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({}),
    ai: {
      getWardrobe: {
        _def: () => ({ path: ["ai", "getWardrobe"] }),
        useQuery: getWardrobe,
      },
      saveWardrobe: {
        useMutation: (options: UseMutationOptions<SaveResult, Error, SaveInput>) =>
          useMutation({ ...options, mutationFn: saveWardrobe }),
      },
    },
    profile: {
      getAi: { useQuery: () => ({ data: ai, isPending: false }) },
      updateAi: { useMutation: () => ({ mutate: save, isPending: false }) },
      updateNindo: { useMutation: () => ({ isPending: false }) },
    },
    jutsu: {
      getAllNames: {
        useQuery: () => ({
          data: [
            { id: "strike", name: "Lightning Flash Strike" },
            { id: "other", name: "Other Jutsu" },
          ],
          isPending: false,
        }),
      },
    },
    item: { getAllNames: names },
    bloodline: { getAllNames: names },
    clan: { getAllNames: names },
    anbu: { getAllNames: names },
    gameAsset: {
      getAllFolders: { useQuery: () => ({ data: [], isPending: false }) },
      getNameTags: names,
      getSceneAssets: names,
      getAll: { useQuery: () => ({ data: { data: [] } }) },
    },
  });
  vi.spyOn(navigation, "useRouter").mockReturnValue({ push: vi.fn() } as never);
  mockUserContextValue({
    data: { role: "CONTENT-ADMIN" },
  } as never);
  vi.spyOn(ais, "useAiEditForm").mockImplementation((user) => {
    editor = useAiEditForm(user);
    return editor;
  });
  vi.spyOn(ContentBox, "default").mockImplementation(
    ({ children }: { children: ReactNode }) => <div>{children}</div>,
  );
  vi.spyOn(EditContent, "EditContent").mockImplementation(() => <></>);
  vi.spyOn(ContentHelp, "AiHelper").mockImplementation(() => null);
  vi.spyOn(AiProfileEdit, "default").mockImplementation(() => null);
  vi.spyOn(AiSpriteAnimations, "AiSpriteAnimations").mockImplementation(() => <></>);
  vi.spyOn(AiTransformationEdit, "AiTransformationEdit").mockImplementation(() => (
    <></>
  ));
  vi.spyOn(NindoChange, "default").mockImplementation(() => null);
  vi.spyOn(StatusBar, "default").mockImplementation(() => null);
  vi.spyOn(SuggestChange, "SuggestChange").mockImplementation(() => null);
});

afterEach(async () => {
  cleanup();
  await act(flushRadixFocus);
  restoreBrowserGlobals();
  vi.restoreAllMocks();
});

/** Resolve App Router params and wait for the route to initialize its real AI form. */
const mount = async () => {
  const params = Promise.resolve({ aiid: ai.userId });
  let view: ReturnType<typeof render>;
  await act(async () => {
    view = render(
      <QueryClientProvider client={new QueryClient()}>
        <Suspense fallback={null}>
          <ManualAisEdit params={params} />
        </Suspense>
      </QueryClientProvider>,
    );
  });
  await waitFor(() => expect(editor.processedUser.userId).toBe(ai.userId));
  return view!;
};

describe("manual AI editing", () => {
  it("requests only the selected AI outfit when the editor opens the wardrobe", async () => {
    const view = await mount();
    const input = { id: ai.userId };
    expect(getWardrobe).toHaveBeenLastCalledWith(input, {
      enabled: false,
      staleTime: 0,
    });
    fireEvent.click(view.getByRole("button", { name: "View outfit" }));
    expect(getWardrobe).toHaveBeenLastCalledWith(input, {
      enabled: true,
      staleTime: 0,
    });
    expect(view.getByText(/This portrait has no editable outfit/)).toBeDefined();
    expect(save).not.toHaveBeenCalled();
  });

  it("keeps the catalog on a confirmed save and refreshes the edited AI on rejection", async () => {
    const queryClient = new QueryClient();
    const id = ai.userId;
    const slot = "LEGS";
    const layer = { slot: "legs", profile: "pants", color: "black" };
    const key = getQueryKey(client.api.ai.getWardrobe, { id }, "query");
    const initial = {
      id,
      appearance: { version: 1, body: "male", layers: [layer] },
      slots: [{ slot, layer, saved: null }],
      choices: [],
    };
    queryClient.setQueryData(key, initial);
    const { result } = renderHook(() => ais.useAiWardrobe(id, true), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      ),
    });
    const choice = { itemId: "trousers", variantId: "red" };
    const confirmed = {
      ...layer,
      profile: "trousers",
      color: "red",
      baseGarment: layer,
    };
    saveWardrobe.mockResolvedValueOnce({
      success: true,
      message: "Outfit saved",
      wardrobeUpdate: { slot, layer: confirmed, saved: choice },
    });
    await act(async () => {
      await result.current.save.mutateAsync({ id, slot, expected: null, choice });
    });
    expect(queryClient.getQueryState(key)?.isInvalidated).toBe(false);
    expect(queryClient.getQueryData(key)).toEqual({
      ...initial,
      appearance: { ...initial.appearance, layers: [confirmed] },
      slots: [{ slot, layer, saved: choice }],
    });
    saveWardrobe.mockResolvedValueOnce({ success: false, message: "Outfit changed" });
    await act(async () => {
      await result.current.save.mutateAsync({
        id,
        slot,
        expected: choice,
        choice: null,
      });
    });
    expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
  });

  it.each([null, "Fire"] as const)(
    "saves with activeTrainedElement=%s without mutating the fetched record",
    async (element) => {
      ai.activeTrainedElement = element;
      const original = structuredClone(ai);
      await mount();
      await act(async () => {
        editor.form.setValue("npcTitle", "Updated title");
        await editor.handleUserSubmit();
      });
      expect(save).toHaveBeenCalledTimes(1);
      expect(save.mock.calls[0]?.[0]).toMatchObject({
        id: ai.userId,
        data: {
          npcTitle: "Updated title",
          activeTrainedElement: element,
          preferredGeneral1: null,
          preferredGeneral2: null,
          primaryElement: null,
          secondaryElement: null,
        },
      });
      expect(ai).toEqual(original);
    },
  );

  it("requires the replacement to stay equipped and allows clearing it", async () => {
    ai.jutsus = [{ jutsuId: "strike" }] as AiWithRelations["jutsus"];
    ai.basicAttackJutsuId = "strike";
    vi.spyOn(EditContent, "EditContent").mockImplementation((props) => (
      <ActualEditContent
        {...props}
        formData={props.formData.filter(({ id }) =>
          ["jutsus", "basicAttackJutsuId"].includes(id),
        )}
      />
    ));
    const view = await mount();
    const replacement = () =>
      view.getByRole("combobox", { name: "Basic Attack Replacement" });
    expect(replacement().textContent).toBe("Lightning Flash Strike");
    fireEvent.click(
      view.getByRole("button", { name: "Remove Lightning Flash Strike" }),
    );
    expect(replacement().textContent).toBe("Lightning Flash Strike (not equipped)");
    expect(editor.form.getValues("basicAttackJutsuId")).toBe("strike");
    const field = editor.formData.find(({ id }) => id === "basicAttackJutsuId");
    expect(field).toMatchObject({
      values: [
        { id: "", name: "None" },
        { id: "strike", name: "Lightning Flash Strike (not equipped)" },
      ],
    });
    fireEvent.click(view.getByRole("button", { name: "Save to Database" }));
    await waitFor(() =>
      expect(document.body.textContent).toContain("Please check these fields:"),
    );
    expect(save).not.toHaveBeenCalled();
    expect(editor.form.getFieldState("basicAttackJutsuId").error?.message).toContain(
      "clear Basic Attack Replacement",
    );
    await act(async () => {
      editor.form.setValue("jutsus", ["strike"]);
    });
    expect(replacement().textContent).toBe("Lightning Flash Strike");
    fireEvent.click(view.getByRole("button", { name: "Save to Database" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.lastCall?.[0].data.basicAttackJutsuId).toBe("strike");
    save.mockClear();
    fireEvent.click(
      view.getByRole("button", { name: "Remove Lightning Flash Strike" }),
    );
    fireEvent.click(replacement());
    fireEvent.click(view.getByRole("option", { name: "None" }));
    fireEvent.click(view.getByRole("button", { name: "Save to Database" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.lastCall?.[0].data).toMatchObject({
      basicAttackJutsuId: null,
      jutsus: [],
    });
    expect(replacement().textContent).toBe("None");
    expect(editor.formData.find(({ id }) => id === "basicAttackJutsuId")).toMatchObject(
      {
        nullable: true,
        values: [{ id: "", name: "None" }],
      },
    );
  });

  it("retains validation and allows correcting invalid edits", async () => {
    await mount();
    await act(async () => {
      editor.form.setValue("level", 0);
      await editor.handleUserSubmit();
    });
    expect(save).not.toHaveBeenCalled();
    expect(editor.form.getFieldState("level").error?.message).toBeTruthy();
    await act(async () => {
      editor.form.setValue("level", 101);
      editor.form.setValue("primaryElement", "");
      await editor.handleUserSubmit();
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0]).toMatchObject({
      data: { level: 101, primaryElement: "", activeTrainedElement: null },
    });
  });

  it("clears nullable dropdowns and saves their unset values", async () => {
    ai.preferredGeneral1 = "Highest";
    ai.preferredGeneral2 = "Strength";
    ai.primaryElement = "Fire";
    vi.spyOn(EditContent, "EditContent").mockImplementation((props) => (
      <ActualEditContent
        {...props}
        formData={props.formData.filter(({ id }) =>
          ["preferredGeneral1", "preferredGeneral2", "primaryElement"].includes(id),
        )}
      />
    ));
    const view = await mount();
    for (const field of ["preferredGeneral1", "preferredGeneral2", "primaryElement"]) {
      fireEvent.click(
        view.getByRole("button", { name: `Clear ${humanizeIdentifier(field)}` }),
      );
      expect(
        view.getByRole("combobox", { name: humanizeIdentifier(field) }).textContent,
      ).toContain("Select option");
    }
    fireEvent.click(view.getByRole("button", { name: "Save to Database" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]?.[0]).toMatchObject({
      data: { preferredGeneral1: null, preferredGeneral2: null, primaryElement: null },
    });
  });
  it("saves large pool modifiers and permits correcting values above the pool cap", async () => {
    ai.level = 99;
    vi.spyOn(EditContent, "EditContent").mockImplementation((props) => (
      <ActualEditContent
        {...props}
        formData={props.formData.filter(({ id }) => id === "poolsMultiplier")}
      />
    ));
    const view = await mount();
    const input = view.getByRole("spinbutton", { name: /Pool Modifier/ });
    fireEvent.input(input, { target: { value: "1001" } });
    fireEvent.click(view.getByRole("button", { name: "Save to Database" }));
    await waitFor(() =>
      expect(document.body.textContent).toContain("Please check these fields:"),
    );
    expect(save).not.toHaveBeenCalled();
    fireEvent.input(input, { target: { value: "1000" } });
    fireEvent.click(view.getByRole("button", { name: "Save to Database" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.lastCall?.[0].data.poolsMultiplier).toBe(1000);
  });
});
