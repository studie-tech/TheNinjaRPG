import { afterEach, beforeEach, describe, expect, it, mock, vi } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import type React from "react";
import * as gameScene from "@/hooks/game-scene";
import * as media from "@/hooks/useMediaQuery";
import { BloodrightPicture } from "@/layout/BloodrightPicture";
import type { ZodAllTags } from "@/validators/combat";
import { AfterburnTag, DamageTag } from "@/validators/combat";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";

const damage = DamageTag.parse({ power: 40 });
const afterburn = AfterburnTag.parse({ power: 35, calculation: "percentage" });

type Props = React.ComponentProps<typeof BloodrightPicture>;
const option = (index: number, tag: ZodAllTags) =>
  ({
    id: `option-${index}`,
    name: `Option ${index}`,
    description: "",
    jutsuId: tag.type,
    seichiSilverCost: 20,
    changes: [{ tagIndex: 0, tag, field: "power", mode: "FLAT", value: 5 }],
    jutsu: {
      id: tag.type,
      name: `Jutsu of ${tag.type}`,
      image: "/jutsu.webp",
      effects: [tag],
    },
  }) as unknown as Props["options"][number];
const options = Array.from({ length: 8 }, (_, index) =>
  option(index, index % 2 ? afterburn : damage),
);

const setActive = mock((_ids: readonly string[]) => {});
const setPreview = mock((_id: string | null) => {});
const show = (props: Partial<Props> = {}) => {
  const onActivate = mock((_id: string) => {});
  const onRefund = mock((_id: string) => {});
  const picture = (activeIds: string[]) => (
    <BloodrightPicture
      bloodline={{ id: "bloodline", name: "Taiyo Kami", image: "/bloodline.webp" }}
      options={options}
      silver={100}
      isMutating={false}
      onActivate={onActivate}
      onRefund={onRefund}
      {...props}
      activeIds={activeIds}
    />
  );
  const view = render(picture(props.activeIds ?? []));
  return {
    ...view,
    onActivate,
    onRefund,
    updateActive: (ids: string[]) => view.rerender(picture(ids)),
  };
};

describe("Bloodright picture", () => {
  beforeEach(() => {
    installBrowserGlobals({ resizeObserver: true });
    vi.spyOn(gameScene, "useGameScene").mockReturnValue({
      scene: { current: { dispose: () => {}, setActive, setPreview } },
      isReady: true,
      error: false,
    } as unknown as ReturnType<typeof gameScene.useGameScene>);
  });
  afterEach(() => {
    cleanup();
    setActive.mockClear();
    setPreview.mockClear();
    vi.restoreAllMocks();
    restoreBrowserGlobals();
  });

  it("invites a first pick, then shows an option's gain before it can be activated", () => {
    const view = show();
    expect(view.getByText("PICK ANY 5")).toBeTruthy();
    expect(view.queryByText(/^Activate/)).toBeNull();
    fireEvent.click(view.getByRole("button", { name: /^Option 1,/ }));
    expect(view.getByRole("heading", { name: "Option 1" })).toBeTruthy();
    expect(view.getByText("+5%")).toBeTruthy();
    expect(view.onActivate).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("button", { name: "Activate for 20 Silver" }));
    expect(view.onActivate).toHaveBeenCalledWith("option-1");
  });

  it("previews with a mouse, never with a finger, and activates nothing", () => {
    const view = show();
    const circle = view.getByRole("button", { name: /^Option 2,/ });
    fireEvent.pointerEnter(circle, { pointerType: "touch" });
    expect(view.queryByRole("heading", { name: "Option 2" })).toBeNull();
    fireEvent.pointerEnter(circle, { pointerType: "mouse" });
    expect(view.getByRole("heading", { name: "Option 2" })).toBeTruthy();
    expect(setPreview).toHaveBeenLastCalledWith("option-2");
    expect(view.queryByRole("button", { name: /^Activate/ })).toBeNull();
    fireEvent.pointerLeave(circle);
    expect(view.queryByRole("heading", { name: "Option 2" })).toBeNull();
  });

  it("never redirects a focused activation to a mouse preview", () => {
    const view = show();
    fireEvent.click(view.getByRole("button", { name: /^Option 0,/ }));
    const activate = view.getByRole("button", { name: /^Activate/ });
    activate.focus();
    expect(document.activeElement).toBe(activate);
    const preview = view.getByRole("button", { name: /^Option 1,/ });
    fireEvent.pointerEnter(preview, { pointerType: "mouse" });
    expect(view.getByRole("heading", { name: "Option 1" })).toBeTruthy();
    expect(view.queryByRole("button", { name: /^Activate/ })).toBeNull();
    expect(activate.isConnected).toBe(false);
    fireEvent.pointerLeave(preview);
    fireEvent.click(view.getByRole("button", { name: /^Activate/ }));
    expect(view.onActivate).toHaveBeenCalledTimes(1);
    expect(view.onActivate).toHaveBeenCalledWith("option-0");
  });

  it("settles the visible count when reduced motion interrupts activation", () => {
    const motion = vi.spyOn(media, "useMediaQuery").mockReturnValue(false);
    const view = show();
    view.updateActive(["option-0"]);
    expect(view.getByText("0/5")).toBeTruthy();
    motion.mockReturnValue(true);
    view.updateActive(["option-0"]);
    expect(view.getByText("1/5")).toBeTruthy();
  });

  it("keeps outdated purchases refundable without promising an inactive gain", () => {
    const view = show({
      activeIds: ["option-0"],
      options: [{ ...option(0, damage), changes: option(0, afterburn).changes }],
    });
    expect(view.getByText("Awaiting a content update")).toBeTruthy();
    expect(view.queryByText("+5%")).toBeNull();
    const circle = view.getByRole("button", { name: /^Option 0,/ });
    fireEvent.pointerEnter(circle, { pointerType: "mouse" });
    expect(view.queryByRole("button", { name: "Refund" })).toBeNull();
    fireEvent.click(circle);
    expect(view.getByText("Awaiting a content update")).toBeTruthy();
    expect(view.queryByText("+5%")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Refund" }));
    fireEvent.click(view.getByRole("button", { name: "Proceed" }));
    expect(view.onRefund).toHaveBeenCalledWith("option-0");
  });

  it.each([
    { name: "too little Silver", silver: 5, activeIds: [], text: /Costs 20 Silver/ },
    {
      name: "all options in use",
      silver: 100,
      activeIds: options.slice(3).map(({ id }) => id),
      text: /All 5 are active/,
    },
    {
      name: "an outdated option",
      silver: 100,
      activeIds: [],
      options: [{ ...option(0, damage), changes: option(0, afterburn).changes }],
      text: /Awaiting a content update/,
    },
  ])("explains why an option cannot be activated: $name", ({ text, ...props }) => {
    const view = show(props as Partial<Props>);
    fireEvent.click(view.getByRole("button", { name: /^Option 0,/ }));
    expect(view.getByText(text)).toBeTruthy();
    expect(view.queryByText(/^Activate for/)).toBeNull();
  });

  it("refunds an active option only after confirmation", () => {
    const view = show({ activeIds: ["option-3"] });
    expect(setActive).toHaveBeenLastCalledWith(["option-3"]);
    expect(view.getByText("Pick 4 more")).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: /^Option 3,.*active$/ }));
    fireEvent.click(view.getByRole("button", { name: "Refund" }));
    expect(view.onRefund).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("button", { name: "Proceed" }));
    expect(view.onRefund).toHaveBeenCalledWith("option-3");
  });
});
