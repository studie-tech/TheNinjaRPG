import { afterEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { useState } from "react";
import * as client from "@/app/_trpc/client";
import { SECTOR_MAP_MAX_DIMENSION } from "@/drizzle/constants";
import * as modelHooks from "@/hooks/characterModels";
import * as ContentBox from "@/layout/ContentBox";
import SectorPreview, * as preview from "@/layout/SectorPreview";
import { dutyOfficer } from "@/libs/quest/villageOfficer";
import * as telemetry from "@/libs/rendering/telemetry";
import * as terrain from "@/libs/rendering/world3d/sectorPreview";
import { packSectorMap } from "@/libs/sector-map/packing";
import {
  PostDialogueEditor,
  VillageEncounterEditor,
} from "@/screens/manual/quest/edit/VillageEncounterEditor";
import { VillagePostEditor } from "@/screens/manual/world/sector-maps/SectorMapEditorScreen";
import type { PostDialogue, VillageEncounter } from "@/validators/encounter";
import type { ZodQuestFormType } from "@/validators/objectives";
import { trackerQuest } from "../setup/quest";
import { sectorMap } from "../setup/sectorMap";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("retries a failed 3D terrain preview", async () => {
  vi.spyOn(modelHooks, "useCharacterModelSources").mockReturnValue(async () => ({}));
  const focusPost = vi.fn();
  vi.spyOn(telemetry, "reportRendererFailure").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  const create = vi
    .spyOn(terrain, "createWorldSectorPreview")
    .mockRejectedValueOnce(new Error("3D renderer unavailable"));
  create.mockImplementation(async ({ mount }) => {
    const canvas = mount.appendChild(document.createElement("canvas"));
    return {
      dispose: () => canvas.remove(),
      missingAssets: 0,
      update: vi.fn(),
      zoom: vi.fn(),
      home: vi.fn(),
      focusPost,
    };
  });
  const map = sectorMap(3, 3);
  const props = {
    map,
    focusPost: { anchor: "desk" },
    sector: map.sector,
    decorationAssets: new Map(),
    terrainRegistry: new Map(),
  };
  const view = render(<SectorPreview {...props} />);
  await view.findByText("Error loading the game renderer.");
  expect(view.queryByRole("status")).toBeNull();

  fireEvent.click(view.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(view.queryByRole("status")).toBeNull());
  expect(create.mock.calls[1]?.[0].initialFocus).toEqual({ anchor: "desk" });
  view.rerender(<SectorPreview {...props} focusPost={{ anchor: "gate" }} />);
  await waitFor(() => expect(focusPost).toHaveBeenCalledWith({ anchor: "gate" }));
  const lamp = { anchor: "gate", visit: true, pendingProp: "coldLamp" as const };
  view.rerender(<SectorPreview {...props} focusPost={lamp} />);
  await waitFor(() => expect(focusPost).toHaveBeenCalledWith(lamp));
  expect(create).toHaveBeenCalledTimes(2);
  expect(create.mock.calls[1]?.[0].data.structures?.map((s) => s.route)).toEqual([
    "/shrine",
  ]);
  expect(view.container.querySelector("canvas")).not.toBeNull();
  expect(view.queryByText("Error loading the game renderer.")).toBeNull();
});

function applyPost(view: ReturnType<typeof render>) {
  // Bun's FormData constructor cannot collect fields from a DOM form.
  const original = globalThis.FormData;
  try {
    globalThis.FormData = window.FormData;
    fireEvent.click(view.getByRole("button", { name: "Apply changes" }));
  } finally {
    globalThis.FormData = original;
  }
}

it("keeps unavailable companion tasks editable and limits new choices to profession contracts", () => {
  const contracts = [
    { id: "herbs", name: "Herb field", questType: "gathering" },
    { id: "mission", name: "Mail run", questType: "mission" },
  ];
  Object.assign(vi.spyOn(client, "api" as never), {
    worldMap: { encounterPosts: { useQuery: () => ({}) } },
    profile: { getAllAiNames: { useQuery: () => ({}) } },
    quests: { getAllNames: { useQuery: () => ({ data: contracts }) } },
  });
  const save = vi.fn();
  const companion = {
    questId: "retired",
    questType: "hunting" as const,
    prompt: "Read note",
    assignment: "Recover names.",
    searching: "Searching.",
    returned: "Found them.",
  };
  const post = { side: 1, resident: dutyOfficer, companion };
  const view = render(<VillagePostEditor anchor="watch" post={post} save={save} />);
  expect(view.queryByRole("option", { name: /Mail run/ })).toBeNull();
  applyPost(view);
  expect(save).toHaveBeenLastCalledWith(post);
  fireEvent.change(view.getByRole("combobox", { name: /Contract/ }), {
    target: { value: "herbs" },
  });
  applyPost(view);
  expect(save).toHaveBeenLastCalledWith({
    ...post,
    companion: { ...companion, questId: "herbs", questType: "gathering" },
  });
  fireEvent.click(view.getByLabelText("Offer a companion task"));
  applyPost(view);
  expect(save).toHaveBeenLastCalledWith({ side: 1, resident: dutyOfficer });
});

it("offers only direct visiting residents and saves the source across post edits", () => {
  Object.assign(vi.spyOn(client, "api" as never), {
    worldMap: { encounterPosts: { useQuery: () => ({}) } },
  });
  const resident = { ...dutyOfficer, name: "Merchant", onVisit: true as const };
  const anchors = [
    { key: "market", x: 0, y: 3, post: { side: 1, resident } },
    { key: "desk", x: 2, y: 3, post: { side: 1, resident: dutyOfficer } },
    { key: "road", x: 4, y: 3, post: { side: 1, visitorFrom: "market" } },
  ];
  const save = vi.fn();
  const props = { anchor: "gate", anchors, save };
  const post = { side: 1, prop: "cart", propOnVisit: true } as const;
  const view = render(<VillagePostEditor {...props} post={post} />);
  const select = view.getByRole("combobox", { name: /Visiting resident/ });
  expect(
    Array.from(select.querySelectorAll("option"), (o) => o.value).filter(Boolean),
  ).toEqual(["market"]);
  fireEvent.change(select, { target: { value: "market" } });
  applyPost(view);
  const linked = { ...post, visitorFrom: "market" };
  expect(save).toHaveBeenLastCalledWith(linked);
  view.rerender(<VillagePostEditor key="saved" {...props} post={linked} />);
  fireEvent.change(view.getByLabelText("Position"), { target: { value: "2" } });
  applyPost(view);
  expect(save).toHaveBeenLastCalledWith({ ...linked, side: 2 });
});

it("offers supported AI outfits on demand and preserves both looks through post edits", () => {
  const portrait = "https://utfs.io/f/061acfd1-d3c6-4cf7-b055-46483e03b4c4-9b12xj.png";
  const roster = [
    { username: "Thief", avatar: portrait },
    { username: "Bandit", avatar: portrait },
    {
      username: "Assassin",
      avatar: portrait.replace("utfs.io", "uploadthing.b-cdn.net"),
    },
    {
      username: "Unknown",
      avatar: portrait.replace("utfs.io", "example.com"),
    },
  ];
  const names = vi.fn(() => ({ data: roster }));
  Object.assign(vi.spyOn(client, "api" as never), {
    worldMap: { encounterPosts: { useQuery: () => ({}) } },
    profile: { getAllAiNames: { useQuery: names } },
  });
  const save = vi.fn();
  const post = { side: 1, resident: dutyOfficer };
  const view = render(<VillagePostEditor anchor="watch" post={post} save={save} />);
  const apply = () => applyPost(view);
  expect(names).toHaveBeenLastCalledWith(undefined, { enabled: false });
  fireEvent.change(view.getByLabelText("Name"), { target: { value: "Intruder" } });
  fireEvent.click(view.getByLabelText("Use AI outfit"));
  expect(names).toHaveBeenLastCalledWith(undefined, { enabled: true });
  expect(view.queryByRole("option", { name: "Unknown" })).toBeNull();
  fireEvent.change(view.getByRole("combobox", { name: "AI outfit" }), {
    target: { value: portrait },
  });
  apply();
  const resident = { ...dutyOfficer, name: "Intruder", npcPortrait: portrait };
  expect(save).toHaveBeenLastCalledWith({ side: 1, resident });
  const reopen = (key: string) =>
    view.rerender(
      <VillagePostEditor
        key={key}
        anchor="watch"
        post={{ side: 1, resident }}
        save={save}
      />,
    );
  reopen("saved");
  expect(
    view.getByRole("option", { selected: true, name: "Bandit, Thief" }),
  ).toBeDefined();
  expect(view.getByRole("option", { selected: false, name: "Assassin" })).toBeDefined();
  names.mockReturnValue({ data: [] });
  reopen("missing");
  fireEvent.change(view.getByLabelText("Role"), { target: { value: "Thief" } });
  apply();
  expect(save).toHaveBeenLastCalledWith({
    side: 1,
    resident: { ...resident, role: "Thief" },
  });
  fireEvent.click(view.getByLabelText("Use AI outfit"));
  apply();
  expect(save).toHaveBeenLastCalledWith({
    side: 1,
    resident: { ...dutyOfficer, name: "Intruder", role: "Thief" },
  });
});

it("previews live replies from Quest Flow without replacing their targets when adding a stop", () => {
  Object.assign(vi.spyOn(client, "api" as never), {
    worldMap: { encounterPosts: { useQuery: () => ({}) } },
  });
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => <>{children}</>);
  const travel = {
    task: "move_to_location",
    sectorType: "user_village",
    locationType: "specific",
  };
  const dialog = {
    id: "ask",
    task: "dialog",
    nextObjectiveId: [
      { text: "The original.", nextObjectiveId: "report" },
      { text: "The duplicate.", nextObjectiveId: "report" },
    ],
  };
  const objectives = [
    { ...travel, id: "arrival", nextObjectiveId: "ask" },
    dialog,
    { ...travel, id: "report" },
  ];
  const setObjectives = vi.fn();
  function Editor() {
    const [encounter, change] = useState<VillageEncounter>();
    const quest = trackerQuest("copies", objectives, "mission", {
      consecutiveObjectives: true,
      content: { encounter },
    }) as unknown as ZodQuestFormType;
    return (
      <VillageEncounterEditor
        quest={quest}
        change={change}
        setObjectives={setObjectives}
        disabled={false}
      />
    );
  }
  const view = render(<Editor />);
  fireEvent.click(view.getByText("Set up live dialogue"));
  fireEvent.click(view.getByText("2 · Post"));
  expect(view.getByDisplayValue("Choose a reply")).toBeTruthy();
  expect(view.getByText(/in Quest Flow to edit/)).toBeTruthy();
  expect(view.getByText(/The original. → report/)).toBeTruthy();
  expect(view.getByText(/The duplicate. → report/)).toBeTruthy();
  expect(view.queryByLabelText("Seconds")).toBeNull();
  expect(view.queryByLabelText(/After the action/)).toBeNull();
  fireEvent.click(view.getByText("+ Stop"));
  expect(setObjectives.mock.calls[0]?.[0][1]).toEqual(dialog);
});

