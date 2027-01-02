import { Loader2 } from "lucide-react";
import Image from "@/layout/Image";
import { parseHtml } from "@/utils/parse";

interface QuestScenePreviewProps {
  background: string | undefined;
  characters: string[];
  description?: string | null;
}

/** Preview the submitted artwork in the staff content review. */
export const QuestScenePreview: React.FC<QuestScenePreviewProps> = ({
  background,
  characters,
  description,
}) => {
  return (
    <div className="relative aspect-3/2 w-full overflow-hidden">
      {background !== undefined ? (
        <Image
          src={background}
          alt="SceneBackground"
          className="relative aspect-3/2 w-full"
          width={512}
          height={341}
        />
      ) : (
        <div className="bg-muted grid h-full place-items-center">
          <Loader2 className="size-5 animate-spin" aria-label="Loading illustration" />
        </div>
      )}
      {characters.map((character, index) => (
        <div
          key={`${character}-${index}`}
          className="absolute bottom-0 w-2/5"
          style={{
            left:
              characters.length > 1
                ? `${(index * 60) / (characters.length - 1)}%`
                : undefined,
          }}
        >
          <Image
            src={character}
            alt="Character"
            className="max-h-full w-auto object-contain"
            width={341}
            height={512}
          />
        </div>
      ))}
      {description && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex max-h-1/3 flex-col items-center">
          <div
            data-reading-text
            className="bg-poppopover pointer-events-auto mb-2 max-h-32 min-h-10 w-full max-w-[calc(100%-2rem)] overflow-y-auto rounded-lg border-2 p-2"
          >
            {parseHtml(description)}
          </div>
        </div>
      )}
    </div>
  );
};
