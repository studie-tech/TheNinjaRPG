import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import * as useSize from "@radix-ui/react-use-size";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createRef } from "react";
import * as client from "@/app/_trpc/client";
import JutsuFiltering, { getFilter, useFiltering } from "@/layout/JutsuFiltering";
import { JutsuFilterWindow } from "@/layout/jutsus/JutsuFilterWindow";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";
import { mockUserContextValue } from "../setup/userContext";

let state: ReturnType<typeof useFiltering>;

const Window = (props: Partial<Parameters<typeof JutsuFilterWindow>[0]>) => {
  state = useFiltering();
  return (
    <JutsuFilterWindow
      state={state}
      group={null}
      onGroup={vi.fn()}
      jutsus={undefined}
      onClear={vi.fn()}
      shownCount={3}
      hasMore={false}
      hasEquippedMatch={false}
      onClose={vi.fn()}
      returnFocusRef={createRef()}
      {...props}
    />
  );
};

const Popover = () => {
  state = useFiltering();
  return <JutsuFiltering state={state} />;
};

const press = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole("button", { name }));
const field = (name: string) => screen.getByRole("combobox", { name });
/** Picks an option of a multi-select and closes its list again. */
const pick = (name: string, option: string) => {
  const label = field(name);
  fireEvent.click(label);
  fireEvent.click(screen.getByRole("option", { name: option }));
  fireEvent.click(label);
};

beforeEach(() => {
  installBrowserGlobals({ resizeObserver: true, scrollIntoView: true });
  const options = { useQuery: () => ({ data: [] }) };
  Object.assign(vi.spyOn(client, "api" as never), {
    bloodline: { getAllNames: options },
    misc: { getAllGameAssetNames: options },
    village: { getAllNames: options },
    data: { getReferralSources: options, getVisitorUtmSources: options },
  });
  vi.spyOn(useSize, "useSize").mockReturnValue({ width: 0, height: 0 });
  mockUserContextValue({ data: { role: "USER" } });
});

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

describe("exclusions", () => {
  it("apply when picked and stay when the fold closes over the picker", () => {
    render(<Window />);
    press("More filters");
    press("+ Add Exclusion");
    pick("Exclude Items", "BLOODLINE");
    expect(getFilter(state)).toEqual({ excludedJutsuTypes: ["BLOODLINE"] });
    press(/^More filters/);
    expect(getFilter(state)).toEqual({ excludedJutsuTypes: ["BLOODLINE"] });
    press(/^More filters/);
    expect(screen.getByText("Excluded Jutsu Types:")).toBeTruthy();
    expect(screen.getByText("BLOODLINE")).toBeTruthy();
  });

  it("add to those of the category and are named once while they are picked", () => {
    render(<Popover />);
    press("Filter");
    press("+ Add Exclusion");
    pick("Exclude Items", "BLOODLINE");
    pick("Exclude Items", "EVENT");
    expect(getFilter(state)).toEqual({ excludedJutsuTypes: ["BLOODLINE", "EVENT"] });
    expect(screen.queryByText("Excluded Jutsu Types:")).toBeNull();
    press("Remove EVENT");
    press("Done");
    expect(getFilter(state)).toEqual({ excludedJutsuTypes: ["BLOODLINE"] });
    expect(screen.getByText("Excluded Jutsu Types:")).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Exclude Items" })).toBeNull();
    press("Remove BLOODLINE");
    expect(getFilter(state)).toEqual({});
  });
});

it("names every field after its label", () => {
  render(<Popover />);
  press("Filter");
  press("+ Add Exclusion");
  for (const name of ["Classification", "Elements", "Pick Category", "Exclude Items"])
    expect(field(name)).toBeTruthy();
});

describe("the number beside More filters", () => {
  it("counts what is set in the fold, whatever is chosen above it", () => {
    render(<Window />);
    press("Fire");
    press("Water");
    press("Ninjutsu");
    expect(screen.getByRole("button", { name: "More filters" })).toBeTruthy();
    press("More filters");
    pick("Effects", "damage");
    expect(screen.getByRole("button", { name: /^More filters ?1$/ })).toBeTruthy();
    press("+ Add Exclusion");
    pick("Exclude Items", "BLOODLINE");
    expect(screen.getByRole("button", { name: /^More filters ?2$/ })).toBeTruthy();
  });
});

it.each([
  ["Show 3 jutsu", {}],
  ["Show 3+ jutsu", { hasMore: true }],
  ["Show jutsu", { shownCount: 0, hasMore: true }],
  ["All are equipped", { shownCount: 0, hasEquippedMatch: true }],
  ["No jutsu match", { shownCount: 0 }],
])("says %s at the foot", (text, props) => {
  render(<Window {...props} />);
  expect(within(screen.getByRole("dialog")).getByText(text)).toBeTruthy();
});
