import type React from "react";
import { IMG_LOADER } from "@/drizzle/constants";
import Image from "@/layout/Image";

interface LoaderProps {
  explanation?: string;
  noPadding?: boolean;
  size?: number;
}

const Loader: React.FC<LoaderProps> = (props) => {
  return (
    <div
      role="status"
      aria-label={props.explanation ? undefined : "Loading"}
      className={`flex flex-col items-center ${props.noPadding ? "" : "py-2"}`}
    >
      <Image
        alt=""
        src={IMG_LOADER}
        className="animate-spin"
        width={props.size ?? 30}
        height={props.size ?? 30}
        unoptimized
      />
      <div>{props.explanation}</div>
    </div>
  );
};

/** Stay above the canvases appended while the arena loads its scenery and characters. */
export const ArenaLoader = () => (
  <div className="absolute inset-0 z-[1] flex items-center justify-center bg-black/70 text-white">
    <Loader explanation="Preparing battlefield..." />
  </div>
);

/** The same status follows the player from the initial account check into map loading. */
export const WorldLoader = () => (
  <div
    role="status"
    className="bg-background/95 text-foreground flex items-center gap-2 rounded-lg border px-3 py-2 text-sm shadow-md motion-reduce:[&_img]:animate-none"
  >
    <Loader noPadding size={20} />
    <span>Loading world…</span>
  </div>
);

export default Loader;
