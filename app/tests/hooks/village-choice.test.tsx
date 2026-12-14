import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { renderHook } from "@testing-library/react";
import ReactDOM from "react-dom";
import * as client from "@/app/_trpc/client";
import { usePreloadedVillageChoices } from "@/hooks/villageChoice";

const choices = [
  { name: "Akikaze", villageGraphic: "https://utfs.io/f/aki.webp" },
  { name: "Hyorin", villageGraphic: null },
];
let enabledWith: boolean[];
let preload: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  enabledWith = [];
  Object.assign(vi.spyOn(client, "api" as never), {
    village: {
      getVillageChoices: {
        useQuery: (_input: unknown, options: { enabled: boolean }) => {
          enabledWith.push(options.enabled);
          return { data: options.enabled ? choices : undefined };
        },
      },
    },
  });
  preload = vi.spyOn(ReactDOM, "preload").mockImplementation(() => undefined);
});

afterEach(() => vi.restoreAllMocks());

it("loads the villages and their card art while the choice is ahead", () => {
  renderHook(() => usePreloadedVillageChoices(true));
  expect(enabledWith).toEqual([true]);
  expect(preload).toHaveBeenCalledTimes(1);
  expect(preload).toHaveBeenCalledWith(
    "https://uploadthing.b-cdn.net/f/aki.webp?width=512",
    { as: "image" },
  );
});

it("reads nothing on other lessons", () => {
  renderHook(() => usePreloadedVillageChoices(false));
  expect(enabledWith).toEqual([false]);
  expect(preload).not.toHaveBeenCalled();
});
