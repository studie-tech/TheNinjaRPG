import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { useFullscreenStage } from "@/hooks/useFullscreenStage";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";

beforeEach(() => {
  installBrowserGlobals();
});

afterEach(() => {
  cleanup();
  restoreBrowserGlobals();
  vi.restoreAllMocks();
});

const Stage = () => {
  const stage = useFullscreenStage();
  return (
    <div data-testid="frame" style={{ position: "relative", zIndex: 10 }}>
      <div
        ref={stage.setStageElement}
        data-testid="stage"
        data-full={stage.isFullscreen}
      >
        <button type="button" onClick={stage.toggle}>
          toggle
        </button>
      </div>
    </div>
  );
};

describe("useFullscreenStage", () => {
  it("fills the window above a confining ancestor without changing browser mode and hands everything back on exit", () => {
    const view = render(<Stage />);
    const stage = view.getByTestId("stage");
    const frame = view.getByTestId("frame");
    const request = vi.fn();
    Object.assign(stage, { requestFullscreen: request });

    fireEvent.click(view.getByText("toggle"));
    expect(stage.dataset.full).toBe("true");
    expect(request).not.toHaveBeenCalled();
    expect(document.body.style.overflow).toBe("hidden");
    // The z-indexed ancestor stands down so the stage can cover the site's header.
    expect(frame.style.zIndex).toBe("auto");

    fireEvent.click(view.getByText("toggle"));
    expect(stage.dataset.full).toBe("false");
    expect(document.body.style.overflow).toBe("");
    expect(frame.style.zIndex).toBe("10");
  });

  it("restores the embedded stage on Escape", () => {
    const view = render(<Stage />);
    fireEvent.click(view.getByText("toggle"));
    act(() => {
      window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(view.getByTestId("stage").dataset.full).toBe("false");
  });

  it("restores scrolling when an expanded stage is removed", () => {
    const view = render(<Stage />);
    fireEvent.click(view.getByText("toggle"));
    view.unmount();
    expect(document.body.style.overflow).toBe("");
  });
});
