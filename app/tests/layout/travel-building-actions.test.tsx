import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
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

    boundary: document.body,
    onGoTo,
    onEnter: vi.fn(),
    onClose: vi.fn(),
  };
  const view = render(<TravelBuildingActions {...props} services={[]} />);
  const goHere = view.getByRole("button", { name: "Go to Item shop" });
  expect(goHere.textContent).toBe("Go to Item shop");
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

it("offers Enter immediately, names the destination and blocks duplicate entry while opening", () => {
  const view = render(
    <TravelBuildingActions
      structure={shop}
      services={[shop]}
      boundary={document.body}
      onGoTo={vi.fn()}
      onEnter={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  expect(view.getByRole("group", { name: "Item shop actions" })).toBeTruthy();
  expect(view.queryByRole("heading")).toBeNull();
  expect(view.getByRole("button", { name: "Enter Item shop" }).textContent).toBe(
    "Enter Item shop",
  );
  const onEnter = vi.fn();
  view.rerender(
    <TravelBuildingActions
      structure={shop}
      services={[shop]}
      openingServiceId={shop.id}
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
      boundary={document.body}
      onGoTo={vi.fn()}
      onEnter={vi.fn()}
      onClose={onClose}
    />,
  );
  expect(view.getByRole("group").contains(document.activeElement)).toBe(false);
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("dismisses with its close control and keeps an entry in progress open", () => {
  const onClose = vi.fn();
  const props = {
    structure: shop,
    services: [shop],
    boundary: document.body,
    onGoTo: vi.fn(),
    onEnter: vi.fn(),
    onClose,
  };
  const view = render(<TravelBuildingActions {...props} />);
  fireEvent.click(view.getByRole("button", { name: "Dismiss Item shop actions" }));
  expect(onClose).toHaveBeenCalledTimes(1);
  view.rerender(<TravelBuildingActions {...props} openingServiceId={shop.id} />);
  fireEvent.click(view.getByRole("button", { name: "Dismiss Item shop actions" }));
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("closes the services menu before dismissing the selected building on Escape", async () => {
  const onClose = vi.fn();
  const view = render(
    <TravelBuildingActions
      structure={shop}
      services={[shop, { ...shop, id: "bank", name: "Bank" }]}
      boundary={document.body}
      onGoTo={vi.fn()}
      onEnter={vi.fn()}
      onClose={onClose}
    />,
  );
  fireEvent.click(view.getByRole("button", { name: "Choose a service at Item shop" }));
  fireEvent.keyDown(view.getByRole("dialog"), { key: "Escape" });
  await flushRadixFocus();
  expect(view.queryByRole("dialog")).toBeNull();
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("consumes building Escape before expanded-world dismissal and yields to dialogs", () => {
  const onClose = vi.fn();
  const exitExpanded = vi.fn();
  const onDocumentEscape = (event: KeyboardEvent) => {
    if (event.key === "Escape" && !event.defaultPrevented) exitExpanded();
  };
  document.addEventListener("keydown", onDocumentEscape);
  try {
    render(
      <TravelBuildingActions
        structure={shop}
        services={[shop]}
        boundary={document.body}
        onGoTo={vi.fn()}
        onEnter={vi.fn()}
        onClose={onClose}
      />,
    );
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(exitExpanded).not.toHaveBeenCalled();
    for (const role of ["dialog", "menu", "listbox"]) {
      const overlay = document.createElement("div");
      overlay.setAttribute("role", role);
      overlay.dataset.state = "open";
      document.body.append(overlay);
      const event = new window.KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      });
      overlay.dispatchEvent(event);
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(event.defaultPrevented).toBe(false);
      overlay.remove();
    }
  } finally {
    document.removeEventListener("keydown", onDocumentEscape);
  }
});
