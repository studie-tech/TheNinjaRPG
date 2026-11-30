/**
 * The compact text form of a Silent Blade action log, sent with a claim. Entries are
 * separated by ";" and each is `<ticks since the previous entry><code>`: `m<direction>`
 * walks (`m-1` stands still), `b` throws a smoke bomb and `q` gives up.
 */
import type { SbAction } from "@/libs/silentBlade/sim";

/** Encode a log of `[tick, action]` entries in tick order. */
export const encodeSbActions = (log: readonly [number, SbAction][]) => {
  let previous = 0;
  return log
    .map(([tick, action]) => {
      const delta = tick - previous;
      previous = tick;
      return `${delta}${action[0] === "move" ? `m${action[1]}` : action[0] === "smoke" ? "b" : "q"}`;
    })
    .join(";");
};

/**
 * Decode a log, or null when it is malformed, runs backwards in time or holds more than
 * `maxActions` entries. Whether each action applies is the replay's to decide.
 */
export const decodeSbActions = (
  text: string,
  maxActions: number,
): [number, SbAction][] | null => {
  if (text === "") return [];
  const entries = text.split(";");
  if (entries.length > maxActions) return null;
  const log: [number, SbAction][] = [];
  let tick = 0;
  for (const entry of entries) {
    const match = /^(\d{1,6})(m-?\d{1,2}|b|q)$/.exec(entry);
    if (!match?.[1] || !match[2]) return null;
    tick += Number(match[1]);
    const code = match[2];
    log.push([
      tick,
      code[0] === "m"
        ? ["move", Number(code.slice(1))]
        : code === "b"
          ? ["smoke"]
          : ["quit"],
    ]);
  }
  return log;
};
