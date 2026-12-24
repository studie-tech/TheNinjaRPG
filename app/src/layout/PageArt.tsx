"use client";

import type { ReactNode } from "react";
import Image from "@/layout/Image";
import { useActiveLayout } from "@/utils/LayoutContext";

/** The world behind a dialog supplies its scenery. Keep gameplay imagery and player content independent. */
export const usePageArt = () => useActiveLayout() !== "sector";

/** Omit the illustration and its reserved space before the image can load. */
export const PageArt = ({ children }: { children: ReactNode }) =>
  usePageArt() ? children : null;

/** Shared full-width illustration for building and noticeboard pages. */
export const PageBanner = ({
  src,
  alt,
  width = 512,
  height = 195,
  priority = true,
}: {
  src: string;
  alt: string;
  width?: number;
  height?: number;
  priority?: boolean;
}) => (
  <PageArt>
    <Image
      src={src}
      alt={alt}
      width={width}
      height={height}
      className="w-full"
      priority={priority}
    />
  </PageArt>
);
