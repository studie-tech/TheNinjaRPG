/** Publish an external rendered catalog: make bun run scripts/publish-character-catalog.ts <source.json> <index.json>. */
import "dotenv/config";
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { UTApi, UTFile } from "uploadthing/server";
import {
  type CharacterCatalog,
  selectCharacterCatalog,
} from "../src/libs/characterSprites/catalog";
import { packCharacterCatalog } from "../src/libs/characterSprites/transport";
import { chunkArray } from "../src/utils/array";
import { textureImageUrl } from "../src/utils/image";
import { CHARACTER_CONFIG_MAX_BYTES } from "../src/validators/characterAsset";
import {
  characterCatalogIndexValidator,
  characterManifestReferenceValidator,
  characterManifestValidator,
  type CharacterCatalogIndex,
} from "../src/validators/characterManifest";

const [input, output] = process.argv.slice(2);
if (!input || !output)
  throw new Error("Provide an external source catalog and the output index path.");
const source = JSON.parse(
  await readFile(resolve(input), "utf8"),
) as CharacterCatalog & {
  profiles: Record<string, { name: string; image: string; hidden: boolean }>;
};
const cache = join(homedir(), ".cache", "tnr", "character-manifests");
await mkdir(cache, { recursive: true });
const api = new UTApi({ logLevel: "None" });
const profiles: CharacterCatalogIndex["profiles"] = {};
let published = 0,
  compressedBytes = 0,
  jsonBytes = 0;

for (const batch of chunkArray(Object.entries(source.profiles), 8)) {
  await Promise.all(
    batch.map(async ([id, profile]) => {
      const catalog = packCharacterCatalog(selectCharacterCatalog(source, [id]));
      const manifest = characterManifestValidator.parse({
        version: 1,
        profile: id,
        metadata: profile,
        catalog,
      });
      const json = JSON.stringify(manifest);
      const raw = Buffer.from(json);
      if (raw.length > CHARACTER_CONFIG_MAX_BYTES)
        throw new Error(`Design ${id} exceeds the decoded manifest limit.`);
      const bytes = gzipSync(raw, { level: 9 });
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      const descriptorPath = join(cache, `${sha256}.json`);
      const existing = await readFile(descriptorPath, "utf8")
        .then(JSON.parse)
        .catch(() => undefined);
      const held = characterManifestReferenceValidator.safeParse(existing);
      let reference =
        held.success &&
        held.data.sha256 === sha256 &&
        held.data.bytes === bytes.length &&
        held.data.category === manifest.metadata.category
          ? held.data
          : undefined;
      if (!reference) {
        const uploaded = await api.uploadFiles(
          new UTFile([bytes], `character-design-${id}-${sha256}.bin`, {
            type: "application/octet-stream",
          }),
        );
        if (!uploaded.data) throw new Error(`Could not upload character design ${id}.`);
        reference = {
          url: textureImageUrl(uploaded.data.ufsUrl, 0),
          sha256,
          bytes: bytes.length,
          category: manifest.metadata.category,
        };
      }
      let verified = false;
      for (let attempt = 0; attempt < 8; attempt++) {
        const response = await fetch(reference.url, {
          redirect: "error",
          signal: AbortSignal.timeout(30_000),
        });
        if (response.ok && Buffer.from(await response.arrayBuffer()).equals(bytes)) {
          verified = true;
          break;
        }
        await new Promise((done) =>
          setTimeout(done, Math.min(5000, (attempt + 1) * 500)),
        );
      }
      if (!verified)
        throw new Error(`Raw CDN bytes do not match character design ${id}.`);
      await writeFile(descriptorPath, JSON.stringify(reference));
      await writeFile(join(cache, `${sha256}.gz`), bytes);
      profiles[id] = {
        name: profile.name,
        image: profile.image,
        hidden: profile.hidden,
        manifest: reference,
      };
      compressedBytes += bytes.length;
      jsonBytes += raw.length;
      published++;
    }),
  );
  console.log(
    `Verified ${published}/${Object.keys(source.profiles).length} character manifests`,
  );
}
const sorted = Object.fromEntries(
  Object.entries(profiles).sort(([a], [b]) => a.localeCompare(b)),
);
const index = characterCatalogIndexValidator.parse({
  version: 1,
  revision: createHash("sha256").update(JSON.stringify(sorted)).digest("hex"),
  profiles: sorted,
});
const target = resolve(output);
await mkdir(dirname(target), { recursive: true });
await writeFile(`${target}.tmp`, `${JSON.stringify(index)}\n`);
await rename(`${target}.tmp`, target);
console.log(
  JSON.stringify({
    designs: published,
    manifestJsonBytes: jsonBytes,
    manifestGzipBytes: compressedBytes,
    indexBytes: Buffer.byteLength(JSON.stringify(index)),
  }),
);