it("keeps briefing and hand-in separate from stops with matching IDs", () => {
  Object.assign(vi.spyOn(client, "api" as never), {
    profile: { getAllAiNames: { useQuery: () => ({}) } },
    worldMap: { encounterPosts: { useQuery: () => ({}) } },
  });
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => <>{children}</>);
  const stop = {
    task: "move_to_location",
    sectorType: "user_village",
    locationType: "specific",
  };
  const objectives = [
    { ...stop, id: "briefing", nextObjectiveId: "return" },
    { ...stop, id: "return" },
  ];
  function Editor() {
    const [encounter, change] = useState<VillageEncounter>();
    const quest = trackerQuest("letters", objectives, "mission", {
      consecutiveObjectives: true,
      content: { encounter },
    }) as unknown as ZodQuestFormType;
    return (
      <VillageEncounterEditor
        quest={quest}
        change={change}
        setObjectives={vi.fn()}
        disabled={false}
      />
    );
  }
  const view = render(<Editor />);
  fireEvent.click(view.getByText("Set up live dialogue"));
  fireEvent.click(view.getByText("Add character"));
  fireEvent.change(view.getByLabelText("Character name"), {
    target: { value: "Lookout" },
  });
  fireEvent.click(view.getByText("Hand-in"));
  expect(view.queryByDisplayValue("Lookout")).toBeNull();
  fireEvent.click(view.getByText("Briefing"));
  expect(view.getByDisplayValue("Lookout")).toBeTruthy();
  fireEvent.click(view.getByText("Remove character"));
  expect(view.queryByDisplayValue("Lookout")).toBeNull();
  const tabs = ["Briefing", "1 · Post", "Hand-in", "2 · Post"];
  const line = () =>
    view.getByLabelText(/^(Narration|Spoken line)$/) as HTMLTextAreaElement;
  for (const tab of tabs) {
    fireEvent.click(view.getByText(tab));
    fireEvent.change(line(), { target: { value: tab } });
  }
  for (const tab of tabs) {
    fireEvent.click(view.getByText(tab));
    expect(line().value).toBe(tab);
  }
});

