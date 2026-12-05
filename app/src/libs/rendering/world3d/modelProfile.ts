import indexReference from "@/drizzle/data/characterModels/index.json";
import { readCharacterMediaJson } from "@/libs/characterSprites/media";
import { createLeaseCache } from "@/libs/rendering/leaseCache";
import {
  type CharacterManifestReference,
  characterManifestReferenceValidator,
} from "@/validators/characterManifest";
import {
  type CharacterModelIndex,
  type CharacterModelProfile,
  characterModelIndexValidator,
  characterModelProfileValidator,
} from "@/validators/characterModel";

/** A scene shares a current directory; null identifies a design awaiting native publication. */
export type CharacterModelSources = () => Promise<
  Readonly<Record<string, CharacterManifestReference | null>>
>;

let index: Promise<CharacterModelIndex> | undefined;

/** Load the deployment's immutable baseline index once; transient failures remain retryable. */
export const readCharacterModelIndex = () => {
  if (!index) {
    const pending = readCharacterMediaJson(
      indexReference.url,
      new AbortController().signal,
      indexReference,
    ).then((raw) => characterModelIndexValidator.parse(raw));
    index = pending;
    void pending.catch(() => {
      if (index === pending) index = undefined;
    });
  }
  return index;
};

const held = new Map<string, { profile: CharacterModelProfile; bytes: number }>();
const profiles = createLeaseCache({
  load: async (key: string) => {
    const { id, reference } = JSON.parse(key) as {
      id: string;
      reference: CharacterManifestReference;
    };
    const raw = await readCharacterMediaJson(
      reference.url,
      new AbortController().signal,
      reference,
    );
    const profile = decodeCharacterModelProfile(id, reference, raw);
    const entry = {
      profile,
      bytes: new TextEncoder().encode(JSON.stringify(profile)).length,
    };
    held.set(key, entry);
    return entry;
  },
  unload: async (key: string) => {
    held.delete(key);
  },
  bytes: (entry) => entry.bytes,
  idleBudget: 4 * 1024 * 1024,
  idleLimit: 128,
  maxConcurrentLoads: 6,
});

/** Load only the requested immutable design definitions, shared by previews and game scenes. */
export const acquireCharacterModelProfile = (
  id: string,
  reference: CharacterManifestReference,
) => {
  const validated = characterManifestReferenceValidator.parse(reference);
  const lease = profiles.acquire(JSON.stringify({ id, reference: validated }));
  return {
    resource: lease.resource.then((entry) => entry.profile),
    release: lease.release,
  };
};

/** Reject another profile/category before any model or texture downloads start. */
export const decodeCharacterModelProfile = (
  id: string,
  reference: CharacterManifestReference,
  raw: unknown,
) => {
  const parsed = characterModelProfileValidator.parse(raw);
  if (parsed.profile !== id || parsed.metadata.category !== reference.category)
    throw new Error("Character model manifest belongs to another design");
  return parsed;
};
