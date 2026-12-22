import { useId } from "react";
import { cn } from "@/libs/shadui";
import { textureImageUrl } from "@/utils/image";
import type { CharacterModelDesign } from "@/validators/characterModel";
import type { CharacterBody } from "@/validators/characterSprites";

/** Static model thumbnails share browser image requests and never create render loops. */
export const CharacterThumbnail = ({
  config,
  body = "male",
  className,
  label,
}: {
  config: CharacterModelDesign;
  body?: CharacterBody;
  className?: string;
  label: string;
}) => {
  const id = useId();
  const cell = config.thumbnails[body];
  return (
    <svg
      viewBox={`${cell.x} ${cell.y} 128 128`}
      role="img"
      aria-label={label}
      className={cn("size-20 shrink-0", className)}
    >
      <defs>
        <clipPath id={id}>
          <rect x={cell.x} y={cell.y} width="128" height="128" />
        </clipPath>
      </defs>
      <image
        clipPath={`url(#${id})`}
        href={textureImageUrl(cell.image, 0)}
        width="1024"
        height="1024"
      />
    </svg>
  );
};