it.each([
  ["Walking visitor", "specific", { escort: { from: "market", role: "guest" } }],
  ["Walking visitor", "from_list", { escort: { from: "market", role: "guest" } }],
  ["Walk only from", "specific", { onFoot: true, walkFrom: { anchor: "market" } }],
] as const)(
  "can clear a stale %s selection on a %s stop",
  (name, sectorType, walking) => {
    const home = {
      id: "v",
      type: "VILLAGE",
      sector: 1,
      anchors: [{ key: "gate", post: { side: 1, resident: dutyOfficer } }],
    };
    Object.assign(vi.spyOn(client, "api" as never), {
      worldMap: {
        encounterPosts: {
          useQuery: () => ({ data: { villages: [home], fields: [] } }),
        },
      },
    });
    vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => (
      <>{children}</>
    ));
    const line = { line: "Hello", questions: [] };
    const stop = {
      ...line,
      anchor: "gate",
      action: "Go",
      label: "Gate",
      seconds: 0,
      followUp: "",
    };
    const encounter = {
      briefing: line,
      steps: [
        { ...stop, objectiveId: "start" },
        { ...stop, objectiveId: "battle", ...walking },
      ],
      handIn: { ...line, objectiveId: "start", label: "Return" },
    };
    const quest = trackerQuest(
      "route",
      [
        {
          id: "start",
          task: "move_to_location",
          nextObjectiveId: "battle",
          sectorType: "specific",
        },
        { id: "battle", task: "defeat_opponents", sectorType },
      ],
      "mission",
      { requiredVillage: home.id, consecutiveObjectives: true, content: { encounter } },
    ) as unknown as ZodQuestFormType;
    const change = vi.fn();
    const view = render(
      <VillageEncounterEditor
        quest={quest}
        disabled={false}
        change={change}
        setObjectives={vi.fn()}
      />,
    );
    fireEvent.click(view.getByText("2 · gate"));
    const select = view.getByRole("combobox", { name }) as HTMLSelectElement;
    expect(select.value).toBe("market");
    fireEvent.change(select, { target: { value: "" } });
    const steps = change.mock.calls[0]?.[0].steps;
    expect(steps[0]).toEqual(encounter.steps[0]);
    expect(steps[1].escort).toBeUndefined();
    expect(steps[1].walkFrom).toBeUndefined();
  },
);

