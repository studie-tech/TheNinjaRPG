/** Horizontal positions are percentages of the picture's width; vertical ones are CSS pixels. */
type Point = readonly [x: number, y: number];

/** One stretch of a branch, starting where the previous one ends. */
export type BranchSegment = { controls: readonly Point[]; to: Point };

/** A jutsu's heading, with the boxes of the options that improve it. */
type BloodrightHub = { jutsuId: string; x: number; y: number; optionIds: string[] };

/** An option's box; y is its top edge and x its middle. */
type BloodrightNode = { optionId: string; x: number; y: number };

/** The path light takes between an option's box and the emblem, drawn from the emblem out. */
type BloodrightBranch = {
  optionId: string;
  start: Point;
  segments: BranchSegment[];
};

/**
 * Positions of a Bloodright picture: jutsu sit in rows of two above and below the emblem,
 * the ones with most options nearest to it, each with its options stacked behind it. Any
 * number of jutsu and options fits; the picture grows taller, never wider.
 */
export const bloodrightLayout = (
  jutsus: { id: string; name: string; optionIds: string[] }[],
): BloodrightLayout => {
  const hubHeight = jutsus.some(({ name }) => name.length > SHORT_NAME) ? 90 : 74;
  const sorted = [...jutsus].sort((a, b) => b.optionIds.length - a.optionIds.length);
  // Two jutsu balance as one above and one below; more pair up side by side.
  const perRow = sorted.length === 2 ? 1 : 2;
  const rows = Array.from({ length: Math.ceil(sorted.length / perRow) }, (_, index) =>
    sorted.slice(index * perRow, (index + 1) * perRow),
  );
  const above = rows.slice(0, Math.floor(rows.length / 2)).reverse();
  const below = rows.slice(above.length);
  const rowHeight = (row: typeof sorted) =>
    hubHeight +
    Math.max(...row.map(({ optionIds }) => optionIds.length)) *
      (BLOODRIGHT_NODE_HEIGHT + NODE_GAP) +
    ROW_GAP;
  const total = (side: typeof rows) =>
    side.reduce((sum, row) => sum + rowHeight(row), 0);
  const centerY = total(above) + BLOODRIGHT_EMBLEM_SPACE / 2 + EDGE_GAP;
  const layout: BloodrightLayout = {
    height: total(above) + total(below) + BLOODRIGHT_EMBLEM_SPACE + EDGE_GAP * 2,
    centerY,
    hubHeight,
    hubs: [],
    nodes: [],
    branches: [],
  };
  const place = (side: typeof rows, direction: -1 | 1) => {
    let edge = centerY + (direction * BLOODRIGHT_EMBLEM_SPACE) / 2;
    side.forEach((row, rowIndex) => {
      row.forEach((jutsu, column) => {
        const isSingle = row.length === 1;
        const lean = isSingle || column ? 1 : -1;
        const x = isSingle ? 50 : 50 + lean * 26;
        const lane = isSingle ? 76 : 50 + lean * 2.7;
        const hubY = edge + direction * (direction > 0 ? 23 : 49);
        layout.hubs.push({
          jutsuId: jutsu.id,
          x,
          y: direction > 0 ? edge : edge - hubHeight,
          optionIds: jutsu.optionIds,
        });
        const { start, trunk } = trunkTo([x, hubY], {
          lean,
          direction,
          centerY,
          isSingle,
          isOuter: rowIndex > 0,
        });
        jutsu.optionIds.forEach((optionId, index) => {
          const y =
            edge +
            direction *
              (hubHeight +
                index * (BLOODRIGHT_NODE_HEIGHT + NODE_GAP) +
                BLOODRIGHT_NODE_HEIGHT / 2);
          layout.nodes.push({ optionId, x, y: y - BLOODRIGHT_NODE_HEIGHT / 2 });
          const twig = index
            ? // Options behind the first are reached around it, along the lane beside its box.
              [
                line([isSingle ? 70 : 50 + lean * 8, hubY]),
                curve([lane, hubY], [lane, hubY + direction * 26]),
                line([lane, y - direction * 18]),
                curve([lane, y], [isSingle ? 72.5 : 50 + lean * 4, y]),
              ]
            : [line([x, y])];
          layout.branches.push({ optionId, start, segments: [...trunk, ...twig] });
        });
      });
      edge += direction * rowHeight(row);
    });
  };
  place(above, -1);
  place(below, 1);
  return layout;
};

