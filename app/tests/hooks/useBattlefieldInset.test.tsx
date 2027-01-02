import { afterEach, expect, it, vi } from "bun:test";
import { act, cleanup, render } from "@testing-library/react";
import { useBattlefieldInset } from "@/hooks/useBattlefieldInset";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";

afterEach(() => {
  cleanup();
  restoreBrowserGlobals();
});

const Field = ({ visible }: { visible: boolean }) => {
  const { controlRef, inset } = useBattlefieldInset("bottom");
  return (
    <div>
      {visible && <div data-map-hud ref={controlRef} style={{ bottom: 6 }} />}
      <output>{inset}</output>
    </div>
  );
};

it("reserves visible resource bars through resize, hiding by breakpoint and unmount", () => {
  let resize = () => {};
  const disconnect = vi.fn();
  installBrowserGlobals({
    resizeObserver: class {
      constructor(measure: () => void) {
        resize = measure;
      }
      observe() {}
      disconnect = disconnect;
    },
  });
  const field = render(<Field visible />);
  const element = field.container.querySelector("[data-map-hud]")!;
  const output = field.getByRole("status");
  let height = 16;
  Object.defineProperty(element, "offsetHeight", { get: () => height });
  act(resize);
  expect(output.textContent).toBe("28");
  height = 0;
  act(resize);
  expect(output.textContent).toBe("0");
  height = 34;
  act(resize);
  expect(output.textContent).toBe("46");
  field.rerender(<Field visible={false} />);
  expect(disconnect).toHaveBeenCalledTimes(1);
  expect(output.textContent).toBe("0");
});