it("rehearses each field battle map and keeps new stops and the hand-in at home", () => {
  const map = (sector: number, key: string, name: string) =>
    sectorMap(4, 3, undefined, {
      sector,
      anchors: [
        { key, x: 1, y: 1, post: { side: 1, resident: { ...dutyOfficer, name } } },
      ],
    });
  const home = {
    ...map(1, "hall", "Officer"),
    id: "v",
    name: "Glacier",
    type: "VILLAGE",
  };
  const fields = [
    map(2, "ridge", "Scout"),
    map(3, "ridge", "Raider"),
    map(4, "camp", "Guard"),
  ];
  const posts = vi.fn(() => ({ data: { villages: [home], fields } }));
  const sectors = [home, ...fields].map((m) => ({
    sector: m.sector,
    map: packSectorMap(m),
  }));
  const empty = { useQuery: () => ({ data: [] }) };
  Object.assign(vi.spyOn(client, "api" as never), {
    worldMap: {
      encounterPosts: { useQuery: posts },
      getPackedSectorWindow: { useQuery: () => ({ data: { sectors } }) },
    },
    mapAsset: { getAll: empty },
    mapTerrain: { getAll: empty },
  });
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => <>{children}</>);
  vi.spyOn(preview, "default").mockImplementation(({ sector, focusPost }) => (
    <p>
      {sector} · {focusPost?.anchor}
    </p>
  ));
  const battle = {
    id: "battle",
    task: "defeat_opponents",
    sectorType: "from_list",
    sectorList: ["2", "3", "4", "5"],
    locationType: "specific",
    opponentAIs: [{ ids: ["ai"], number: 1 }],
    nextObjectiveId: "report",
  };
  const report = {
    id: "report",
    task: "move_to_location",
    sectorType: "specific",
    sector: 1,
    locationType: "specific",
  };
  const setObjectives = vi.fn();
  function Editor() {
    const [encounter, change] = useState<VillageEncounter>();
    const quest = trackerQuest("patrol", [battle, report], "mission", {
      requiredVillage: home.id,
      consecutiveObjectives: true,
      content: { encounter },
    }) as unknown as ZodQuestFormType;
    return (
      <VillageEncounterEditor
        quest={quest}
        change={change}
        setObjectives={setObjectives}
        disabled={false}
      />
    );
  }
  const view = render(<Editor />);
  const click = (text: string) => fireEvent.click(view.getByText(text));
  const choose = (name: string, value: string) =>
    fireEvent.change(view.getByRole("combobox", { name }), { target: { value } });
  click("Set up live dialogue");
  expect(posts).toHaveBeenLastCalledWith(
    { sectors: [2, 3, 4, 5] },
    expect.objectContaining({ enabled: true }),
  );
  click("2 · Post");
  choose("Post", "hall");
  click("1 · Post");
  choose("Post", "ridge");
  expect(view.getByText("Glacier · ✓ Ready")).toBeTruthy();
  expect(view.getByText("Sector 3 · ✓ Ready")).toBeTruthy();
  expect(view.getByText(/Sector 4 · .*ridge.*resident/)).toBeTruthy();
  expect(view.getByText("Sector 5 · No published map.")).toBeTruthy();
  click("Preview in 3D");
  expect(view.getByText("2 · ridge")).toBeTruthy();
  expect(view.getByText("Scout")).toBeTruthy();
  choose("Rehearse in", "3");
  expect(view.getByText("3 · ridge")).toBeTruthy();
  expect(view.getByText("Raider")).toBeTruthy();
  expect(view.getByText("Edit posts ↗").getAttribute("href")).toContain("sector=3");
  click("Hand-in");
  expect(view.getByText("1 · hall")).toBeTruthy();
  expect(view.queryByRole("option", { name: "ridge" })).toBeNull();
  click("+ Stop");
  expect(setObjectives.mock.calls[0]?.[0].at(-1)).toMatchObject({
    sectorType: "specific",
    sector: 1,
  });
});

it("rehearses a close-up only for the selected reply at a visiting resident's post", async () => {
  const resident = { ...dutyOfficer, name: "Merchant", onVisit: true as const };
  const post = { side: 1, visitorFrom: "market", prop: "crates" as const };
  const map = sectorMap(4, 3, undefined, {
    anchors: [
      { key: "gate", x: 1, y: 1, post },
      { key: "market", x: 3, y: 1, post: { side: 1, resident } },
    ],
  });
  const village = { id: "v", type: "VILLAGE", ...map };
  const sector = { sector: map.sector, map: packSectorMap(map) };
  const empty = { useQuery: () => ({ data: [] }) };
  Object.assign(vi.spyOn(client, "api" as never), {
    worldMap: {
      encounterPosts: { useQuery: () => ({ data: { villages: [village] } }) },
      getPackedSectorWindow: { useQuery: () => ({ data: { sectors: [sector] } }) },
    },
    mapAsset: { getAll: empty },
    mapTerrain: { getAll: empty },
    profile: { getAllAiNames: empty },
  });
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => <>{children}</>);
  vi.spyOn(preview, "default").mockImplementation(({ focusPost }) => (
    <p>{focusPost?.showDetail ? focusPost.pendingProp : "Resident"}</p>
  ));
  const dialogue = { line: "Wait.", questions: [{ prompt: "Why?", answer: "Look." }] };
  const stop = {
    ...dialogue,
    anchor: "gate",
    objectiveId: "cargo",
    label: "Cargo",
    action: "Accept",
    seconds: 0,
    followUp: "",
  };
  const objective = {
    id: "cargo",
    task: "move_to_location",
    sectorType: "user_village",
    locationType: "specific",
  };
  function Editor() {
    const [encounter, change] = useState<VillageEncounter | undefined>({
      briefing: { ...dialogue, anchor: stop.anchor },
      steps: [stop, { ...stop, objectiveId: "look" }],
      handIn: { ...dialogue, objectiveId: stop.objectiveId, label: "Return" },
    });
    const quest = trackerQuest(
      "cargo",
      [objective, { ...objective, id: "look", nextObjectiveId: "cargo" }],
      "mission",
      {
        consecutiveObjectives: true,
        content: { encounter },
      },
    ) as unknown as ZodQuestFormType;
    return (
      <VillageEncounterEditor
        quest={quest}
        change={change}
        setObjectives={vi.fn()}
        disabled={false}
      />
    );
  }
  const view = render(<Editor />);
  expect(
    view.getByRole("option", { selected: true, name: /Merchant.*gate/ }),
  ).toBeDefined();
  fireEvent.click(view.getByText("1 · gate"));
  expect(view.getByText("Merchant")).toBeDefined();
  const route = () =>
    view.getByLabelText(/Guide the player here on foot/) as HTMLInputElement;
  expect(route().checked).toBe(false);
  fireEvent.click(view.getByText("Add character"));
  fireEvent.click(view.getByLabelText(/Walk with the player/));
  const required = view.getByLabelText(
    /Following characters require/,
  ) as HTMLInputElement;
  expect(required.checked).toBe(true);
  expect(required.disabled).toBe(true);
  fireEvent.click(view.getByText("Remove character"));
  expect(route().checked).toBe(false);
  fireEvent.click(route());
  expect(route().checked).toBe(true);
  const seconds = view.getByRole("spinbutton", { name: "Seconds" });
  fireEvent.input(seconds, { target: { value: "301" } });
  expect(view.getByText(/Enter whole seconds from 0 to 300/)).toBeDefined();
  fireEvent.input(seconds, { target: { value: "5" } });
  expect(view.getByText(/Accept · 5s/)).toBeDefined();
  expect(view.queryByText(/Enter whole seconds/)).toBeNull();
  const checkbox = () => view.queryByRole("checkbox", { name: /close-up/ });
  expect(checkbox()).toBeNull();
  const prop = view.getByLabelText(/While unfinished/);
  fireEvent.change(prop, { target: { value: "sealedCargo" } });
  fireEvent.click(view.getByRole("checkbox", { name: /Sealed transit crate/ }));
  fireEvent.change(view.getByLabelText("Reply"), { target: { value: "The seal." } });
  fireEvent.click(view.getByText("Preview in 3D"));
  expect(view.getByText("Resident")).toBeDefined();
  fireEvent.click(view.getByText("Why?"));
  await view.findByText("sealedCargo");
  fireEvent.click(view.getByText("+ Optional question"));
  const second = view.getAllByLabelText("Player question")[1];
  if (!second) throw new Error("Missing second question");
  fireEvent.change(second, { target: { value: "When?" } });
  fireEvent.click(view.getByText("When?"));
  await view.findByText("Resident");
  fireEvent.click(view.getByText("Why?"));
  await view.findByText("sealedCargo");
  // This earlier visit points to the work step even when listed below it.
  fireEvent.click(view.getByText("2 · gate"));
  fireEvent.click(view.getByRole("checkbox", { name: /Sealed transit crate/ }));
  fireEvent.click(view.getByText("Why?"));
  await view.findByText("sealedCargo");
  fireEvent.click(view.getByText("Hand-in"));
  expect(checkbox()).toBeNull();
  expect(view.getByText("Resident")).toBeDefined();
  fireEvent.click(view.getByText("1 · gate"));
  fireEvent.change(view.getByLabelText(/While unfinished/), { target: { value: "" } });
  fireEvent.click(view.getByRole("checkbox", { name: /unavailable/ }));
  expect(checkbox()).toBeNull();
});

