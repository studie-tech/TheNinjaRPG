import { afterEach, beforeEach, describe, expect, it, mock, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import type React from "react";
import * as client from "@/app/_trpc/client";
import * as gameScene from "@/hooks/game-scene";
import { Bloodright } from "@/layout/Bloodright";
import { BloodrightPicture } from "@/layout/BloodrightPicture";
import type { ZodAllTags } from "@/validators/combat";
import { AfterburnTag, DamageTag } from "@/validators/combat";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";
import { deferred } from "../setup/deferred";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

const damage = DamageTag.parse({ power: 40 });
const afterburn = AfterburnTag.parse({ power: 35, calculation: "percentage" });

type Props = React.ComponentProps<typeof BloodrightPicture>;
const option = (index: number, tag: ZodAllTags, source: ZodAllTags | null = tag) =>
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
      effects: [source],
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
    localStorage.removeItem("bloodrightView");
    setActive.mockClear();
    setPreview.mockClear();
    vi.restoreAllMocks();
    restoreBrowserGlobals();
  });

  it("invites a first pick, then shows an option's gain before it can be activated", () => {
    const view = show();
    expect(view.getByText("PICK UP TO 5")).toBeTruthy();
    expect(view.queryByText(/^Activate/)).toBeNull();
    fireEvent.click(view.getByRole("button", { name: /^Option 1,/ }));
    expect(view.getByRole("heading", { name: "Option 1" })).toBeTruthy();
    expect(view.getByText("+5%")).toBeTruthy();
    expect(view.onActivate).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("button", { name: "Activate for 20 Silver" }));
    expect(view.onActivate).toHaveBeenCalledWith("option-1");
  });

  it("limits the pick prompt to options still in the ring", () => {
    const view = show({ options: options.slice(0, 2) });
    expect(view.getByText("PICK UP TO 2")).toBeTruthy();
    view.updateActive(["option-0"]);
    expect(view.getByText("Pick up to 1 more")).toBeTruthy();
    view.updateActive(["option-0", "option-1"]);
    expect(view.queryByText(/^Pick/i)).toBeNull();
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

  it("keeps the selected action in the tab order through the rest of the ring", () => {
    const view = show();
    const first = view.getByRole("button", { name: /^Option 0,/ });
    const last = view.getByRole("button", { name: /^Option 7,/ });
    act(() => first.focus());
    expect(view.getByRole("heading", { name: "Option 0" })).toBeTruthy();
    fireEvent.click(first);
    const activate = view.getByRole("button", { name: /^Activate/ });
    act(() => last.focus());
    expect(view.getByRole("button", { name: /^Activate/ })).toBe(activate);
    act(() => activate.focus());
    expect(document.activeElement).toBe(activate);
    fireEvent.click(activate);
    expect(view.onActivate).toHaveBeenCalledWith("option-0");
  });

  it("preserves a pending activation across views and clears its refusal on refund", async () => {
    Object.assign(vi.spyOn(client, "api" as never), {
      bloodright: testApi.bloodright,
      useUtils: testApi.useUtils,
    });
    mockUserContextValue({
      data: {
        userId: "me",
        seichiSilver: 100,
        bloodline: { id: "bloodline", name: "Taiyo Kami", image: "/bloodline.webp" },
      },
    });
    const purchase = deferred<{ success: boolean; message: string }>();
    const trpcClient = fakeTrpcClient((path) => {
      if (path === "bloodright.get")
        return { options, purchased: [{ optionId: "option-1", cost: 20 }], spent: 20 };
      if (path === "bloodright.purchase") return purchase.promise;
      if (path === "bloodright.refund")
        return { success: true, userPatch: { bloodright: [] } };
      throw new Error(`Unexpected procedure ${path}`);
    });
    const queryClient = new QueryClient();
    const view = render(
      <TrpcTestProviders client={trpcClient} queryClient={queryClient}>
        <Bloodright />
      </TrpcTestProviders>,
    );
    fireEvent.click(await view.findByRole("button", { name: /^Option 0,/ }));
    const activate = view.getByRole("button", { name: /^Activate/ });
    fireEvent.click(activate);
    await waitFor(() => expect(activate).toHaveProperty("disabled", true));
    fireEvent.mouseDown(view.getByRole("tab", { name: "List" }), { button: 0 });
    const card = view.getByRole("button", { name: /^Option 1/ });
    fireEvent.click(card);
    expect(view.queryByRole("dialog")).toBeNull();
    expect(card).toHaveProperty("disabled", true);
    purchase.resolve({ success: false, message: "Refund another option first." });
    expect(await view.findByText("Refund another option first.")).toBeTruthy();
    expect(card).toHaveProperty("disabled", false);
    fireEvent.mouseDown(view.getByRole("tab", { name: "Picture" }), { button: 0 });
    fireEvent.click(view.getByRole("button", { name: /^Option 1,/ }));
    fireEvent.click(view.getByRole("button", { name: "Refund" }));
    fireEvent.click(view.getByRole("button", { name: "Proceed" }));
    expect(await view.findByRole("button", { name: /^Activate/ })).toBeTruthy();
    expect(view.queryByText("Refund another option first.")).toBeNull();
    queryClient.clear();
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

  it("shows each confirmed count immediately through rapid activations and a refund", () => {
    const view = show();
    view.updateActive(["option-0"]);
    expect(view.getByRole("img", { name: "1 of 5 active" }).textContent).toBe("1/5");
    view.updateActive(["option-0", "option-1"]);
    expect(view.getByRole("img", { name: "2 of 5 active" }).textContent).toBe("2/5");
    view.updateActive(["option-1"]);
    expect(view.getByRole("img", { name: "1 of 5 active" }).textContent).toBe("1/5");
  });

  it.each([
    { name: "changed", source: damage },
    { name: "malformed", source: null },
  ])("keeps purchases refundable when the source tag is $name", ({ source }) => {
    const stale = option(0, afterburn, source);
    const view = show({ activeIds: [stale.id], options: [stale] });
    expect(view.getByText("Awaiting a content update")).toBeTruthy();
    expect(view.queryByText("+5%")).toBeNull();
    const circle = view.getByRole("button", { name: /^Option 0,.*owned$/ });
    fireEvent.pointerEnter(circle, { pointerType: "mouse" });
    expect(view.queryByRole("button", { name: "Refund" })).toBeNull();
    fireEvent.click(circle);
    expect(view.getByText("Owned")).toBeTruthy();
    expect(view.getByText("Awaiting a content update")).toBeTruthy();
    expect(view.queryByText("+5%")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Refund" }));
    fireEvent.click(view.getByRole("button", { name: "Proceed" }));
    expect(view.onRefund).toHaveBeenCalledWith("option-0");
  });

  it("offers no picks when the only unowned option is outdated", () => {
    const view = show({
      options: [{ ...option(0, damage), changes: option(0, afterburn).changes }],
    });
    expect(view.getByText("REVIEW")).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: /^Option 0,/ }));
    expect(view.getByText("Awaiting a content update")).toBeTruthy();
    expect(view.queryByRole("button", { name: /^Activate/ })).toBeNull();
  });

  it.each([
    { name: "too little Silver", silver: 5, activeIds: [], text: /Costs 20 Silver/ },
    {
      name: "all options in use",
      silver: 100,
      activeIds: options.slice(3).map(({ id }) => id),
      text: /All 5 are active/,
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
    expect(view.getByText("Pick up to 4 more")).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: /^Option 3,.*active$/ }));
    fireEvent.click(view.getByRole("button", { name: "Refund" }));
    expect(view.onRefund).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("button", { name: "Proceed" }));
    expect(view.onRefund).toHaveBeenCalledWith("option-3");
  });
});
