import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { ignoreOverlaidInteractions } from "@/components/ui/outside-interaction";

const outsideEvent = (target: EventTarget | null) => ({
  target,
  preventDefault: vi.fn(),
});

describe("ignoreOverlaidInteractions", () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <section data-sonner-toaster="true"><li data-sonner-toast><button id="dismiss">OK</button></li></section>
      <button data-coach-instruction><span id="instruction">Tap Assign XP.</span></button>
      <main><button id="page">Page</button></main>`;
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it.each([
    ["inside a toast", "dismiss"],
    ["on a lesson's instruction", "instruction"],
  ])("keeps the dialog open for presses %s", (_, id) => {
    const handler = vi.fn();
    const event = outsideEvent(document.getElementById(id));
    ignoreOverlaidInteractions(handler)(event);
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(handler).not.toHaveBeenCalled();
  });

  it("passes every other outside interaction to the caller's handler", () => {
    const handler = vi.fn();
    const event = outsideEvent(document.getElementById("page"));
    ignoreOverlaidInteractions(handler)(event);
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(handler).toHaveBeenCalledWith(event);
  });

  it("leaves the default dismissal alone without a caller handler", () => {
    const event = outsideEvent(document.getElementById("page"));
    ignoreOverlaidInteractions()(event);
    expect(event.preventDefault).not.toHaveBeenCalled();
  });
});
