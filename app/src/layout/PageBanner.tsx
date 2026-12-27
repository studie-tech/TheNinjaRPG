"use client";

import type { ImageProps } from "next/image";
import Image from "@/layout/Image";
import { useActiveLayout } from "@/utils/LayoutContext";

/** World Centric uses the world as scenery. Only full-width page headers opt out. */
export const PageBanner = ({
  width = 512,
  height = 195,
  className = "w-full",
  priority,
  ...props
}: ImageProps) => {
  if (useActiveLayout() === "sector") return null;
  return (
    <Image
      {...props}
      width={width}
      height={height}
      className={className}
      priority={priority ?? !props.loading}
    />
  );
};
