/**
 * Corrections for furniture whose published width does not fit a person, such as a garden bed
 * narrower than its owner. Each one belongs to exactly the published width it corrects, so it
 * ends by itself once staff publish another.
 */
const HOME_FURNITURE_SIZE_CORRECTIONS: Partial<
  Record<string, { publishedWidth: number; factor: number }>
> = {
  "home-garden": { publishedWidth: 13.2, factor: 2.8 },
  "home-screen": { publishedWidth: 24, factor: 1.3 },
  "home-rug": { publishedWidth: 25, factor: 1.15 },
  "home-lantern": { publishedWidth: 13, factor: 0.75 },
  "home-bonsai": { publishedWidth: 16, factor: 0.7 },
  "home-kitchen-utensils": { publishedWidth: 16, factor: 0.7 },
};

/**
 * How much wider a piece is shown than published, whatever look it wears.
 * @param itemId - The piece's item
 * @param publishedWidth - The width of the item itself, not of a look
 */
export const homeFurnitureSizeFactor = (
  itemId: string,
  publishedWidth: number | undefined,
) => {
  const correction = HOME_FURNITURE_SIZE_CORRECTIONS[itemId];
  return correction && correction.publishedWidth === publishedWidth
    ? correction.factor
    : 1;
};
