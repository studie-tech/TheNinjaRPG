import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const bun = (globalThis as unknown as { Bun: BunBundler }).Bun;
const root = join(dirname(fileURLToPath(import.meta.url)), "../src/standalone/shurikenSiege");
const ENTRY = join(root, "main.tsx");
const SHIMS = join(root, "shims");

/** Build the portal client in memory for validation or into the requested staging directory. */
export const bundleShurikenSiege = (outdir?: string) => bun.build({
  entrypoints: [ENTRY],
  outdir,
  target: "browser",
  format: "esm",
  splitting: true,
  minify: true,
  naming: { entry: "[name].[ext]", chunk: "chunks/[name]-[hash].[ext]" },
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  banner: "var process = globalThis.process || { env: {} };",
  plugins: [
    {
      name: "shuriken-siege-shims",
      setup(builder: BunPluginBuilder) {
        const shims: Record<string, string> = {
          "@/layout/Link": "Link.tsx",
          "@/layout/Image": "Image.tsx",
          "@/libs/toast": "toast.tsx",
          "@sentry/nextjs": "sentry.ts",
        };
        builder.onResolve(
          { filter: /^(@\/layout\/(Link|Image)|@\/libs\/toast|@sentry\/nextjs)$/ },
          (resolved: { path: string }) => ({ path: join(SHIMS, shims[resolved.path] ?? "") }),
        );
        // Standalone games have neither a Next.js router nor an authenticated app session.
        builder.onResolve({ filter: /^(next|@clerk)(\/|$)/ }, (resolved: { path: string; importer: string }) => {
          throw new Error(`${resolved.importer} imports ${resolved.path}`);
        });
      },
    },
  ],
});

/** The bundler of the Bun runtime this script runs on, typed to what the build uses. */
interface BunPluginBuilder {
  onResolve: (
    options: { filter: RegExp },
    resolve: (args: { path: string; importer: string }) => { path: string },
  ) => void;
}
interface BunBundler {
  build: (options: Record<string, unknown>) => Promise<{ success: boolean; logs: unknown[]; outputs: { kind: string }[] }>;
}
