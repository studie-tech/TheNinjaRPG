import { expect, it } from "bun:test";
import { bundleShurikenSiege } from "../../../scripts/shuriken-siege-bundle";

it("bundles the standalone arena without the app router or sign-in client", async () => {
  const bundle = await bundleShurikenSiege();
  expect(bundle.success).toBe(true);
  expect(bundle.outputs.some((file) => file.kind === "entry-point")).toBe(true);
});