it("keeps other villages' greetings and the Syndicate post removable after restricting a quest", () => {
  const villages = ["A", "B"].map((id) => ({
    id,
    name: id,
    type: "VILLAGE",
    anchors: [{ key: "gate", post: { resident: dutyOfficer } }],
  }));
  Object.assign(vi.spyOn(client, "api" as never), {
    worldMap: { encounterPosts: { useQuery: () => ({ data: { villages } }) } },
  });
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => <>{children}</>);
  const change = vi.fn();
  const entry = (postDialogue: PostDialogue) => {
    const quest = trackerQuest("paper", [{ id: "open", task: "dialog" }], "starter", {
      requiredVillage: "A",
      consecutiveObjectives: true,
      content: { postDialogue },
    }) as unknown as ZodQuestFormType;
    return <PostDialogueEditor quest={quest} disabled={false} change={change} />;
  };
  const greetings = villages.map(({ id }) => ({
    villageId: id,
    anchor: "gate",
    line: id,
  }));
  const view = render(entry({ topics: [{ objectiveId: "open", greetings }] }));
  fireEvent.click(view.getByText("Remove greeting in B"));
  expect(change).toHaveBeenLastCalledWith({
    topics: [{ objectiveId: "open", greetings: [greetings[0]] }],
  });
  const briefing = { anchor: "gate", questions: [], line: "Hello" };
  view.rerender(entry({ briefing: { ...briefing, boardAnchor: "board" }, topics: [] }));
  fireEvent.change(view.getByLabelText("Syndicate post"), { target: { value: "" } });
  expect(change).toHaveBeenLastCalledWith({ briefing, topics: [] });
});

function storySpeakerEditor() {
  Object.assign(vi.spyOn(client, "api" as never), {
    worldMap: { encounterPosts: { useQuery: () => ({}) } },
    profile: { getAllAiNames: { useQuery: () => ({ data: [] }) } },
  });
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => <>{children}</>);
  const change = vi.fn();
  const entry = (postDialogue?: PostDialogue, ids = ["dock", "council"]) => {
    const quest = trackerQuest(
      "story",
      ids.map((id) => ({
        id,
        task: "dialog",
        nextObjectiveId: [{ text: "Yes", nextObjectiveId: "end" }],
      })),
      "story",
      { consecutiveObjectives: true, content: { postDialogue } },
    ) as unknown as ZodQuestFormType;
    return <PostDialogueEditor quest={quest} disabled={false} change={change} />;
  };
  return { entry, change };
}

it("keeps the remaining speaker's outfit when an earlier speaker is removed", () => {
  const { entry, change } = storySpeakerEditor();
  const ids = ["dock", "archive", "council"];
  const view = render(entry(undefined, ids));
  fireEvent.click(view.getByText("Add private speaker"));
  const meeting = change.mock.calls[0]?.[0].meeting;
  const speakers = ["archive", "council"].map((id) => ({
    ...meeting,
    objectives: [id],
    reader: {
      ...meeting.reader,
      resident: { ...dutyOfficer, npcPortrait: `https://utfs.io/f/${id}.png` },
    },
  }));
  view.rerender(entry({ topics: [], meeting: { ...meeting, speakers } }, ids));
  fireEvent.click(view.getAllByText("Return choices to main speaker")[0]!);
  view.rerender(entry(change.mock.calls.at(-1)?.[0], ids));
  expect(view.getByRole("combobox", { name: "AI outfit" })).toHaveProperty(
    "value",
    "https://utfs.io/f/council.png",
  );
});

