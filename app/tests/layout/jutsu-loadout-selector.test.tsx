import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import * as jutsuCacheUpdate from "@/hooks/useJutsuCacheUpdate";
import * as cacheUpdate from "@/hooks/useQueryCacheUpdate";
import JutsuLoadoutSelector from "@/layout/JutsuLoadoutSelector";
import * as LoadoutSelector from "@/layout/LoadoutSelector";
import * as toast from "@/libs/toast";
import * as userContext from "@/utils/UserContext";

const snapshot = { revision: 1, jutsus: new Map() };
/** The options the selector gives its select mutation. */
let select: {
  networkMode?: string;
  onSuccess: (data: unknown, input: unknown, snapshot: unknown) => Promise<unknown>;
};
let rename: { networkMode?: string };
/** The selection's patch of the loaded jutsu lists. */
let updateLoadoutJutsus: ReturnType<typeof vi.fn>;

beforeEach(() => {
  Object.assign(vi.spyOn(client, "api" as never), {
    jutsu: {
      getLoadouts: {
        useQuery: () => ({ data: [] }),
        _def: () => ({ path: ["jutsu", "getLoadouts"] }),
      },
      selectJutsuLoadout: {
        useMutation: (options: typeof select) => {
          select = options;
          return {};
        },
      },
      renameLoadout: {
        useMutation: (options: typeof rename) => {
          rename = options;
          return {};
        },
      },
    },
  });
  vi.spyOn(userContext, "useUserDataSelector").mockReturnValue({
    data: 3,
    prepareUserUpdate: () => 1,
    updateUser: async () => undefined,
  } as never);
  vi.spyOn(cacheUpdate, "useQueryCacheUpdate").mockReturnValue({
    prepareUpdate: vi.fn(),
    updateCache: vi.fn(),
  } as never);
  updateLoadoutJutsus = vi.fn(async () => []);
  vi.spyOn(jutsuCacheUpdate, "useLoadoutJutsusCacheUpdate").mockReturnValue({
    prepareLoadoutJutsusUpdate: () => new Map(),
    updateLoadoutJutsus,
  } as never);
  vi.spyOn(LoadoutSelector, "default").mockImplementation((() => null) as never);
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("finishes a selection only once the view has reloaded what the loadout equips", async () => {
  let reloaded: () => void = () => undefined;
  const onSelected = vi.fn(() => new Promise<void>((done) => (reloaded = done)));
  render(<JutsuLoadoutSelector onSelected={onSelected} />);
  let isFinished = false;
  const selected = select
    .onSuccess({ success: true, message: "Loadout selected" }, { id: "b" }, snapshot)
    .then(() => {
      isFinished = true;
    });
  await new Promise((done) => setTimeout(done, 0));
  expect(onSelected).toHaveBeenCalledTimes(1);
  expect(isFinished).toBe(false);
  reloaded();
  await selected;
  expect(isFinished).toBe(true);
});

it("patches the loaded jutsu lists with the equipment the selection confirmed", async () => {
  render(<JutsuLoadoutSelector />);
  await select.onSuccess(
    {
      success: true,
      message: "Loadout selected",
      userPatch: { jutsus: [{ jutsuId: "a" }, { jutsuId: "c" }] },
    },
    { id: "b" },
    snapshot,
  );
  expect(updateLoadoutJutsus).toHaveBeenCalledWith(["a", "c"], snapshot.jutsus);
});

it("does not hold a selection or a name back until the connection returns", () => {
  render(<JutsuLoadoutSelector />);
  expect([select.networkMode, rename.networkMode]).toEqual(["always", "always"]);
});
