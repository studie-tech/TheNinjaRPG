import { AI_BATTLE_FOOTPRINT_MAX_RADIUS } from "@/drizzle/constants";
import { stillInBattle } from "@/libs/combat/inBattle";
import type { ReturnedUserState } from "@/libs/combat/types";
import { oddQHexDistance } from "@/libs/hexgrid";

type Footprint = {
  longitude: number;
  latitude: number;
  isAi?: boolean;
  battleFootprintRadius?: number;
};

/** Humans and battle snapshots without a footprint always occupy one hex. */
export const combatFootprintRadius = (
  user: Pick<Footprint, "isAi" | "battleFootprintRadius">,
) =>
  user.isAi && Number.isInteger(user.battleFootprintRadius)
    ? Math.max(
        0,
        Math.min(AI_BATTLE_FOOTPRINT_MAX_RADIUS, user.battleFootprintRadius ?? 0),
      )
    : 0;

/** The AI's painted height and contact area grow with its occupied diameter. */
export const combatFootprintScale = (
  user: Pick<Footprint, "isAi" | "battleFootprintRadius">,
) => 1 + 2 * combatFootprintRadius(user);

/** A hex belongs to a fighter's closed, odd-q hexagonal footprint. */
export const occupiesCombatTile = (
  user: Footprint,
  longitude: number,
  latitude: number,
) =>
  oddQHexDistance(user.longitude, user.latitude, longitude, latitude) <=
  combatFootprintRadius(user);

/** Enumerate the complete footprint, including out-of-bounds cells for placement validation. */
export const combatFootprintTiles = (user: Footprint) => {
  const radius = combatFootprintRadius(user);
  const tiles: { col: number; row: number }[] = [];
  for (let col = user.longitude - radius; col <= user.longitude + radius; col++)
    for (let row = user.latitude - radius - 1; row <= user.latitude + radius + 1; row++)
      if (occupiesCombatTile(user, col, row)) tiles.push({ col, row });
  return tiles;
};

/** Minimum hex distance between the occupied edges of two fighters. */
export const combatFootprintDistance = (a: Footprint, b: Footprint) =>
  Math.max(
    0,
    oddQHexDistance(a.longitude, a.latitude, b.longitude, b.latitude) -
      combatFootprintRadius(a) -
      combatFootprintRadius(b),
  );

/** Placement reserves every hex and excludes living fighters, barriers and field edges. */
export const canPlaceCombatant = (
  user: Footprint & { userId?: string },
  longitude: number,
  latitude: number,
  users: (Footprint & Pick<ReturnedUserState, "userId" | "curHealth" | "fledBattle">)[],
  barriers: { longitude: number; latitude: number; type: string }[],
  bounds?: { width: number; height: number },
) => {
  const placed = { ...user, longitude, latitude };
  if (
    bounds &&
    combatFootprintTiles(placed).some(
      ({ col, row }) =>
        col < 0 || row < 0 || col >= bounds.width || row >= bounds.height,
    )
  )
    return false;
  if (
    users.some(
      (other) =>
        other.userId !== user.userId &&
        stillInBattle(other) &&
        combatFootprintDistance(placed, other) === 0,
    )
  )
    return false;
  return !barriers.some(
    (barrier) =>
      barrier.type === "barrier" &&
      occupiesCombatTile(placed, barrier.longitude, barrier.latitude),
  );
};

/** Both fighters must fit at each other's center tile without hitting bounds, barriers, bystanders or each other. */
export const canSwapCombatants = (
  first: Footprint & { userId?: string },
  second: Footprint & { userId?: string },
  users: (Footprint & Pick<ReturnedUserState, "userId" | "curHealth" | "fledBattle">)[],
  barriers: { longitude: number; latitude: number; type: string }[],
  bounds?: { width: number; height: number },
) => {
  const others = users.filter(
    (other) => other.userId !== first.userId && other.userId !== second.userId,
  );
  if (
    !canPlaceCombatant(
      second,
      first.longitude,
      first.latitude,
      others,
      barriers,
      bounds,
    )
  )
    return false;
  const swappedSecond = {
    ...second,
    userId: second.userId ?? "__swap-second__",
    longitude: first.longitude,
    latitude: first.latitude,
    curHealth: 1,
    fledBattle: false,
  };
  return canPlaceCombatant(
    first,
    second.longitude,
    second.latitude,
    [...others, swappedSecond],
    barriers,
    bounds,
  );
};

/** Plan a whole arrival before mutation; backtrack when a large footprint blocks a later one. */
export const planCombatPlacements = (
  users: (Footprint & { userId?: string })[],
  candidates: { x: number; y: number }[][],
  occupied: Parameters<typeof canPlaceCombatant>[3],
  bounds: { width: number; height: number },
) => {
  const ordered = users
    .map((user, index) => ({ user, index }))
    .sort((a, b) => combatFootprintRadius(b.user) - combatFootprintRadius(a.user));
  const locations: { x: number; y: number }[] = [];
  const placed = [...occupied];
  // Authored packs must not turn admission into an unbounded combinatorial search.
  let budget = 20_000;
  const fits = (user: Footprint, p: { x: number; y: number }) =>
    budget-- > 0 &&
    canPlaceCombatant({ ...user, userId: undefined }, p.x, p.y, placed, [], bounds);
  const place = (offset: number): boolean => {
    const entry = ordered[offset];
    if (!entry) return true;
    for (const p of candidates[entry.index] ?? []) {
      if (budget <= 0) return false;
      if (!fits(entry.user, p)) continue;
      locations[entry.index] = p;
      placed.push({
        ...entry.user,
        userId: `placement-${offset}`,
        longitude: p.x,
        latitude: p.y,
        curHealth: 1,
        fledBattle: false,
      });
      // The next recursion checks its own candidates. Check later fighters now so
      // a blocked arrival cannot multiply unrelated earlier arrangements.
      let canFinish = true;
      for (let later = offset + 2; later < ordered.length; later++) {
        const remaining = ordered[later];
        if (!remaining) break;
        let hasCandidate = false;
        for (const p of candidates[remaining.index] ?? []) {
          if (budget <= 0) break;
          if (fits(remaining.user, p)) {
            hasCandidate = true;
            break;
          }
        }
        if (!hasCandidate) {
          canFinish = false;
          break;
        }
      }
      if (canFinish && place(offset + 1)) return true;
      placed.pop();
    }
    return false;
  };
  return place(0) ? locations : undefined;
};
