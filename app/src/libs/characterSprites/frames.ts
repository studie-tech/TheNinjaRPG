import type { CharacterAnimationName } from "@/validators/characterSprites";

/** Locate a frame in a shared grid or a tightly cropped animation region. */
export const characterAtlasFrame = (
  layout: AtlasGrid,
  animation: CharacterAnimationName,
  index: number,
) => {
  const packed = layout.cells?.[index];
  const region = layout.regions?.[animation];
  const trim = packed?.trim ?? region?.trim ?? layout.trim;
  const width = trim?.width ?? layout.cell,
    height = trim?.height ?? layout.cell;
  const gutter = trim ? 1 : 0,
    columns = region?.columns ?? layout.columns;
  return {
    x:
      packed?.x ?? (region?.x ?? 0) + (index % columns) * (width + gutter * 2) + gutter,
    y:
      packed?.y ??
      (region?.y ?? 0) + Math.floor(index / columns) * (height + gutter * 2) + gutter,
    size: layout.cell,
    width,
    height,
    trim,
    ...(layout.pixelsPerUnit ? { pixelsPerUnit: layout.pixelsPerUnit } : {}),
    ...(layout.ground ? { ground: layout.ground } : {}),
  };
};

type Crop = { x: number; y: number; width: number; height: number };
type AtlasGrid = {
  cell: number;
  columns: number;
  trim?: Crop;
  pixelsPerUnit?: number;
  ground?: { x: number; y: number };
  cells?: { x: number; y: number; trim: Crop }[];
  regions?: Partial<
    Record<
      CharacterAnimationName,
      { x: number; y: number; columns: number; trim: Crop }
    >
  >;
};
