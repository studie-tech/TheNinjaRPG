import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { useForm } from "react-hook-form";
import * as client from "@/app/_trpc/client";
import * as sheet from "@/components/ui/sheet";
import { BloodlineHelper, ItemHelper, QuestHelper } from "@/layout/ContentHelp";
import type { ZodItemInput, ZodItemType } from "@/validators/combat";
import { mockUserContextValue } from "../setup/userContext";

beforeEach(() => {
  mockUserContextValue({
    data: { role: "CONTENT-ADMIN" },
  } as never);
  vi.spyOn(sheet, "Sheet").mockImplementation((({
    open,
    onOpenChange,
    children,
  }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    children: ReactNode;
  }) => (
    <div data-testid="sheet" data-open={open}>
      <button type="button" onClick={() => onOpenChange(true)}>
        open
      </button>
      <button type="button" onClick={() => onOpenChange(false)}>
        close
      </button>
      {children}
    </div>
  )) as never);
  vi.spyOn(sheet, "SheetTrigger").mockImplementation((() => null) as never);
  vi.spyOn(sheet, "SheetContent").mockImplementation((({
    children,
    onEscapeKeyDown,
    onInteractOutside,
  }: {
    children: ReactNode;
    onEscapeKeyDown?: unknown;
    onInteractOutside?: unknown;
  }) => (
    <div
      data-testid="content"
      data-blocks-escape={onEscapeKeyDown !== undefined}
      data-blocks-outside={onInteractOutside !== undefined}
    >
      {children}
    </div>
  )) as never);
  vi.spyOn(sheet, "SheetHeader").mockImplementation((() => null) as never);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("content helper sheet", () => {
  const helper = <BloodlineHelper bloodline={{ name: "Sharingan", rank: "A" }} />;

  it("matches the live material flags and warns about dormant recipes", () => {
    Object.assign(vi.spyOn(client, "api" as never), {
      item: { getItemRelations: { useQuery: () => ({ data: undefined }) } },
    });
    const { result } = renderHook(() =>
      useForm<ZodItemInput, unknown, ZodItemType>({
        defaultValues: {
          name: "Fang",
          inShop: true,
          canBeCrafted: false,
          craftingRequirements: [{ ids: ["ore"], number: 2 }],
        },
      }),
    );
    const view = render(<ItemHelper control={result.current.control} />);
    fireEvent.click(view.getByText("open"));
    expect(view.getByText(/Crafting is off/)).toBeTruthy();
    expect(view.queryByText("Field materials")).toBeNull();
    act(() => result.current.setValue("canBeGathered", true));
    expect(view.getByText(/World source/)).toBeTruthy();
    expect(view.getByText(/even when hidden/)).toBeTruthy();
    expect(view.queryByText(/hunting habitat/)).toBeNull();
    expect(view.queryByText(/also obtainable/)).toBeNull();
    act(() => {
      result.current.setValue("canBeGathered", false);
      result.current.setValue("canBeHunted", true);
      result.current.setValue("canBeCrafted", true);
    });
    expect(view.getByText(/hunting habitat/)).toBeTruthy();
    expect(view.queryByText(/World source/)).toBeNull();
    expect(view.queryByText("Saved ingredients")).toBeNull();
    expect(view.getByText(/obtain every ingredient before publishing/)).toBeTruthy();
    act(() =>
      result.current.setValue("craftingRequirements", [{ ids: [], number: 1 }]),
    );
    expect(view.getByText(/Add at least one ingredient/)).toBeTruthy();
    act(() => result.current.reset());
    expect(view.queryByText("Ingredient sources")).toBeNull();
    expect(view.queryByText("Field materials")).toBeNull();
    expect(view.getByText("Saved ingredients")).toBeTruthy();
  });

  it("explains how field work and companion payouts differ", () => {
    const view = render(<QuestHelper quest={{ questType: "gathering" }} />);
    fireEvent.click(view.getByText("open"));
    expect(view.getByText(/every Gathering material/)).toBeTruthy();
    expect(view.getByText(/Preferred ground/)).toBeTruthy();
    expect(view.getByText(/Companions skip objective rewards/)).toBeTruthy();
    view.rerender(<QuestHelper quest={{ questType: "hunting" }} />);
    expect(view.getByText(/every Hunting material/)).toBeTruthy();
    expect(view.getByText(/ordinary wildlife in hunting habitats/)).toBeTruthy();
    expect(view.getByText(/Companions skip battles and choices/)).toBeTruthy();
  });

  it("starts closed and opens on request", () => {
    const view = render(helper);
    expect(view.getByTestId("sheet").dataset.open).toBe("false");
    fireEvent.click(view.getByText("open"));
    expect(view.getByTestId("sheet").dataset.open).toBe("true");
    expect(view.getByText("Bloodline: Sharingan")).toBeTruthy();
    fireEvent.click(view.getByText("close"));
    expect(view.getByTestId("sheet").dataset.open).toBe("false");
  });

  it("leaves Esc and outside clicks to dismiss the sheet", () => {
    const content = render(helper).getByTestId("content");
    expect(content.dataset.blocksEscape).toBe("false");
    expect(content.dataset.blocksOutside).toBe("false");
  });
});