/** SVG path data of a branch in a view box 100 units wide and as tall as the picture. */
export const branchPath = ({ start, segments }: BloodrightBranch) =>
  segments.reduce((path, { controls, to }) => {
    const command = controls.length === 2 ? "C" : controls.length === 1 ? "Q" : "L";
    return `${path}${command}${[...controls, to].map(([x, y]) => `${x} ${y}`).join(" ")}`;
  }, `M${start[0]} ${start[1]}`);

/** Points along a branch in pixels, from the option's box in to the emblem. */
export const branchPoints = ({ start, segments }: BloodrightBranch, width: number) => {
  const scaled = ([x, y]: Point): Point => [(x * width) / 100, y];
  const points: Point[] = [scaled(start)];
  let from = scaled(start);
  for (const segment of segments) {
    const curvePoints = [from, ...segment.controls.map(scaled), scaled(segment.to)];
    const steps = segment.controls.length ? CURVE_STEPS : 1;
    for (let step = 1; step <= steps; step++) {
      const point = bezierPoint(curvePoints, step / steps);
      const last = points.at(-1);
      if (last && Math.hypot(point[0] - last[0], point[1] - last[1]) > MIN_STEP)
        points.push(point);
    }
    from = scaled(segment.to);
  }
  return points.reverse();
};

/** The stem from the emblem to a jutsu's heading; outer rows run along the middle first. */
const trunkTo = (
  hub: Point,
  place: {
    lean: number;
    direction: number;
    centerY: number;
    isSingle: boolean;
    isOuter: boolean;
  },
): { start: Point; trunk: BranchSegment[] } => {
  const { lean, direction, centerY, isSingle, isOuter } = place;
  const [x, y] = hub;
  if (isSingle) return { start: [50, centerY], trunk: [line(hub)] };
  if (isOuter) {
    const stem = 50 + lean * 0.9;
    return {
      start: [stem, centerY],
      trunk: [
        line([stem, y - direction * 30]),
        curve([stem, y], [50 + lean * 8, y]),
        line(hub),
      ],
    };
  }
  return {
    start: [50 + lean * 4, centerY],
    trunk: [
      {
        controls: [
          [50 + lean * 8, centerY + direction * 80],
          [x, y - direction * 70],
        ],
        to: hub,
      },
    ],
  };
};

const line = (to: Point): BranchSegment => ({ controls: [], to });
const curve = (control: Point, to: Point): BranchSegment => ({
  controls: [control],
  to,
});

/** De Casteljau's algorithm, for lines and both Bézier degrees alike. */
const bezierPoint = (points: readonly Point[], t: number): Point => {
  let current = [...points];
  while (current.length > 1)
    current = current.slice(1).map((point, index) => {
      const previous = current[index] ?? point;
      return [
        previous[0] + (point[0] - previous[0]) * t,
        previous[1] + (point[1] - previous[1]) * t,
      ];
    });
  return current[0] ?? [0, 0];
};

/** Height of an option's box, in CSS pixels. */
export const BLOODRIGHT_NODE_HEIGHT = 80;
/** Room kept free for the emblem between the rows above and below it. */
export const BLOODRIGHT_EMBLEM_SPACE = 240;

export type BloodrightLayout = {
  height: number;
  centerY: number;
  hubHeight: number;
  hubs: BloodrightHub[];
  nodes: BloodrightNode[];
  branches: BloodrightBranch[];
};

const NODE_GAP = 13;
const ROW_GAP = 14;
const EDGE_GAP = 6;
/** Longer jutsu names wrap onto a second line beside another jutsu on narrow phones. */
const SHORT_NAME = 18;
const CURVE_STEPS = 14;
const MIN_STEP = 1;
