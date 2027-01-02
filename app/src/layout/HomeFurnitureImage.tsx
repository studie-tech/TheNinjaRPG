import type { HomeFurnitureRotation } from "@/drizzle/constants";
import Image from "@/layout/Image";
import { getHomeFurnitureView, type HomeFurniture } from "@/libs/home";
import { cn } from "@/libs/shadui";
import { bunnyImageUrl } from "@/utils/image";

/** Tight alpha bounds crop transparent margins in CSS; every painted direction keeps its native proportions. */
export const HomeFurnitureImage = ({
  furniture,
  rotation,
  isInScene = false,
}: {
  furniture: HomeFurniture;
  rotation: HomeFurnitureRotation;
  isInScene?: boolean;
}) => {
  const view = getHomeFurnitureView(furniture, rotation);
  const bounds = view.geometry.visibleBounds;
  const aspectRatio = (view.geometry.aspectRatio * bounds.width) / bounds.height;
  return (
    <div
      className={cn(
        "pointer-events-none relative overflow-hidden",
        isInScene ? "h-full w-full" : "mx-auto max-h-full max-w-full",
      )}
      style={
        isInScene
          ? undefined
          : {
              aspectRatio,
              width: aspectRatio < 4 / 3 ? `${(aspectRatio / (4 / 3)) * 100}%` : "100%",
            }
      }
    >
      <picture
        className="absolute"
        style={{
          width: `${10000 / bounds.width}%`,
          height: `${10000 / bounds.height}%`,
          left: `${(-bounds.x / bounds.width) * 100}%`,
          top: `${(-bounds.y / bounds.height) * 100}%`,
        }}
      >
        <source
          srcSet={[128, 256, 400, 768]
            .map((width) => `${bunnyImageUrl(view.image, width)} ${width}w`)
            .join(", ")}
          sizes={
            isInScene
              ? `(max-width: 768px) ${view.width}vw, ${Math.round(view.width * 7.68)}px`
              : "80px"
          }
        />
        <Image
          src={bunnyImageUrl(view.image, isInScene ? 400 : 128)}
          alt=""
          width={400}
          height={Math.round(400 / view.geometry.aspectRatio)}
          className="h-full w-full select-none"
          draggable={false}
        />
      </picture>
    </div>
  );
};
