import { vi } from "bun:test";
import * as dynamic from "next/dynamic";
import type { ComponentProps } from "react";
import Combat from "@/layout/Combat";

// Bun loads the Pages Router dynamic wrapper, which takes the ref for its own
// reload handle. Forward it to the current suite's battlefield as the App Router does.
const Battlefield = (props: ComponentProps<typeof Combat>) => <Combat {...props} />;
const actualDynamic = dynamic.default;
const scene = vi.spyOn(dynamic, "default").mockImplementation((loader, options) => {
  if (typeof loader === "function" && loader.name === "loadCombat") {
    return Battlefield as never;
  }
  return actualDynamic(loader, options);
});
export const { default: CombatPage } = await import("@/app/[shell]/combat/page");
scene.mockRestore();
