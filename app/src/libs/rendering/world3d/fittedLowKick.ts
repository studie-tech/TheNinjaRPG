import { MathUtils } from "three";
import steps from "@/libs/rendering/world3d/fittedKickSteps.json";
import { sampleGuardSpacing } from "@/libs/rendering/world3d/guardSpacing";
import type { CharacterModelDetail } from "@/validators/characterModel";
import type { CharacterBody, SpriteAppearance } from "@/validators/characterSprites";

export const kickContact = 146 / 240;
export const kickLength = 1.5;

type Steps = Record<CharacterModelDetail, readonly number[]>;
const reaches = {
  male: new Map<string, Steps>(Object.entries(steps.male.steps)),
  female: new Map<string, Steps>(Object.entries(steps.female.steps)),
};

export type KickTarget = { id: string; profile: string; sandals: boolean };

/** Only close-fitting field clothes leave the hands clear of the raised knee. */
export const kickTarget = (
  { body, layers }: SpriteAppearance,
  id: string,
  profile: string,
): KickTarget | undefined => {
  if (!reaches[body].has(profile)) return;
  const outfit = new Map(layers.map(({ slot, profile }) => [slot, profile]));
  if (
    outfit.size !== layers.length ||
    layers.some((layer) => layer.mirror) ||
    outfit.get("body") !== "body" ||
    outfit.get("shirt") !== "shirt" ||
    outfit.get("legs") !== "pants" ||
    (outfit.get("head") !== "head-hard" && outfit.get("head") !== "head-soft") ||
    (outfit.get("hair") !== "hair-short" &&
      !(body === "female" && outfit.get("hair") === "hair-ponytail"))
  )
    return;
  const feet = outfit.get("feet");
  if (feet !== "boots" && feet !== "sandals") return;
  if (
    layers.length !== 6 &&
    !(
      layers.length === 9 &&
      outfit.get("HAND") === "gloves" &&
      outfit.get("HAND_2") === "armarmour" &&
      outfit.get("WAIST") === "belt"
    )
  )
    return;
  return { id, profile, sandals: feet === "sandals" };
};

/** Position the whole fighter over the planted sole. The amount of travel
 * depends on the guard silhouette at contact and the reach of the shoe. */
export const planKick = (
  body: CharacterBody,
  target: KickTarget,
  detail: CharacterModelDetail,
  cycle: number,
  distance: number,
) => {
  const keys = reaches[body].get(target.profile)?.[detail];
  if (
    !keys ||
    !Number.isFinite(cycle) ||
    !(Math.abs(distance - 4 / Math.sqrt(3)) < 1e-5)
  )
    return;
  const stride = sampleGuardSpacing(keys, cycle - Math.floor(cycle));
  const advance = stride + (target.sandals ? 0.011 : 0);
  const path = steps[body];
  return (seconds: number) => {
    const t = MathUtils.clamp(seconds, 0, kickLength);
    const frame = t * 30;
    const i = Math.min(path.mm.length - 2, Math.floor(frame)),
      r = frame - i;
    const [x0 = 0, z0 = 0] = path.mm[i] ?? [];
    const [x1 = 0, z1 = 0] = path.mm[i + 1] ?? [];
    const weight = MathUtils.lerp(path.weight[i] ?? 0, path.weight[i + 1] ?? 0, r);
    const turn =
      MathUtils.smoothstep(t, 0, 0.35) *
      (1 - MathUtils.smoothstep(t, 0.95, kickLength));
    // Keep the near hand outside the belt through the turn. The controller
    // blends in from the live guard, so this track only handles the return.
    const tuck =
      body === "male"
        ? 0.05 *
          MathUtils.smoothstep(t, 0.34, 0.59) *
          (1 - MathUtils.smoothstep(t, 0.69, 0.97))
        : 0;
    return {
      x: MathUtils.lerp(x0, x1, r) / 1000,
      z: MathUtils.lerp(z0, z1, r) / 1000 + advance * weight,
      yaw: path.yaw * turn,
      guardWeight: MathUtils.smoothstep(t, 1, kickLength) + tuck,
    };
  };
};
export type KickPath = NonNullable<ReturnType<typeof planKick>>;
