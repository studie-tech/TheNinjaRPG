import type React from "react";
import Image from "@/layout/Image";
import Link from "@/layout/Link";
import { usePageArt } from "@/layout/PageArt";

/** Hub grid of captioned image tiles, in the order given. */
export const ImageLinkGrid: React.FC<ImageLinkGridProps> = ({
  entries,
  priority,
  children,
}) => {
  const showArt = usePageArt();
  return (
    <div className="grid grid-cols-3 gap-4 text-center font-bold sm:grid-cols-4">
      {entries.map((page) => (
        <Link
          key={page.name}
          href={page.href}
          className={
            showArt
              ? "flex min-w-0 flex-col items-center"
              : "bg-card hover:bg-accent flex min-h-12 items-center rounded-lg border p-2"
          }
        >
          {showArt && (
            <Image
              className="h-auto max-w-full rounded-2xl border-2 border-black hover:cursor-pointer hover:opacity-50"
              src={page.img}
              alt={page.label ?? page.name}
              width={125}
              height={125}
              priority={priority}
            />
          )}
          <p className="wrap-break-word w-full">{page.label ?? page.name}</p>
        </Link>
      ))}
      {children}
    </div>
  );
};

interface ImageLinkGridProps {
  /** `label` is the caption; entries without one are captioned with `name`. */
  entries: { name: string; label?: string; href: string; img: string }[];
  /** Load the tiles eagerly, for grids at the top of the page. */
  priority?: boolean;
  /** Extra tiles that are not image links, rendered after the entries. */
  children?: React.ReactNode;
}
