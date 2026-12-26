import { act } from "@testing-library/react";

/**
 * Stand in for IntersectionObserver. An observer whose bottom margin reaches past the page
 * sees every element with a box, and a `hidden` ancestor takes the box away; any other
 * observer also needs the element to be in view. `recheck` reports every observed element
 * again, as a browser does after a layout change or a scroll.
 */
export const installLayoutObserver = (
  isInView: (target: Element) => boolean = () => true,
) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "IntersectionObserver");
  let reports: { owner: object; report: () => void }[] = [];
  class LayoutObserver {
    constructor(
      private callback: (entries: IntersectionObserverEntry[]) => void,
      private options: IntersectionObserverInit = {},
    ) {}
    observe(target: Element) {
      const margins = this.options.rootMargin?.split(" ").map(Number.parseFloat) ?? [0];
      const seesPage = (margins[2] ?? margins[0] ?? 0) >= 10000;
      const report = () => {
        const isIntersecting =
          !target.closest("[hidden]") && (seesPage || isInView(target));
        this.callback([
          {
            target,
            isIntersecting,
            intersectionRatio: isIntersecting ? 1 : 0,
          } as unknown as IntersectionObserverEntry,
        ]);
      };
      reports.push({ owner: this, report });
      report();
    }
    disconnect() {
      reports = reports.filter(({ owner }) => owner !== this);
    }
  }
  Object.defineProperty(globalThis, "IntersectionObserver", {
    configurable: true,
    writable: true,
    value: LayoutObserver,
  });
  return {
    recheck: () => act(() => reports.forEach(({ report }) => report())),
    restore: () => {
      if (original) Object.defineProperty(globalThis, "IntersectionObserver", original);
      else Reflect.deleteProperty(globalThis, "IntersectionObserver");
    },
  };
};
