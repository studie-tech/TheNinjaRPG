import { afterEach, beforeEach, expect, it, setDefaultTimeout, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import * as navigation from "next/navigation";
import { Suspense } from "react";
import type { RouterInputs, RouterOutputs } from "@/app/_trpc/client";
import * as client from "@/app/_trpc/client";
import PetSpeciesEdit from "@/app/[shell]/manual/companions/edit/[speciesid]/page";
import ManualCompanions from "@/app/[shell]/manual/companions/page";
import type { UserRole } from "@/drizzle/constants";
import * as petSpecies from "@/hooks/petSpecies";
import * as AiProfileEdit from "@/layout/AiProfileEdit";
import * as ContentBox from "@/layout/ContentBox";
import * as EditContent from "@/layout/EditContent";
import * as Modal from "@/layout/Modal";
import { PET_RANK_APPEARANCES } from "@/libs/pets/catalogue";
import * as toast from "@/libs/toast";
import { SESSION_EXPIRED_MESSAGE } from "@/libs/trpcSession";
import { ActionEndTurn } from "@/validators/ai";
import { IncreaseStatTag } from "@/validators/combat";
import { PetSpeciesValidator } from "@/validators/petSpecies";
import { PET_AI_ACTION_TYPES, PET_AI_EFFECT_TYPES } from "@/validators/pets";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";
import { installLayoutObserver } from "../../setup/layoutObserver";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../../setup/trpc";
import { mockUserContextValue } from "../../setup/userContext";

// These workflows render multiple dialogs and large forms in one interaction.
setDefaultTimeout(20_000);

const usePetSpeciesEditForm = petSpecies.usePetSpeciesEditForm;
const RuleEditor = AiProfileEdit.default;
const defaults = {
  potentialMode: "FIXED" as const,
  potentialValue: 1,
  potentialMin: 1,
  potentialMax: 5,
  potentialWeights: [70, 50, 20, 10, 2],
  artDirection: null,
  rankConcepts: [],
  preferredDamageElement: null,
  role: "ASSAULT" as const,
  defaultJutsuIds: [],
  aiRules: [],
  includeDefaultRules: true,
  effects: [],
};
let layout: ReturnType<typeof installLayoutObserver>;
let queryClient: QueryClient;
let role: UserRole;
let species: RouterOutputs["petSpecies"]["getAll"];
let editor: ReturnType<typeof usePetSpeciesEditForm>;
let create: ReturnType<typeof vi.fn>;
let update: ReturnType<typeof vi.fn>;
let failQuery: boolean;
let requested: string[];
let push: ReturnType<typeof vi.fn>;

beforeEach(() => {
  layout = installLayoutObserver();
  installBrowserGlobals({ resizeObserver: true, scrollIntoView: true });
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  role = "CONTENT";
  failQuery = false;
  requested = [];
  push = vi.fn();
  species = [
    {
      ...defaults,
      id: "fox",
      name: "Fox",
      description: "A fox with a bushy tail.",
      rarity: "COMMON",
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    {
      ...defaults,
      id: "owl",
      name: "Owl",
      role: "HEALER",
      description: "A bird with a heart-shaped face.",
      rarity: "RARE",
      isActive: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ];
  create = vi.fn((_input: RouterInputs["petSpecies"]["create"]) => ({
    success: true,
    message: "new-species-id",
  }));
  update = vi.fn((input: RouterInputs["petSpecies"]["update"]) => {
    const updatedAt = new Date();
    species = species.map((entry) =>
      entry.id === input.id
        ? // Stored as JSON, like in the database.
          {
            ...entry,
            ...JSON.parse(JSON.stringify(PetSpeciesValidator.parse(input.data))),
            updatedAt,
          }
        : entry,
    );
    return { success: true, message: "Companion species updated.", updatedAt };
  });
  Object.assign(vi.spyOn(client, "api" as never), {
    ai: testApi.ai,
    petSpecies: testApi.petSpecies,
    gameAsset: testApi.gameAsset,
    jutsu: testApi.jutsu,
    useUtils: testApi.useUtils,
  });
  vi.spyOn(navigation, "useRouter").mockReturnValue({ push } as never);
  mockUserContextValue(() => ({ data: { role } }) as never);
  vi.spyOn(ContentBox, "default").mockImplementation(
    ({ title, children, topRightContent }) => (
      <section aria-label={title}>
        {topRightContent}
        {children}
      </section>
    ),
  );
  vi.spyOn(Modal, "default").mockImplementation(
    ({ title, children, setIsOpen, isLoading }) => (
      <div role="dialog" aria-label={title}>
        {children}
        <button type="button" disabled={isLoading} onClick={() => setIsOpen(false)}>
          Close
        </button>
      </div>
    ),
  );
  vi.spyOn(AiProfileEdit, "default").mockImplementation((props) => (
    <button
      type="button"
      data-action-types={props.availableActionTypes?.join(",")}
      data-action-effects={props.availableActionEffects?.join(",")}
      onClick={() =>
        props.configuration?.onSave({
          includeDefaultRules: false,
          rules: [{ conditions: [], action: ActionEndTurn.parse({}) }],
        })
      }
    >
      {props.configuration?.saveLabel ?? "Save rules"}
    </button>
  ));
  vi.spyOn(EditContent, "EffectFormWrapper").mockImplementation(({ availableTags }) => (
    <p>Available skill tags: {availableTags.join(", ")}</p>
  ));
  vi.spyOn(petSpecies, "usePetSpeciesEditForm").mockImplementation((...args) => {
    editor = usePetSpeciesEditForm(...args);
    return editor;
  });
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => undefined);
});

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  queryClient.clear();
  vi.restoreAllMocks();
  layout.restore();
  restoreBrowserGlobals();
});