it("assigns a second story speaker without changing the original post", () => {
  const { entry, change } = storySpeakerEditor();
  const view = render(entry());
  fireEvent.click(view.getByText("Add private speaker"));
  const first = change.mock.calls[0]?.[0];
  view.rerender(entry(first));
  fireEvent.click(view.getByText("Add another speaker"));
  const pair = change.mock.calls.at(-1)?.[0];
  expect(pair.meeting.speakers[0].objectives).toEqual(["council"]);
  view.rerender(entry(pair));
  const axes = view.getAllByRole("spinbutton", { name: /longitude|latitude/i });
  expect(axes).toHaveLength(4);
  for (const axis of axes) {
    expect(axis.getAttribute("max")).toBe(String(SECTOR_MAP_MAX_DIMENSION - 1));
  }
  const side = view.getAllByRole("spinbutton", { name: /side/i })[1]!;
  fireEvent.input(side, { target: { value: "6" } });
  view.rerender(entry(change.mock.calls.at(-1)?.[0]));
  expect(view.getByRole("alert").textContent).toContain("0 to 5");
  fireEvent.input(side, { target: { value: "3" } });
  view.rerender(entry(change.mock.calls.at(-1)?.[0]));
  expect(view.queryByRole("alert")).toBeNull();
  fireEvent.change(view.getAllByLabelText(/Reader name/)[1]!, {
    target: { value: "Archivist" },
  });
  const edited = change.mock.calls.at(-1)?.[0].meeting;
  expect(edited.reader).toEqual(first.meeting.reader);
  expect(edited.speakers[0].reader.resident.name).toBe("Archivist");
  const authored = change.mock.calls.at(-1)?.[0];
  const renamed = ["dock", "archive"];
  view.rerender(entry(authored, renamed));
  expect(view.getByText("Remove missing choice council")).toBeDefined();
  expect(change.mock.calls.at(-1)?.[0]).toBe(authored);
  view.rerender(entry(authored));
  expect(view.queryByText("Remove missing choice council")).toBeNull();
  view.rerender(entry(authored, renamed));
  fireEvent.click(view.getByLabelText(/archive/));
  view.rerender(entry(change.mock.calls.at(-1)?.[0], renamed));
  fireEvent.click(view.getByText("Remove missing choice council"));
  expect(change.mock.calls.at(-1)?.[0].meeting).toEqual({
    ...edited,
    speakers: [{ ...edited.speakers[0], objectives: ["archive"] }],
  });
  fireEvent.click(view.getByText("Return choices to main speaker"));
  expect(change.mock.calls.at(-1)?.[0]).toEqual(first);
});

it.each(["hunting", "gathering"] as const)(
  "adds a private speaker to an authored %s contract without rewriting the task",
  (questType) => {
    Object.assign(vi.spyOn(client, "api" as never), {
      worldMap: { encounterPosts: { useQuery: () => ({}) } },
      profile: { getAllAiNames: { useQuery: () => ({ data: [] }) } },
    });
    vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => (
      <>{children}</>
    ));
    const change = vi.fn();
    const entry = (postDialogue?: PostDialogue) => {
      const quest = trackerQuest(
        "ship",
        [
          {
            id: "board",
            task: "dialog",
            nextObjectiveId: [{ text: "Climb", nextObjectiveId: "deck" }],
          },
          { id: "deck", task: "win_quest" },
        ],
        questType,
        { consecutiveObjectives: true, content: { postDialogue } },
      ) as unknown as ZodQuestFormType;
      return <PostDialogueEditor quest={quest} disabled={false} change={change} />;
    };
    const view = render(entry());
    expect(view.queryByLabelText("Stationary character")).toBeNull();
    fireEvent.click(view.getByText("Add speaker"));
    const scene = change.mock.calls[0]?.[0];
    expect(scene).toEqual({
      topics: [],
      meeting: expect.objectContaining({ reader: expect.anything() }),
    });
    view.rerender(entry(scene));
    fireEvent.change(view.getByLabelText(/Reader name/), {
      target: { value: "Lookout" },
    });
    expect(change.mock.calls.at(-1)?.[0].meeting.reader.resident.name).toBe("Lookout");
    fireEvent.click(view.getByText("Remove speaker"));
    expect(change).toHaveBeenLastCalledWith();
  },
);

it("keeps a stale event placement selectable for removal or relocation", () => {
  const saved = { placementId: "guide", sector: 2, longitude: 0, latitude: 3 };
  const meeting = { ...saved, label: "Read news", prop: "campfire" as const };
  const guide = {
    id: saved.placementId,
    label: "Guide",
    meeting: { ...saved, longitude: 4 },
  };
  const data = [guide];
  Object.assign(vi.spyOn(client, "api" as never), {
    worldMap: { encounterPosts: { useQuery: () => ({}) } },
    overworldAi: { getAllPlacementNames: { useQuery: () => ({ data }) } },
  });
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => <>{children}</>);
  const quest = trackerQuest("event", [{ id: "open", task: "dialog" }], "event", {
    content: { postDialogue: { topics: [], meeting } },
  }) as unknown as ZodQuestFormType;
  const change = vi.fn();
  const entry = () => (
    <PostDialogueEditor quest={quest} disabled={false} change={change} />
  );
  const view = render(entry());
  const select = view.getByLabelText("Stationary character") as HTMLSelectElement;
  expect(select.selectedOptions[0]?.textContent).toBe("Guide (moved)");
  fireEvent.change(select, {
    target: { value: (view.getByText("Guide") as HTMLOptionElement).value },
  });
  expect(change).toHaveBeenCalledWith({
    topics: [],
    meeting: { ...meeting, ...guide.meeting },
  });
  data.pop();
  view.rerender(entry());
  expect(select.selectedOptions[0]?.textContent).toContain("unavailable");
  fireEvent.change(select, { target: { value: "" } });
  expect(change).toHaveBeenLastCalledWith(undefined);
});

