import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import { TUTORIAL_GENIN_EXAM_QUEST_ID } from "@/drizzle/constants";
import * as Image from "@/layout/Image";
import { ExamVillageButton, VillageChooser } from "@/layout/VillageChooser";
import { GENIN_QUEST_OBJECTIVES } from "@/libs/tutorial";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";

const village = (
  name: string,
  flags: { isFull?: boolean; needsShinobi?: boolean },
) => ({
  name,
  villageGraphic: null as string | null,
  hexColor: "#fff",
  isFull: false,
  needsShinobi: false,
  ...flags,
});
const villages = [village("Akikaze", {}), village("Hyorin", { needsShinobi: true })];
let query: {
  data: ReturnType<typeof village>[] | undefined;
  isPending: boolean;
  refetch: () => Promise<unknown>;
};
let refetch: ReturnType<typeof vi.fn>;
let queryOptions: unknown;

beforeEach(() => {
  installBrowserGlobals();
  refetch = vi.fn(async () => undefined);
  query = { data: undefined, isPending: true, refetch };
  Object.assign(vi.spyOn(client, "api" as never), {
    village: {
      getVillageChoices: {
        useQuery: (_input: unknown, options: unknown) => {
          queryOptions = options;
          return query;
        },
      },
    },
  });
  vi.spyOn(Image, "default").mockImplementation(({ alt, src }) => (
    <img alt={alt} src={String(src)} />
  ));
});

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

const chooser = (
  onChoose: React.ComponentProps<typeof VillageChooser>["onChoose"] = () => undefined,
  names = villages.map((entry) => entry.name),
) => (
  <VillageChooser
    options={names.map((text) => ({ text }))}
    isPending={false}
    onChoose={onChoose}
    onHide={() => undefined}
  />
);

it("moves focus from the dismiss button to the first village once the cards load", async () => {
  const view = render(chooser());
  await act(flushRadixFocus);
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "Not yet, let me look around" }),
  );

  query = { data: villages, isPending: false, refetch };
  view.rerender(chooser());
  await act(flushRadixFocus);
  expect(document.activeElement?.id).toBe("tutorial-village-choice-akikaze");
});

it("opens on the first village when the cards are already loaded", async () => {
  query = { data: villages, isPending: false, refetch };
  render(chooser());
  await act(flushRadixFocus);
  expect(document.activeElement?.id).toBe("tutorial-village-choice-akikaze");
});

it("leaves out full villages, names them and tags the quietest", async () => {
  query = {
    data: [
      village("Akikaze", { isFull: true }),
      village("Hyorin", { isFull: true }),
      village("Akasumi", { needsShinobi: true }),
      village("Tsukimori", {}),
    ],
    isPending: false,
    refetch,
  };
  render(chooser(undefined, ["Akikaze", "Hyorin", "Akasumi", "Tsukimori"]));
  await act(flushRadixFocus);
  expect(document.getElementById("tutorial-village-choice-akikaze")).toBeNull();
  expect(document.getElementById("tutorial-village-choice-hyorin")).toBeNull();
  expect(document.activeElement?.id).toBe("tutorial-village-choice-akasumi");
  expect(
    screen.getByText(/Akikaze and Hyorin aren't taking new Genin right now/),
  ).toBeTruthy();
  expect(screen.getAllByText("Needs shinobi")).toHaveLength(1);
});

it("returns to the choice and reloads the villages when joining is refused", async () => {
  query = { data: villages, isPending: false, refetch };
  render(chooser((_option, onRejected) => onRejected()));
  await act(flushRadixFocus);
  fireEvent.click(screen.getByText("Akikaze"));
  fireEvent.click(screen.getByRole("button", { name: "Join Akikaze" }));
  expect(screen.queryByRole("button", { name: "Join Akikaze" })).toBeNull();
  expect(refetch).toHaveBeenCalledTimes(1);
});

it("reads the villages on a request of their own, unbatched", () => {
  render(chooser());
  expect(queryOptions).toEqual(
    expect.objectContaining({ trpc: { context: { skipBatch: true } } }),
  );
});

it("offers Join only once a village is picked, and a new tap changes the pick", async () => {
  query = { data: villages, isPending: false, refetch };
  const onChoose = vi.fn();
  render(chooser(onChoose));
  await act(flushRadixFocus);
  expect(document.getElementById("tutorial-village-confirm")).toBeNull();
  expect(screen.getByText(/Select a village to see the Join button/)).toBeTruthy();

  fireEvent.click(screen.getByText("Akikaze"));
  expect(screen.getByRole("button", { name: "Join Akikaze" })).toBeTruthy();
  expect(
    screen.getByText(/Once you confirm, you can’t change your choice during the exam/),
  ).toBeTruthy();

  fireEvent.click(screen.getByText("Hyorin"));
  expect(screen.queryByRole("button", { name: "Join Akikaze" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Join Hyorin" }));
  expect(onChoose).toHaveBeenCalledWith({ text: "Hyorin" }, expect.any(Function));
});

it("leaves the choice to the player: no village is picked when the cards load", async () => {
  query = { data: villages, isPending: false, refetch };
  render(chooser());
  await act(flushRadixFocus);
  expect(screen.getAllByRole("button", { pressed: false })).toHaveLength(2);
  expect(screen.queryAllByRole("button", { pressed: true })).toHaveLength(0);
  expect(document.getElementById("tutorial-village-confirm")).toBeNull();
});

it("draws each village's art from a card-sized rendition", async () => {
  query = {
    data: [{ ...village("Akikaze", {}), villageGraphic: "https://utfs.io/f/aki.webp" }],
    isPending: false,
    refetch,
  };
  render(chooser(undefined, ["Akikaze"]));
  expect(screen.getByAltText("Akikaze").getAttribute("src")).toBe(
    "https://uploadthing.b-cdn.net/f/aki.webp?width=512",
  );
});

it("takes the logbook through confirmation and keeps a refused branch open", async () => {
  query = { data: villages, isPending: false, refetch };
  const checkRewards = vi.fn(
    (
      _input: unknown,
      callbacks?: { onSuccess: (data: { success: boolean }) => void },
    ) => callbacks?.onSuccess({ success: false }),
  );
  const nextObjectiveId = GENIN_QUEST_OBJECTIVES.join[0];
  render(
    <ExamVillageButton
      options={[{ text: "Akikaze", nextObjectiveId }]}
      isPending={false}
      checkRewards={checkRewards as never}
    />,
  );
  const open = () =>
    fireEvent.click(screen.getByRole("button", { name: "Choose my village" }));
  open();
  await act(flushRadixFocus);
  fireEvent.click(screen.getByText("Akikaze"));
  fireEvent.click(screen.getByRole("button", { name: "Not yet, let me look around" }));
  open();
  expect(screen.queryByRole("button", { name: "Join Akikaze" })).toBeNull();
  fireEvent.click(screen.getByText("Akikaze"));
  expect(checkRewards).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Join Akikaze" }));
  expect(checkRewards).toHaveBeenCalledWith(
    { questId: TUTORIAL_GENIN_EXAM_QUEST_ID, nextObjectiveId },
    expect.anything(),
  );
  expect(refetch).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("button", { name: "Join Akikaze" })).toBeNull();
});
