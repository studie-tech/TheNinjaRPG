import { afterEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { useState } from "react";
import * as client from "@/app/_trpc/client";
import * as modelHooks from "@/hooks/characterModels";
import * as ContentBox from "@/layout/ContentBox";
import SectorPreview, * as preview from "@/layout/SectorPreview";
import { dutyOfficer } from "@/libs/quest/villageCast";
import * as telemetry from "@/libs/rendering/telemetry";
import * as terrain from "@/libs/rendering/world3d/sectorPreview";
import { packSectorMap } from "@/libs/sector-map/packing";
import { VillageEncounterEditor } from "@/screens/manual/quest/edit/VillageEncounterEditor";
import type { VillageEncounter } from "@/validators/encounter";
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
    sector: map.sector,
    decorationAssets: new Map(),
    terrainRegistry: new Map(),
  };
  const view = render(<SectorPreview {...props} />);
  await view.findByText("Error loading the game renderer.");
  expect(view.queryByRole("status")).toBeNull();

  fireEvent.click(view.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(view.queryByRole("status")).toBeNull());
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

it("rehearses a close-up only for the selected reply at a resident's post", async () => {
  const post = { side: 1, resident: dutyOfficer, prop: "crates" as const };
  const map = sectorMap(3, 3, undefined, {
    anchors: [{ key: "gate", x: 1, y: 1, post }],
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
  fireEvent.click(view.getByText("1 · gate"));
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