it("offers an event's private speaker as an alternative to an existing character", () => {
  Object.assign(vi.spyOn(client, "api" as never), {
    worldMap: { encounterPosts: { useQuery: () => ({}) } },
    overworldAi: { getAllPlacementNames: { useQuery: () => ({ data: [] }) } },
    profile: { getAllAiNames: { useQuery: () => ({ data: [] }) } },
  });
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => <>{children}</>);
  const change = vi.fn();
  const entry = (postDialogue?: PostDialogue) => {
    const quest = trackerQuest(
      "event",
      [
        { id: "open", task: "dialog" },
        { id: "pier", task: "move_to_location", nextObjectiveId: "landing" },
        { id: "landing", task: "dialog" },
      ],
      "event",
      {
        consecutiveObjectives: true,
        content: { postDialogue },
      },
    ) as unknown as ZodQuestFormType;
    return <PostDialogueEditor quest={quest} disabled={false} change={change} />;
  };
  const view = render(entry());
  expect(view.getByLabelText("Stationary character")).toBeTruthy();
  fireEvent.click(view.getByText("Add private speaker"));
  const scene = change.mock.calls[0]?.[0];
  expect(scene.meeting?.reader?.resident.name).toBe("Guide");
  expect(scene.meeting?.placementId).toBeUndefined();
  view.rerender(entry(scene));
  expect(view.queryByLabelText("Stationary character")).toBeNull();
  fireEvent.change(view.getByLabelText(/Reader name/), {
    target: { value: "Sentinel" },
  });
  expect(change.mock.calls.at(-1)?.[0].meeting.reader.resident.name).toBe("Sentinel");
  fireEvent.click(view.getByText("Remove speaker"));
  expect(change).toHaveBeenLastCalledWith();
  view.rerender(entry());
  fireEvent.click(view.getByText("Add local greetings"));
  const local = change.mock.calls.at(-1)?.[0];
  expect(local).toEqual({ topics: [] });
  view.rerender(entry(local));
  expect(view.queryByLabelText("Stationary character")).toBeNull();
  fireEvent.change(view.getByLabelText(/Field reader after arrival/), {
    target: { value: "pier" },
  });
  expect(change.mock.calls.at(-1)?.[0].field.after).toBe("pier");
});

it("can write an optional briefing and ending for fixed solo event battles", () => {
  Object.assign(vi.spyOn(client, "api" as never), {
    worldMap: { encounterPosts: { useQuery: () => ({}) } },
  });
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => <>{children}</>);
  const change = vi.fn();
  const entry = (postDialogue?: PostDialogue) => (
    <PostDialogueEditor
      quest={
        trackerQuest(
          "patrol",
          ["briefing", "ending"].map((id) => ({
            id,
            task: "defeat_opponents",
            completionOutcome: "Win",
            locationType: "specific",
            sectorType: "specific",
          })),
          "event",
          {
            consecutiveObjectives: true,
            content: { postDialogue },
          },
        ) as unknown as ZodQuestFormType
      }
      disabled={false}
      change={change}
    />
  );
  const view = render(entry());
  fireEvent.click(view.getByText("Add conversation"));
  const scene = change.mock.calls[0]?.[0];
  expect(scene.topics[0].objectiveId).toBe("briefing");
  view.rerender(entry(scene));
  fireEvent.change(view.getByLabelText("Spoken line"), { target: { value: "Start." } });
  expect(change.mock.calls.at(-1)?.[0].briefing.line).toBe("Start.");
  fireEvent.click(view.getByText("2 · Topic"));
  fireEvent.change(view.getByLabelText("Spoken line"), { target: { value: "Hello." } });
  expect(change.mock.calls.at(-1)?.[0].topics[1].line).toBe("Hello.");
  fireEvent.click(view.getByText("Ending"));
  fireEvent.change(view.getByLabelText("Spoken line"), { target: { value: "Six." } });
  expect(change.mock.calls.at(-1)?.[0].ending.line).toBe("Six.");
});

it("offers a complete conversation without route controls for event logs", () => {
  Object.assign(vi.spyOn(client, "api" as never), {
    worldMap: { encounterPosts: { useQuery: () => ({}) } },
  });
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => <>{children}</>);
  const quest = trackerQuest(
    "log",
    [{ id: "trade", task: "complete_specific_quest" }],
    "event",
  ) as unknown as ZodQuestFormType;
  const change = vi.fn();
  const view = render(
    <PostDialogueEditor quest={quest} disabled={false} change={change} />,
  );
  expect(view.queryByText("Add local greetings")).toBeNull();
  fireEvent.click(view.getByText("Add conversation"));
  const scene = change.mock.calls[0]?.[0];
  expect(scene.topics[0].objectiveId).toBe("trade");
  expect(scene.ending).toBeDefined();
});

it("offers only local greetings for story quests", () => {
  Object.assign(vi.spyOn(client, "api" as never), {
    worldMap: { encounterPosts: { useQuery: () => ({}) } },
  });
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => <>{children}</>);
  const quest = trackerQuest("lead", [{ id: "open", task: "dialog" }], "story", {
    consecutiveObjectives: true,
  }) as unknown as ZodQuestFormType;
  const change = vi.fn();
  const view = render(
    <PostDialogueEditor quest={quest} disabled={false} change={change} />,
  );
  expect(view.queryByText("Add conversation")).toBeNull();
  fireEvent.click(view.getByText("Add local greetings"));
  expect(change).toHaveBeenCalledWith({ topics: [] });
});

it("can remove an event reader after switching to a story without losing greetings", () => {
  Object.assign(vi.spyOn(client, "api" as never), {
    worldMap: { encounterPosts: { useQuery: () => ({}) } },
    profile: { getAllAiNames: { useQuery: () => ({ data: [] }) } },
  });
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => <>{children}</>);
  const topics = [
    {
      objectiveId: "open",
      greetings: [{ villageId: "v", anchor: "hall", line: "Take this." }],
    },
  ];
  const scene = { topics, field: { after: "pier", resident: dutyOfficer } };
  const change = vi.fn();
  const entry = (type: "event" | "story", postDialogue: PostDialogue) => (
    <PostDialogueEditor
      quest={
        trackerQuest(
          "paper",
          [
            { id: "open", task: "dialog" },
            { id: "pier", task: "move_to_location", nextObjectiveId: "landing" },
            { id: "landing", task: "dialog" },
          ],
          type,
          { consecutiveObjectives: true, content: { postDialogue } },
        ) as unknown as ZodQuestFormType
      }
      disabled={false}
      change={change}
    />
  );
  const view = render(entry("event", scene));
  expect(view.queryByRole("alert")).toBeNull();
  view.rerender(entry("story", scene));
  expect(view.getByRole("alert").textContent).toContain("arrivals");
  fireEvent.click(view.getByRole("button", { name: /Remove field reader/ }));
  const saved = change.mock.calls[0]?.[0];
  expect(saved.field).toBeUndefined();
  expect(saved.topics).toEqual(topics);
  view.rerender(entry("story", saved));
  expect(view.queryByRole("alert")).toBeNull();
  expect(view.queryByLabelText(/Field reader after arrival/)).toBeNull();
});

