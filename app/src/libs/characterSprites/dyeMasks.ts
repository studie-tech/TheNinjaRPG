/** Expand bounded palette masks; runs keep detailed painted atlases within the design-size limit. */
export const characterDyeMask = (encoded?: string) => {
  if (!encoded) return "";
  if (encoded.length > 65535) throw new Error("Character dye mask is too large");
  if (!encoded.startsWith("~")) {
    if (!/^[0-8]+$/.test(encoded)) throw new Error("Invalid character dye mask");
    return encoded;
  }
  const runs: string[] = [];
  let length = 0;
  for (const run of encoded.slice(1).split(",")) {
    if (!/^[0-8]:[1-9]\d{0,4}$/.test(run))
      throw new Error("Invalid character dye mask run");
    const count = Number(run.slice(2));
    length += count;
    if (length > 65535) throw new Error("Character dye mask is too large");
    runs.push(run.charAt(0).repeat(count));
  }
  return runs.join("");
};