/** Real client queries and forms exercise our screen behavior without unrelated game panels. */
const mount = async (edit = false) => {
  const trpcClient = fakeTrpcClient(async (path, input) => {
    requested.push(path);
    if (path === "petSpecies.getAll" || path === "petSpecies.get") {
      if (failQuery) throw new Error("Please try again.");
      return path.endsWith("getAll")
        ? species
        : species.find((entry) => entry.id === (input as { id: string }).id);
    }
    if (path === "petSpecies.create") return create(input);
    if (path === "petSpecies.update") return update(input);
    if (path === "jutsu.getAll") return { data: [], nextCursor: null };
    throw new Error(`Unexpected query ${path}`);
  });
  const params = Promise.resolve({ speciesid: "fox" });
  let view: ReturnType<typeof render>;
  await act(async () => {
    view = render(
      <TrpcTestProviders client={trpcClient} queryClient={queryClient}>
        <Suspense fallback={null}>
          {edit ? <PetSpeciesEdit params={params} /> : <ManualCompanions />}
        </Suspense>
      </TrpcTestProviders>,
    );
  });
  return view!;
};

it("keeps the catalogue public and searchable while restricting editing to Content", async () => {
  role = "USER";
  const view = await mount();
  await view.findByText("Fox");
  // Each status renders twice: under the name for narrow containers and in its column.
  expect(view.getAllByText("Retired")).toHaveLength(2);
  expect(view.getAllByText("Daily roll").length).toBeGreaterThan(0);
  expect(view.queryByText("Available")).toBeNull();
  expect(view.queryByRole("button", { name: "New species" })).toBeNull();
  expect(view.queryByRole("button", { name: "Edit Fox" })).toBeNull();
  fireEvent.change(view.getByRole("textbox", { name: "Search companion species" }), {
    target: { value: "heart-shaped" },
  });
  expect(view.getByText("Owl")).toBeTruthy();
  expect(view.queryByText("Fox")).toBeNull();
  fireEvent.change(view.getByRole("textbox", { name: "Search companion species" }), {
    target: { value: "missing" },
  });
  expect(view.getByText("No companion species match your filters.")).toBeTruthy();
});

it("shows Content edit controls and creates a complete validated species without a placeholder row", async () => {
  const view = await mount();
  fireEvent.click(await view.findByRole("button", { name: "Edit Fox" }));
  expect(push).toHaveBeenCalledWith("/manual/companions/edit/fox");
  fireEvent.click(view.getByRole("button", { name: "New species" }));
  fireEvent.click(view.getByRole("button", { name: "Create species" }));
  await waitFor(() =>
    expect(document.body.textContent).toContain("Please check these fields:"),
  );
  expect(create).not.toHaveBeenCalled();
  fireEvent.change(view.getByRole("textbox", { name: "Species name" }), {
    target: { value: "  Arctic fox  " },
  });
  fireEvent.change(view.getByRole("textbox", { name: "Visual description" }), {
    target: { value: " A fox with dense fur and rounded ears. " },
  });
  fireEvent.click(view.getByRole("switch", { name: "Available for daily offers" }));
  act(() => editor.form.setValue("rarity", "EPIC", { shouldDirty: true }));
  fireEvent.click(view.getByRole("button", { name: "Create species" }));
  await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
  expect(create.mock.calls[0]?.[0]).toEqual({
    ...defaults,
    name: "Arctic fox",
    description: "A fox with dense fur and rounded ears.",
    rarity: "EPIC",
    isActive: true,
  });
  await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
  expect(toast.showMutationToast).toHaveBeenLastCalledWith(
    {
      success: true,
      message: "Companion species created.",
    },
    { hideSuccess: true },
  );
});

