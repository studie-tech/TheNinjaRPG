import { useId, useState } from "react";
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
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const cell = config.thumbnails[body];
  const image = textureImageUrl(cell.image, 0);
  const size = cn("size-20 shrink-0", className);
  if (failedImage === image)
    return (
      <span
        className={cn(
          "text-muted-foreground flex items-center justify-center text-center text-xs",
          size,
        )}
      >
        Preview unavailable
      </span>
    );
  return (
    <svg
      viewBox={`${cell.x} ${cell.y} 128 128`}
      role="img"
      aria-label={label}
      className={size}
    >
      <defs>
        <clipPath id={id}>
          <rect x={cell.x} y={cell.y} width="128" height="128" />
        </clipPath>
      </defs>
      <image
        key={image}
        clipPath={`url(#${id})`}
        href={image}
        onError={() => setFailedImage(image)}
        width="1024"
        height="1024"
      />
    </svg>
  );
};