it("preserves the examiner when editing a home greeting and can retarget, edit and remove the reader", () => {
  const resident = {
    ...dutyOfficer,
    name: "Masked proctor",
    npcPortrait: "https://utfs.io/f/061acfd1-d3c6-4cf7-b055-46483e03b4c4-9b12xj.png",
  };
  const village = {
    id: "v",
    type: "VILLAGE",
    name: "Shirohana",
    sector: 1,
    anchors: [{ key: "hall", x: 1, y: 1, post: { side: 1, resident: dutyOfficer } }],
  };
  Object.assign(vi.spyOn(client, "api" as never), {
    worldMap: {
      encounterPosts: { useQuery: () => ({ data: { villages: [village] } }) },
    },
    profile: {
      getAllAiNames: {
        useQuery: () => ({
          data: [{ username: "Proctor", avatar: resident.npcPortrait }],
        }),
      },
    },
  });
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => <>{children}</>);
  const initial = {
    field: { after: "wake", resident },
    topics: [
      {
        objectiveId: "open",
        greetings: [{ villageId: "v", anchor: "hall", line: "Take this." }],
      },
      {
        objectiveId: "note",
        greetings: [{ villageId: "v", anchor: "hall", line: "Come back." }],
      },
    ],
  };
  let last: PostDialogue | undefined;
  function Editor() {
    const [scene, setScene] = useState<PostDialogue | undefined>(initial);
    const quest = trackerQuest(
      "paper",
      [
        {
          id: "open",
          task: "dialog",
          nextObjectiveId: [{ text: "Sit the exam", nextObjectiveId: "wake" }],
        },
        { id: "wake", task: "move_to_location", nextObjectiveId: "question" },
        {
          id: "question",
          task: "dialog",
          nextObjectiveId: [{ text: "Go back", nextObjectiveId: "home" }],
        },
        { id: "home", task: "move_to_location", nextObjectiveId: "note" },
        {
          id: "note",
          task: "dialog",
          nextObjectiveId: [{ text: "Fight", nextObjectiveId: "duel" }],
        },
        {
          id: "duel",
          task: "defeat_opponents",
          completionOutcome: "Win",
          nextObjectiveId: "ending",
        },
        { id: "ending", task: "dialog" },
      ],
      "starter",
      { consecutiveObjectives: true, content: { postDialogue: scene } },
    ) as unknown as ZodQuestFormType;
    return (
      <PostDialogueEditor
        quest={quest}
        disabled={false}
        change={(next) => {
          last = next;
          setScene(next);
        }}
      />
    );
  }
  const view = render(<Editor />);
  const input = (name: RegExp, value: string) =>
    fireEvent.change(view.getByLabelText(name), { target: { value } });
  input(/Greeting in Shirohana/, "Read");
  expect(view.getByDisplayValue("Read")).toBeTruthy();
  input(/Greeting in Shirohana/, "Read this.");
  expect(last?.field).toEqual(initial.field);
  const saved = last?.topics;
  expect(saved?.[0]).toMatchObject({
    objectiveId: "open",
    greetings: [{ line: "Read this." }],
  });
  expect(saved?.[1]).toEqual(initial.topics[1]);
  input(/Field reader after arrival/, "home");
  input(/Reader name/, "Captain");
  input(/Reader role/, "Proctor");
  input(/Reader greeting/, "Welcome back.");
  expect(last?.field).toEqual({
    after: "home",
    resident: {
      ...resident,
      name: "Captain",
      role: "Proctor",
      greeting: "Welcome back.",
    },
  });
  fireEvent.click(view.getByLabelText("Use AI outfit"));
  expect(last?.field?.resident.npcPortrait).toBeUndefined();
  expect(last?.field?.resident.clothing).toEqual(resident.clothing);
  input(/Field reader after arrival/, "");
  expect(last?.field).toBeUndefined();
  expect(last?.topics).toEqual(saved);
  expect(view.queryByLabelText(/Reader name/)).toBeNull();
  input(/Field reader after arrival/, "wake");
  expect(last?.field?.after).toBe("wake");
  input(/Add another arrival/, "home");
  expect(last?.field?.after).toEqual(["wake", "home"]);
  input(/Add another arrival/, "duel");
  expect(last?.field?.after).toEqual(["wake", "home", "duel"]);
  expect(view.queryByLabelText(/Add another arrival/)).toBeNull();
  fireEvent.change(view.getAllByLabelText(/Reader stop/).at(-1)!, {
    target: { value: "" },
  });
  input(/Reader name/, "Guide");
  input(/Reader stop/, "");
  expect(last?.field?.after).toBe("wake");
  expect(last?.field?.resident.name).toBe("Guide");
  expect(last?.topics).toEqual(saved);

  expect(view.getByText("Shirohana · ✓ Ready")).toBeTruthy();
  input(/Resident post/, "");
  expect(last?.topics).toEqual(initial.topics.slice(1));
  expect(view.getByRole("alert").textContent).toContain("opening dialogue");
  expect(view.queryByText(/✓ Ready/)).toBeNull();
  input(/Field reader after arrival/, "");
  expect(view.queryByRole("alert")).toBeNull();
  expect(view.getByText("Shirohana · ✓ Ready")).toBeTruthy();
});
