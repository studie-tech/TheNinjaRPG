import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import type { VillageStructure } from "@/drizzle/schema";
import { TravelBuildingActions } from "@/layout/TravelBuildingActions";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";

beforeEach(() => installBrowserGlobals({ resizeObserver: true }));
afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  restoreBrowserGlobals();
});
const shop = {
  id: "shop",
  name: "Item shop",
  route: "/itemshop",
} as VillageStructure;

it("offers walking for locations without pages and entry for colocated services", () => {
  const onGoTo = vi.fn();
  const props = {
    structure: shop,
    getBounds: () => new DOMRect(100, 100, 100, 100),
    boundary: document.body,
    onGoTo,
    onEnter: vi.fn(),
    onClose: vi.fn(),
  };
  const view = render(<TravelBuildingActions {...props} services={[]} />);
  const goHere = view.getByRole("button", { name: "Go to Item shop" });
  expect(goHere.textContent).toBe("");
  fireEvent.click(goHere);
  expect(onGoTo).toHaveBeenCalledTimes(1);
  view.rerender(
    <TravelBuildingActions
      {...props}
      services={[shop, { ...shop, id: "bank", name: "Bank", route: "/bank" }]}
    />,
  );
  expect(view.queryByRole("button", { name: /Go to/ })).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "Choose a service at Item shop" }));
  fireEvent.click(view.getByRole("button", { name: "Enter Item shop" }));
  expect(props.onEnter).toHaveBeenLastCalledWith(shop);
  fireEvent.click(view.getByRole("button", { name: "Choose a service at Item shop" }));
  fireEvent.click(view.getByRole("button", { name: "Enter Bank" }));
  expect(props.onEnter.mock.lastCall?.[0].route).toBe("/bank");
});

it("offers Enter immediately, names the destination once and blocks duplicate entry while opening", () => {
  const view = render(
    <TravelBuildingActions
      structure={shop}
      services={[shop]}
      getBounds={() => new DOMRect(100, 100, 100, 100)}
      boundary={document.body}
      onGoTo={vi.fn()}
      onEnter={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  expect(view.getByRole("group", { name: "Item shop actions" })).toBeTruthy();
  expect(view.queryByRole("heading")).toBeNull();
  expect(view.getByRole("button", { name: "Enter Item shop" }).textContent).toBe("");
  const onEnter = vi.fn();
  view.rerender(
    <TravelBuildingActions
      structure={shop}
      services={[shop]}
      openingServiceId={shop.id}
      getBounds={() => new DOMRect(100, 100, 100, 100)}
      boundary={document.body}
      onGoTo={vi.fn()}
      onEnter={onEnter}
      onClose={vi.fn()}
    />,
  );
  const enter = view.getByRole("button", { name: "Enter Item shop" });
  expect(enter.hasAttribute("disabled")).toBe(true);
  expect(enter.getAttribute("aria-busy")).toBe("true");
  fireEvent.click(enter);
  expect(onEnter).not.toHaveBeenCalled();
});

it("keeps focus on the map when hovered and allows Escape to dismiss the actions", () => {
  const onClose = vi.fn();
  const view = render(
    <TravelBuildingActions
      structure={shop}
      services={[]}
      getBounds={() => new DOMRect(100, 100, 100, 100)}
      boundary={document.body}
      onGoTo={vi.fn()}
      onEnter={vi.fn()}
      onClose={onClose}
    />,
  );
  expect(view.getByRole("group").contains(document.activeElement)).toBe(false);
  fireEvent.keyDown(view.getByRole("group"), { key: "Escape" });
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("scales the entrance hit target with its building through zoom", async () => {
  const props = {
    structure: shop,
    services: [shop],
    boundary: document.body,
    onGoTo: vi.fn(),
    onEnter: vi.fn(),
    onClose: vi.fn(),
  };
  const view = render(
    <TravelBuildingActions
      {...props}
      getBounds={() => new DOMRect(100, 100, 100, 80)}
    />,
  );
  const action = view.getByRole("group", { name: "Item shop actions" });
  await waitFor(() =>
    expect(action.style.getPropertyValue("--building-action-size")).toBe("18px"),
  );
  expect(action.style.getPropertyValue("--building-touch-size")).toBe("40px");
  view.rerender(
    <TravelBuildingActions {...props} getBounds={() => new DOMRect(20, 40, 50, 40)} />,
  );
  await waitFor(() =>
    expect(action.style.getPropertyValue("--building-action-size")).toBe("9px"),
  );
  expect(action.style.getPropertyValue("--building-touch-size")).toBe("20px");
  view.rerender(
    <TravelBuildingActions
      {...props}
      getBounds={() => new DOMRect(300, 200, 200, 160)}
    />,
  );
  await waitFor(() =>
    expect(action.style.getPropertyValue("--building-action-size")).toBe("36px"),
  );
  expect(action.style.getPropertyValue("--building-touch-size")).toBe("44px");
});