it("preserves a rejected create draft and allows correcting and retrying it", async () => {
  create.mockImplementationOnce(() => ({
    success: false,
    message: "Companion species name already exists",
  }));
  const view = await mount();
  fireEvent.click(view.getByRole("button", { name: "New species" }));
  fireEvent.change(view.getByRole("textbox", { name: "Species name" }), {
    target: { value: "Fox" },
  });
  fireEvent.change(view.getByRole("textbox", { name: "Visual description" }), {
    target: { value: "A distinctive fox." },
  });
  fireEvent.click(view.getByRole("button", { name: "Create species" }));
  expect((await view.findByRole("alert")).textContent).toBe(
    "Companion species name already exists",
  );
  expect(
    (view.getByRole("textbox", { name: "Visual description" }) as HTMLTextAreaElement)
      .value,
  ).toBe("A distinctive fox.");
  expect(
    (view.getByRole("button", { name: "Create species" }) as HTMLButtonElement)
      .disabled,
  ).toBe(false);
  fireEvent.change(view.getByRole("textbox", { name: "Species name" }), {
    target: { value: "Fennec fox" },
  });
  fireEvent.click(view.getByRole("button", { name: "Create species" }));
  await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
  expect(create).toHaveBeenCalledTimes(2);
});

it.each([
  [
    "Connection lost. Please retry.",
    "Could not confirm the save. Check your connection and try again.",
  ],
  [SESSION_EXPIRED_MESSAGE, SESSION_EXPIRED_MESSAGE],
  [client.SIGN_IN_REQUIRED_MUTATION_MESSAGE, client.SIGN_IN_REQUIRED_MUTATION_MESSAGE],
])("keeps a pending creation open and its draft after %s", async (cause, message) => {
  let rejectSave!: (error: Error) => void;
  create.mockImplementationOnce(
    () =>
      new Promise((_resolve, reject) => {
        rejectSave = reject;
      }),
  );
  const view = await mount();
  fireEvent.click(view.getByRole("button", { name: "New species" }));
  fireEvent.change(view.getByRole("textbox", { name: "Species name" }), {
    target: { value: "Fennec fox" },
  });
  fireEvent.change(view.getByRole("textbox", { name: "Visual description" }), {
    target: { value: "A small fox with prominent ears." },
  });
  fireEvent.click(view.getByRole("button", { name: "Create species" }));
  await waitFor(() =>
    expect(
      (view.getByRole("button", { name: "Close" }) as HTMLButtonElement).disabled,
    ).toBe(true),
  );
  expect(
    (view.getByRole("textbox", { name: "Species name" }) as HTMLInputElement).closest(
      "fieldset",
    )?.disabled,
  ).toBe(true);
  await act(async () => rejectSave(new Error(cause)));
  expect((await view.findByRole("alert")).textContent).toBe(message);
  expect(
    (view.getByRole("textbox", { name: "Species name" }) as HTMLInputElement).value,
  ).toBe("Fennec fox");
  expect(
    (view.getByRole("button", { name: "Close" }) as HTMLButtonElement).disabled,
  ).toBe(false);
  fireEvent.click(view.getByRole("button", { name: "Create species" }));
  await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
  expect(create).toHaveBeenCalledTimes(2);
});

