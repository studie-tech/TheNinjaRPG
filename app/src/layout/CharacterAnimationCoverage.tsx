import type { CharacterDesignConfig } from "@/libs/characterSprites/designs";
import { characterDesignCoverage } from "@/libs/characterSprites/designs";
import type {
  CharacterBody,
  CharacterMaterialColors,
} from "@/validators/characterSprites";

/** Make absent poses visible before a staff member saves an outfit or assigns it to an item. */
export const CharacterAnimationCoverage = ({
  config,
  body,
  color,
  eyes,
  materialColors,
}: {
  config: CharacterDesignConfig;
  body: CharacterBody;
  color?: string;
  eyes?: string;
  materialColors?: CharacterMaterialColors;
}) => {
  if ("format" in config)
    return (
      <p className="text-muted-foreground text-xs">
        Uses the shared character rig. Preview each motion to check the fit.
      </p>
    );
  const coverage = characterDesignCoverage(config, body, color, eyes, materialColors);
  const supplied = coverage
    .filter((pose) => pose.supplied)
    .map((pose) => pose.animation);
  const held = coverage.filter((pose) => !pose.supplied).map((pose) => pose.animation);
  return (
    <details className="text-sm">
      <summary className="cursor-pointer font-medium">Animation coverage</summary>
      <p className="mt-2">Authored: {supplied.join(", ") || "none"}.</p>
      {!!held.length && (
        <p className="text-muted-foreground">
          Held-pose fallback: {held.join(", ")}. Missing breathing poses keep the outfit
          still.
        </p>
      )}
    </details>
  );
};
