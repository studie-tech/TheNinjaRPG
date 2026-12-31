import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import * as useSize from "@radix-ui/react-use-size";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { PortalContainerContext } from "@/components/ui/portal-container";
import JutsuFiltering, { getFilter, useFiltering } from "@/layout/JutsuFiltering";
import { JutsuFilterPopover } from "@/layout/jutsus/JutsuFilterPopover";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
  swapProperty,
} from "../setup/browserGlobals";
import {
  pointAtOnce,
  pressAtOnce,
  stopClocks,
  waitOutSecondPress,
} from "../setup/secondPress";
import { readSource } from "../setup/sourceSlice";
import { mockUserContextValue } from "../setup/userContext";

let state: ReturnType<typeof useFiltering>;

const Unfolded = (props: Partial<Parameters<typeof JutsuFilterPopover>[0]>) => {
  state = useFiltering();
  return (
    <Popover defaultOpen modal>
      <PopoverTrigger>Tool</PopoverTrigger>
      <JutsuFilterPopover
        state={state}
        group={null}
        onGroup={vi.fn()}
        jutsus={undefined}
        onClear={vi.fn()}
        shownCount={3}
        hasMore={false}
        hasEquippedMatch={false}
        {...props}
      />
    </Popover>
  );
};

const Fields = () => {
  state = useFiltering();
  return <JutsuFiltering state={state} />;
};

/** Shows the filter to a player who looks at it before the first press. */
const unfold = (filter: React.ReactElement) => {
  render(filter);
  waitOutSecondPress();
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
    unfold(<Unfolded />);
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
    render(<Fields />);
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
  render(<Fields />);
  press("Filter");
  press("+ Add Exclusion");
  for (const name of ["Classification", "Elements", "Pick Category", "Exclude Items"])
    expect(field(name)).toBeTruthy();
});

describe("the number beside More filters", () => {
  it("counts what is set in the fold, whatever is chosen above it", () => {
    unfold(<Unfolded />);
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
  unfold(<Unfolded {...props} />);
  expect(within(screen.getByRole("dialog")).getByText(text)).toBeTruthy();
});

describe("a double click on the tool", () => {
  it("neither chooses something nor closes the filter again", async () => {
    stopClocks();
    const onGroup = vi.fn();
    render(<Unfolded onGroup={onGroup} />);
    await act(() => flushRadixFocus());
    pressAtOnce(screen.getByRole("button", { name: "Damage" }));
    pointAtOnce(document.body);
    expect(onGroup).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog", { name: "Filter" })).not.toBeNull();
    waitOutSecondPress();
    pressAtOnce(screen.getByRole("button", { name: "Damage" }));
    expect(onGroup).toHaveBeenCalledTimes(1);
    pointAtOnce(document.body);
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Filter" }) === null).toBe(true),
    );
  });
});

describe("the room it takes", () => {
  /** An element's place in the window, as a browser would tell it. */
  const standAt = (element: Element, top: number, bottom: number) => {
    const rect = { x: 0, y: top, left: 0, top, right: 390, bottom, width: 390 };
    element.getBoundingClientRect = () =>
      ({ ...rect, height: bottom - top }) as DOMRect;
    swapProperty(element, "clientWidth", 390);
    swapProperty(element, "clientHeight", bottom - top);
  };
  let restores: (() => void)[];
  beforeEach(() => {
    restores = [
      swapProperty(document.documentElement, "clientWidth", 390),
      swapProperty(document.documentElement, "clientHeight", 844),
    ];
  });
  afterEach(() => {
    for (const restore of restores) restore();
  });

  it.each([
    ["the window", false, 844],
    ["the layer it is drawn in", true, 784 - 57],
  ])("ends inside %s", async (_name, hasLayer, room) => {
    const layer = document.createElement("div");
    layer.className = "sector-screen-layer";
    document.body.append(layer);
    standAt(layer, 57, 784);
    try {
      render(
        <PortalContainerContext value={hasLayer ? layer : null}>
          <Unfolded />
        </PortalContainerContext>,
      );
      const filter = screen.getByRole("dialog", { name: "Filter" });
      expect(layer.contains(filter)).toBe(hasLayer);
      // Some 8px stay free at both ends.
      await waitFor(() =>
        expect(
          filter.parentElement!.style.getPropertyValue(
            "--radix-popper-available-height",
          ),
        ).toBe(`${room - 16}px`),
      );
      // The limit of the layer's dialogs would take the place of its own.
      const limited =
        /(\.sector-screen-layer\s+\[role="dialog"\][^{]*),\s*\.sector-screen-layer/.exec(
          readSource("styles/layout-sector.css"),
        )![1]!;
      expect(filter.matches(limited)).toBe(false);
      const dialog = document.createElement("div");
      dialog.setAttribute("role", "dialog");
      layer.append(dialog);
      expect(dialog.matches(limited)).toBe(true);
    } finally {
      layer.remove();
    }
  });
});