it("saves edits and retires species without exposing a delete action or changing their identity", async () => {
  const view = await mount(true);
  await view.findByRole("textbox", { name: "Species name" });
  fireEvent.change(view.getByRole("textbox", { name: "Visual description" }), {
    target: { value: "A fox with prominent ears and a flowing tail." },
  });
  fireEvent.click(view.getByRole("switch", { name: "Available for daily offers" }));
  await waitFor(() =>
    expect(
      (view.getByRole("button", { name: "Save to Database" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );
  fireEvent.click(view.getByRole("button", { name: "Save to Database" }));
  await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
  expect(update.mock.calls[0]?.[0]).toEqual({
    id: "fox",
    data: {
      ...defaults,
      name: "Fox",
      description: "A fox with prominent ears and a flowing tail.",
      rarity: "COMMON",
      isActive: false,
    },
  });
  await waitFor(() =>
    expect(
      (view.getByRole("button", { name: "Save to Database" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true),
  );
  expect(view.queryByRole("button", { name: /delete/i })).toBeNull();
  expect(view.getByText(/retired from new daily offers/)).toBeTruthy();
});

it("edits species art direction and per-rank concepts with the built-in milestones as placeholders", async () => {
  const view = await mount(true);
  await view.findByRole("textbox", { name: "Species name" });
  fireEvent.mouseDown(view.getByRole("tab", { name: "Artwork" }), { button: 0 });
  fireEvent.change(view.getByRole("textbox", { name: "Art direction (optional)" }), {
    target: { value: " A white fox with red-tipped flame tails. " },
  });
  const rankOne = view.getByRole("textbox", {
    name: "Rank 1 concept (Companion)",
  }) as HTMLTextAreaElement;
  expect(rankOne.placeholder).toBe(PET_RANK_APPEARANCES[0]);
  expect(view.getAllByRole("textbox", { name: /^Rank \d+ concept/ })).toHaveLength(10);
  fireEvent.change(view.getByRole("textbox", { name: "Rank 2 concept (Scout)" }), {
    target: { value: "Two flame-tipped tails and a gold neck ornament" },
  });
  await waitFor(() =>
    expect(
      (view.getByRole("button", { name: "Save to Database" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );
  fireEvent.click(view.getByRole("button", { name: "Save to Database" }));
  await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
  expect(update.mock.calls[0]?.[0]).toEqual({
    id: "fox",
    data: {
      ...defaults,
      name: "Fox",
      description: "A fox with a bushy tail.",
      rarity: "COMMON",
      isActive: true,
      artDirection: "A white fox with red-tipped flame tails.",
      rankConcepts: ["", "Two flame-tipped tails and a gold neck ornament"],
    },
  });
});

it("does not fetch or render an editor for an unauthorized visitor", async () => {
  role = "USER";
  const view = await mount(true);
  expect(view.getByText("Only Content staff can edit companion species.")).toBeTruthy();
  expect(view.queryByRole("textbox")).toBeNull();
  expect(requested).toEqual([]);
});

it("edits role, default loadout and species passives through separate compact tabs", async () => {
  const view = await mount(true);
  await view.findByRole("textbox", { name: "Species name" });
  act(() => editor.form.setValue("role", "SUPPORT", { shouldDirty: true }));
  fireEvent.mouseDown(view.getByRole("tab", { name: "Loadout" }), {
    button: 0,
    ctrlKey: false,
  });
  expect(
    view.getByText("This rarity has 2 jutsu slots.", { exact: false }),
  ).toBeTruthy();
  expect(view.queryByRole("textbox", { name: "Visual description" })).toBeNull();
  fireEvent.mouseDown(view.getByRole("tab", { name: "Pet skills" }), {
    button: 0,
    ctrlKey: false,
  });
  fireEvent.click(view.getByRole("button", { name: "Add pet skill tag" }));
  expect(view.getByText("Pet skill tag 1")).toBeTruthy();
  const availableTags = view
    .getByText(/Available skill tags:/)
    .textContent?.replace("Available skill tags: ", "")
    .split(", ");
  expect(availableTags).not.toContain("move");
  expect(availableTags).not.toContain("barrier");
  expect(availableTags).not.toContain("activatesagemode");
  expect(availableTags).toEqual(
    expect.arrayContaining(["moveprevent", "summon", "clone"]),
  );
  fireEvent.click(view.getByRole("button", { name: "Add pet skill tag" }));
  expect(view.queryByRole("combobox", { name: "Pet skill target" })).toBeNull();
  fireEvent.click(view.getByRole("combobox", { name: "Pet skill tag 2 target" }));
  fireEvent.click(view.getByRole("option", { name: "Enemies" }));
  fireEvent.click(view.getByRole("button", { name: "Save to Database" }));
  await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
  expect(update.mock.calls[0]?.[0].data).toMatchObject({
    role: "SUPPORT",
    effects: [
      { ...IncreaseStatTag.parse({}), skillTarget: "SELF" },
      { ...IncreaseStatTag.parse({}), skillTarget: "ENEMIES" },
    ],
  });
});

it("preserves per-tag targets while editing a tag and removing an earlier tag", async () => {
  species[0]!.effects = [
    { ...IncreaseStatTag.parse({ power: 10 }), skillTarget: "SELF" },
    { ...IncreaseStatTag.parse({ power: 20 }), skillTarget: "ENEMIES" },
  ];
  vi.spyOn(EditContent, "EffectFormWrapper").mockImplementation(
    ({ idx, tag, effects, setEffects }) => (
      <button
        type="button"
        onClick={() =>
          setEffects(
            effects.map((effect, i) => (i === idx ? { ...tag, power: 35 } : effect)),
          )
        }
      >
        Edit tag {idx + 1} power
      </button>
    ),
  );
  const view = await mount(true);
  await view.findByRole("textbox", { name: "Species name" });
  fireEvent.mouseDown(view.getByRole("tab", { name: "Pet skills" }), { button: 0 });
  fireEvent.click(view.getByRole("button", { name: "Edit tag 2 power" }));
  expect(editor.form.getValues("effects.1.skillTarget")).toBe("ENEMIES");
  fireEvent.click(view.getByRole("button", { name: "Remove pet skill tag 1" }));
  expect(
    view.getByRole("combobox", { name: "Pet skill tag 1 target" }).textContent,
  ).toBe("Enemies");
  fireEvent.click(view.getByRole("button", { name: "Save to Database" }));
  await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
  expect(update.mock.calls[0]?.[0].data.effects).toEqual([
    { ...IncreaseStatTag.parse({ power: 35 }), skillTarget: "ENEMIES" },
  ]);
});

it("names the AI tab's save after creating a new species", async () => {
  const view = await mount();
  fireEvent.click(await view.findByRole("button", { name: "New species" }));
  fireEvent.mouseDown(view.getByRole("tab", { name: "AI" }), {
    button: 0,
    ctrlKey: false,
  });
  expect(view.getAllByRole("button", { name: "Create species" })).toHaveLength(1);
  expect(view.queryByRole("button", { name: "Save to Database" })).toBeNull();
  expect(view.queryByRole("button", { name: "Save rules" })).toBeNull();
});

it("persists authored AI defaults through the shared controlled profile editor", async () => {
  const speciesKey = getQueryKey(testApi.petSpecies.get, { id: "fox" }, "query");
  const listKey = getQueryKey(testApi.petSpecies.getAll, undefined, "query");
  queryClient.setQueryData(listKey, species);
  const view = await mount(true);
  await view.findByRole("textbox", { name: "Species name" });
  fireEvent.mouseDown(view.getByRole("tab", { name: "AI" }), {
    button: 0,
    ctrlKey: false,
  });
  // The editor's save is the tab's only one and is named after saving the species.
  expect(view.getAllByRole("button", { name: "Save to Database" })).toHaveLength(1);
  expect(view.queryByRole("button", { name: "Save rules" })).toBeNull();
  // Species rules offer only what a companion can do.
  const editor = view.getByRole("button", { name: "Save to Database" });
  expect(editor.dataset.actionTypes).toBe(PET_AI_ACTION_TYPES.join(","));
  expect(editor.dataset.actionEffects).toBe(PET_AI_EFFECT_TYPES.join(","));
  fireEvent.click(view.getByRole("button", { name: "Save to Database" }));
  await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
  expect(update.mock.calls[0]?.[0].data).toMatchObject({
    includeDefaultRules: false,
    aiRules: [{ conditions: [], action: ActionEndTurn.parse({}) }],
  });
  await waitFor(() => expect(queryClient.getQueryData(speciesKey)).toEqual(species[0]));
  expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(true);
  expect(requested.filter((path) => path === "petSpecies.get")).toHaveLength(1);
});

/** The AI tab of the fox with the real rule editor and one added rule. */
const editRules = async () => {
  vi.spyOn(AiProfileEdit, "default").mockImplementation(RuleEditor);
  const view = await mount(true);
  await view.findByRole("textbox", { name: "Species name" });
  fireEvent.mouseDown(view.getByRole("tab", { name: "AI" }), { button: 0 });
  fireEvent.click(view.getByRole("button", { name: "Add rule" }));
  expect(view.getByText(/of 20 rules/)).toBeTruthy();
  return view;
};
const saveSpecies = (view: ReturnType<typeof render>) =>
  fireEvent.click(view.getByRole("button", { name: "Save to Database" }));

it("keeps refused AI rules unsaved, and drops them for good once discarded", async () => {
  update.mockImplementationOnce(() => ({ success: false, message: "Name is taken" }));
  const view = await editRules();
  saveSpecies(view);
  expect((await view.findAllByText("Name is taken")).length).toBeGreaterThan(0);
  expect(view.getByRole("button", { name: /Rule 1:/ })).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Discard" }));
  expect(view.queryByRole("button", { name: "Discard" })).toBeNull();
  expect(view.queryByText("Name is taken")).toBeNull();
  expect(editor.form.getValues("aiRules")).toEqual([]);
});

it("says beside the AI rules when another field stops the save", async () => {
  const view = await editRules();
  act(() => editor.form.setValue("name", "", { shouldDirty: true }));
  saveSpecies(view);
  expect(
    (await view.findAllByText(/Correct the fields listed at the top/)).length,
  ).toBeGreaterThan(0);
  expect(update).not.toHaveBeenCalled();
  expect(view.getByRole("button", { name: "Discard" })).toBeTruthy();
  act(() =>
    editor.form.setValue("name", "Fox", { shouldDirty: true, shouldValidate: true }),
  );
  await waitFor(() =>
    expect(view.queryByText(/Correct the fields listed at the top/)).toBeNull(),
  );
});

it("keeps rules edited after a refused save out of a save from another tab", async () => {
  update.mockImplementationOnce(() => ({ success: false, message: "Name is taken" }));
  const view = await editRules();
  saveSpecies(view);
  await view.findAllByText("Name is taken");
  await waitFor(() => expect(editor.isSaving).toBe(false));
  fireEvent.click(view.getByRole("button", { name: "Add rule" }));
  act(() => editor.form.setValue("name", "Fennec", { shouldDirty: true }));
  fireEvent.mouseDown(view.getByRole("tab", { name: "General" }), { button: 0 });
  saveSpecies(view);
  await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
  expect(update.mock.calls[1]?.[0].data).toMatchObject({ name: "Fennec", aiRules: [] });
  await waitFor(() => expect(editor.isSaving).toBe(false));
  fireEvent.mouseDown(view.getByRole("tab", { name: "AI" }), { button: 0 });
  expect(view.getByRole("button", { name: /Rule 2:/ })).toBeTruthy();
  expect(view.getByRole("button", { name: "Discard" })).toBeTruthy();
  saveSpecies(view);
  // The receipt says so once the rules are stored.
  await view.findAllByText("Companion species updated.");
  expect(update.mock.calls[2]?.[0].data.aiRules).toHaveLength(7);
  // A later edit outdates it.
  act(() => editor.form.setValue("name", "Fox", { shouldDirty: true }));
  await waitFor(() =>
    expect(view.queryByText("Companion species updated.")).toBeNull(),
  );
});

it("replaces stored AI rules that are no longer allowed", async () => {
  species[0] = {
    ...species[0]!,
    aiRules: [
      { conditions: [{ type: "round" }], action: { type: "gone" } },
    ] as unknown as (typeof species)[number]["aiRules"],
  };
  await mount(true);
  await waitFor(() => expect(editor?.form.getValues("name")).toBe("Fox"));
  await act(() => editor.save());
  expect(update).not.toHaveBeenCalled();
  await act(() => editor.save({ aiRules: [], includeDefaultRules: true }));
  await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
  expect(update.mock.calls[0]?.[0].data.aiRules).toEqual([]);
});

it.each(["button", "form"])(
  "keeps a new species with unsaved AI rules open on General %s submission",
  async (source) => {
    vi.spyOn(AiProfileEdit, "default").mockImplementation(RuleEditor);
    const view = await mount();
    fireEvent.click(await view.findByRole("button", { name: "New species" }));
    fireEvent.mouseDown(view.getByRole("tab", { name: "AI" }), { button: 0 });
    fireEvent.click(view.getByRole("button", { name: "Add rule" }));
    fireEvent.mouseDown(view.getByRole("tab", { name: "General" }), { button: 0 });
    const name = view.getByRole("textbox", { name: "Species name" });
    fireEvent.change(name, { target: { value: "Fennec" } });
    if (source === "form") {
      expect(fireEvent.submit(name.closest("form")!)).toBe(false);
    } else {
      fireEvent.click(view.getByRole("button", { name: "Create species" }));
    }
    await view.findAllByText(/The AI tab has unsaved rules/);
    expect(create).not.toHaveBeenCalled();
    expect(name).toHaveProperty("value", "Fennec");
    fireEvent.mouseDown(view.getByRole("tab", { name: "AI" }), { button: 0 });
    expect(view.getByRole("button", { name: /Rule 1:/ })).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Discard" }));
    expect(view.queryByText(/The AI tab has unsaved rules/)).toBeNull();
  },
);

it("keeps unsaved AI rules while other tabs change and save", async () => {
  const view = await editRules();
  act(() => editor.form.setValue("rarity", "EPIC", { shouldDirty: true }));
  expect(view.getByRole("button", { name: "Discard" })).toBeTruthy();
  fireEvent.mouseDown(view.getByRole("tab", { name: "General" }), { button: 0 });
  saveSpecies(view);
  await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
  fireEvent.mouseDown(view.getByRole("tab", { name: "AI" }), { button: 0 });
  await waitFor(() => expect(editor.isSaving).toBe(false));
  expect(view.getByRole("button", { name: "Discard" })).toBeTruthy();
  saveSpecies(view);
  await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
  expect(update.mock.calls[1]?.[0].data.aiRules).toHaveLength(6);
  await waitFor(() =>
    expect(view.queryByRole("button", { name: "Discard" })).toBeNull(),
  );
});

it("offers a working retry when the catalogue cannot load", async () => {
  failQuery = true;
  const view = await mount();
  expect((await view.findByRole("alert")).textContent).toContain(
    "Could not load companion species.",
  );
  failQuery = false;
  fireEvent.click(view.getByRole("button", { name: "Try again" }));
  await view.findByText("Fox");
  expect(view.queryByRole("alert")).toBeNull();
});

it("keeps an unsaved species when a reload fails", async () => {
  const view = await mount(true);
  const name = () =>
    view.getByRole("textbox", { name: "Species name" }) as HTMLInputElement;
  await view.findByRole("textbox", { name: "Species name" });
  fireEvent.change(name(), { target: { value: "Snow fox" } });
  failQuery = true;
  await reload();
  expect(view.queryByText(/Could not load/)).toBeNull();
  expect(name().value).toBe("Snow fox");
});

it("does not put old AI rules back after a save whose reload failed", async () => {
  species[0] = {
    ...species[0]!,
    aiRules: [{ conditions: [], action: ActionEndTurn.parse({}) }],
  };
  await mount(true);
  await waitFor(() => expect(editor?.form.getValues("name")).toBe("Fox"));
  failQuery = true;
  await act(() => editor.save({ aiRules: [], includeDefaultRules: false }));
  await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
  await reload();
  // The rule editor starts from the saved rules too, so Discard returns to those.
  expect(editor.aiProfile).toEqual({ rules: [], includeDefaultRules: false });
  act(() => editor.form.setValue("name", "Snow fox", { shouldDirty: true }));
  await act(() => editor.save());
  await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
  expect(update.mock.calls[1]?.[0].data).toMatchObject({
    name: "Snow fox",
    aiRules: [],
    includeDefaultRules: false,
  });
});

it("discards to confirmed species rules and keeps new edits through recovery", async () => {
  const view = await editRules();
  failQuery = true;
  // With the detail query already in error the save must recover by reading again.
  await reload();
  saveSpecies(view);
  await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(editor.isSaving).toBe(false));
  expect(view.queryByRole("button", { name: "Discard" })).toBeNull();
  const rules = () => view.getAllByRole("button", { name: /^Rule \d+:/ });
  fireEvent.click(view.getByRole("button", { name: "Add rule" }));
  fireEvent.click(view.getByRole("button", { name: "Discard" }));
  expect(rules()).toHaveLength(1);
  fireEvent.click(view.getByRole("button", { name: "Add rule" }));
  failQuery = false;
  await reload();
  expect(view.getByRole("button", { name: "Discard" })).toBeTruthy();
  expect(rules()).toHaveLength(2);
});

/** Reload everything and wait until the page has drawn the result. */
const reload = () =>
  act(async () => {
    await queryClient.invalidateQueries();
    await new Promise((resolve) => setTimeout(resolve));
  });

/** Select a named tier through the shared editor and dismiss its options. */
const selectPotential = async (
  view: ReturnType<typeof render>,
  label: string,
  name: string,
) => {
  fireEvent.click(view.getByRole("combobox", { name: label }));
  const option = await view.findByRole("option", { name });
  fireEvent.click(option);
  await waitFor(() =>
    expect(view.getByRole("combobox", { name: label }).textContent).toBe(name),
  );
  fireEvent.keyDown(option, { key: "Escape" });
  await flushRadixFocus();
};

it("shows named potential tiers and retains numeric drafts across mode switches", async () => {
  species[0]!.potentialValue = 2;
  const view = await mount(true);
  const fixed = await view.findByRole("combobox", { name: "Fixed potential" });
  expect(fixed.textContent).toBe("Promising · 112.5% stat caps");
  expect(view.queryByRole("combobox", { name: "Random minimum" })).toBeNull();
  await selectPotential(view, "Fixed potential", "Exceptional · 137.5% stat caps");
  act(() =>
    editor.form.setValue("potentialMode", "RANDOM", {
      shouldDirty: true,
      shouldValidate: true,
    }),
  );
  expect(view.queryByRole("combobox", { name: "Fixed potential" })).toBeNull();
  await selectPotential(view, "Random minimum", "Promising · 112.5% stat caps");
  await selectPotential(view, "Random maximum", "Gifted · 125% stat caps");
  fireEvent.input(
    view.getByRole("spinbutton", {
      name: "Gifted roll weight (normalized within range)",
    }),
    { target: { value: "35" } },
  );
  act(() =>
    editor.form.setValue("potentialMode", "FIXED", {
      shouldDirty: true,
      shouldValidate: true,
    }),
  );
  expect(view.getByRole("combobox", { name: "Fixed potential" }).textContent).toBe(
    "Exceptional · 137.5% stat caps",
  );
  act(() =>
    editor.form.setValue("potentialMode", "RANDOM", {
      shouldDirty: true,
      shouldValidate: true,
    }),
  );
  expect(view.getByRole("combobox", { name: "Random minimum" }).textContent).toBe(
    "Promising · 112.5% stat caps",
  );
  expect(view.getByRole("combobox", { name: "Random maximum" }).textContent).toBe(
    "Gifted · 125% stat caps",
  );
  expect(
    view.getByRole("spinbutton", {
      name: "Gifted roll weight (normalized within range)",
    }),
  ).toHaveProperty("value", "35");
  fireEvent.click(view.getByRole("button", { name: "Save to Database" }));
  await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
  expect(update.mock.calls[0]?.[0].data).toMatchObject({
    potentialMode: "RANDOM",
    potentialValue: 4,
    potentialMin: 2,
    potentialMax: 3,
    potentialWeights: [70, 50, 35, 10, 2],
  });
});

it("exposes invalid inactive potential drafts so staff can correct them and save", async () => {
  const view = await mount(true);
  await view.findByRole("combobox", { name: "Fixed potential" });
  act(() =>
    editor.form.setValue("potentialValue", 9, {
      shouldDirty: true,
      shouldValidate: true,
    }),
  );
  act(() =>
    editor.form.setValue("potentialMode", "RANDOM", {
      shouldDirty: true,
      shouldValidate: true,
    }),
  );
  await waitFor(() => expect(editor.form.formState.errors.potentialValue).toBeTruthy());
  expect(view.getByRole("combobox", { name: "Fixed potential" })).toBeTruthy();
  await selectPotential(view, "Fixed potential", "Gifted · 125% stat caps");
  act(() =>
    editor.form.setValue("potentialMin", 8, {
      shouldDirty: true,
      shouldValidate: true,
    }),
  );
  act(() =>
    editor.form.setValue("potentialMode", "FIXED", {
      shouldDirty: true,
      shouldValidate: true,
    }),
  );
  await waitFor(() => expect(editor.form.formState.errors.potentialMin).toBeTruthy());
  expect(view.getByRole("combobox", { name: "Random minimum" })).toBeTruthy();
  await selectPotential(view, "Random minimum", "Promising · 112.5% stat caps");
  fireEvent.click(view.getByRole("button", { name: "Save to Database" }));
  await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
  expect(update.mock.calls[0]?.[0].data).toMatchObject({
    potentialMode: "FIXED",
    potentialValue: 3,
    potentialMin: 2,
  });
});
