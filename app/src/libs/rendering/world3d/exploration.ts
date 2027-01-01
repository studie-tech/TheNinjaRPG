import {
  Box3,
  type Camera,
  Group,
  Line3,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MOUSE,
  type Object3D,
  Path,
  PerspectiveCamera,
  Raycaster,
  Shape,
  ShapeGeometry,
  TOUCH,
  Vector2,
  Vector3,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { SECTOR_WALK_STEP_MS, SECTOR_WIDTH } from "@/drizzle/constants";
import type {
  TravelSceneOptions,
  TravelSnapshot,
} from "@/libs/rendering/scenes/travel";
import { projectedHumanScale } from "@/libs/rendering/world3d/characterDetail";
import { WORLD_WATER_DROP } from "@/libs/rendering/world3d/terrain";
import type { createTravelJump } from "@/libs/rendering/world3d/travelJump";
import {
  adjacentFooting,
  clipFooting,
  type Footing,
  footingStep,
  insideTravelCell,
  type SectorFooting,
  sameTravelCell,
  type TravelCell,
  WORLD_HEX_RADIUS,
} from "@/libs/sector-map/footing";
import type { WindowNav } from "@/libs/sector-map/navigation";
import { polarDirection } from "@/libs/sector-map/world-grid";

/** A crossing must start on the correct edge along every axis it traverses. */
const sharesExit = (
  nav: WindowNav | null,
  marker: TravelCell,
  edge: TravelCell,
  landing: TravelCell,
) => {
  const from = nav?.offsetOf(marker.sector);
  const to = nav?.offsetOf(landing.sector);
  return (
    from &&
    to &&
    (from.dx === to.dx || marker.col === edge.col) &&
    (from.dy === to.dy || marker.row === edge.row)
  );
};

const walkSpeed = 3.6;
// Leave room for a pair of impulses inside the 60 samples per minute budget.
const shareInterval = 1050;
// Match the centre-to-centre distance covered by a single routed hex step.
const sprintSpeed = (Math.sqrt(3) * WORLD_HEX_RADIUS * 1000) / SECTOR_WALK_STEP_MS;

/** Keep input, tile handoff and precise stopping points independent of camera projection. */
export const createSectorWalker = (
  options: Pick<TravelSceneOptions, "onStep" | "onFooting" | "canBatchStep"> & {
    hasSector?: (sector: number) => boolean;
  },
  wake: () => void,
  blocked?: (from: SectorFooting, to: Footing) => boolean,
  standingOffset?: (cell: TravelCell) => Footing | undefined,
  walkIntoDoor?: (from: SectorFooting, to: Footing) => boolean,
  leap?: ReturnType<typeof createTravelJump>,
  steerSprint?: (from: SectorFooting, to: Footing) => Footing,
) => {
  const keys = new Set<string>();
  const velocity = { x: 0, z: 0 };
  let stick = { x: 0, z: 0 };
  let current: SectorFooting | undefined;
  let destination: SectorFooting | undefined;
  let crossing:
    | {
        from: SectorFooting;
        landing: SectorFooting;
        // Preserve location changes, patrol checks and border legs in order.
        queued: SectorFooting[];
        steps: number;
        requestedAt?: number;
      }
    | undefined;
  // Keep the first pending border at the centre of the streamed window.
  // Its neighbours include both the rollback position and the next landing.
  const previewSector = (sector: number) => {
    if (!crossing) return;
    if (crossing.landing.sector !== sector) return crossing.landing.sector;
    return crossing.queued.find((step) => step.sector !== sector)?.sector;
  };
  let dirtySince: number | undefined;
  let nextShare = 0;
  let nextWalkingSample = 0;
  let enteredOnFoot = false;
  let nextSprintStep = 0;
  const sendStep = (landing: SectorFooting, now: number) => {
    // Leave half a stride of timing tolerance for non-uniform frame intervals.
    nextSprintStep = keys.has("shift") ? now + 2.5 * SECTOR_WALK_STEP_MS : 0;
    options.onStep?.(landing);
  };
  let turnTarget: number | undefined;
  let retreat: SectorFooting | undefined;
  let heldPole = 0;
  let boundaryAt = -Infinity;
  const stop = () => {
    retreat = undefined;
    heldPole = 0;
    turnTarget = undefined;
    nextSprintStep = 0;
    keys.clear();
    velocity.x = velocity.z = 0;
    stick = { x: 0, z: 0 };
  };
  const release = (e: KeyboardEvent) => {
    const key = e.key.toLowerCase();
    if (!keys.delete(key)) return;
    if (key !== "q" && key !== "e") nextSprintStep = 0;
    wake();
  };
  // An idle map can deliver a throttled stop without advancing movement or drawing.
  const shareFooting = (
    snapshot: TravelCell & Pick<TravelSnapshot, "enabled" | "travelling">,
    now: number,
    moving = false,
  ) => {
    // A sprint's next tile carries its current arc. Reserve standalone packets
    // for slower movement and stops, with one advance for a double jump.
    const jumping = leap?.pending();
    if (
      (jumping
        ? now >= nextShare - shareInterval &&
          !(keys.has("shift") && (velocity.x || velocity.z))
        : dirtySince !== undefined &&
          now >= nextShare &&
          (!moving ||
            (now - dirtySince >= 160 &&
              (keys.has("shift") || now >= nextWalkingSample)))) &&
      snapshot.enabled &&
      !snapshot.travelling &&
      !crossing &&
      current &&
      sameTravelCell(current, snapshot)
    ) {
      const jump = leap?.takeSample();
      options.onFooting?.(jump ? { ...current, jump } : current);
      nextShare = Math.max(now, nextShare) + shareInterval;
      dirtySince = undefined;
    }
  };
  return {
    shareFooting,
    stop,
    release,
    key: (key: string) => {
      keys.add(key);
      wake();
    },
    turn: () => Number(keys.has("e")) - Number(keys.has("q")),
    steer: (input: Footing) => {
      stick = input;
      wake();
    },
    aim: (target?: SectorFooting) => {
      velocity.x = velocity.z = 0;
      destination = target;
      wake();
    },
    point: () => current,
    previewSector,
    isLanding: (cell: TravelCell) =>
      !!crossing && sameTravelCell(crossing.landing, cell),
    isMoving: () => !!(crossing || velocity.x || velocity.z),
    turnTarget: () => turnTarget,
    boundaryAt: () => boundaryAt,
    arrival: (sector: number, col: number, row: number) => {
      if (!crossing || !sameTravelCell(crossing.landing, { sector, col, row })) return;
      const { x, z } = crossing.landing;
      const jump = leap?.takeSample();
      if (jump) return { x, z, jump };
      if (
        crossing.requestedAt !== undefined &&
        crossing.steps === 1 &&
        !keys.has("shift")
      ) {
        // This move carries the offset. Give the next walking stride time to
        // cross another edge without spending the budget for a stop or jump.
        nextWalkingSample = crossing.requestedAt + shareInterval;
        return { x, z, walking: true };
      }
      return { x, z };
    },
    update: (
      snapshot: Pick<
        TravelSnapshot,
        | "sector"
        | "col"
        | "row"
        | "enabled"
        | "thirdPerson"
        | "walkingWithGuide"
        | "walkArea"
        | "travelling"
        | "nav"
        | "routeTarget"
      >,
      now: number,
      delta: number,
      yaw: number,
      routing = false,
    ) => {
      turnTarget = undefined;
      const { sector, col, row, travelling, nav } = snapshot;
      const marker = { sector, col, row };
      if (!snapshot.thirdPerson || !snapshot.enabled) stop();
      if (!travelling) enteredOnFoot = false;
      if (crossing && sameTravelCell(crossing.landing, marker)) {
        // The local marker caught up. Keep any distance already walked past the edge.
        enteredOnFoot = travelling === true;
        const arrived = crossing.landing;
        const across = crossing.from.sector !== sector;
        if (across) {
          dirtySince = now;
          nextWalkingSample = 0;
        }
        const { queued, steps } = crossing;
        let next = queued.shift();
        while (next && sameTravelCell(next, arrived)) next = queued.shift();
        if (across || next) nextSprintStep = 0;
        crossing = next
          ? { from: arrived, landing: next, steps: steps - 1, queued }
          : undefined;
      }
      const target = snapshot.routeTarget;
      const followingMarker =
        target?.sector === sector && target.x === col && target.y === row;
      // A sent step can be in flight before its local marker advances.
      // Only predict through a request made by this walker for this landing.
      const followingLanding =
        crossing?.requestedAt !== undefined &&
        travelling &&
        target?.sector === crossing.landing.sector &&
        target.x === crossing.landing.col &&
        target.y === crossing.landing.row;
      if (crossing) {
        const { from, landing, requestedAt } = crossing;
        // A diagonal corner is one stride, but the server crosses east/west first.
        const intermediate =
          followingLanding &&
          from.sector !== landing.sector &&
          sector !== from.sector &&
          sector !== landing.sector &&
          nav?.offsetOf(sector);
        const between =
          intermediate &&
          intermediate.dx === nav?.offsetOf(landing.sector)?.dx &&
          intermediate.dy === nav?.offsetOf(from.sector)?.dy;
        if (
          (!sameTravelCell(from, marker) && !between) ||
          (requestedAt === undefined &&
            (!followingMarker || !snapshot.enabled || !snapshot.thirdPerson)) ||
          (requestedAt !== undefined && !travelling && now - requestedAt >= 300)
        ) {
          // A correction, cancelled route or refused step invalidates its prediction.
          current = sameTravelCell(from, marker) ? from : undefined;
          crossing = undefined;
          nextWalkingSample = 0;
          dirtySince = undefined;
        }
      }
      if (!current || (!crossing && !sameTravelCell(current, marker))) {
        retreat = undefined;
        heldPole = 0;
        enteredOnFoot = false;
        nextWalkingSample = 0;
        current = { ...marker, x: 0, z: 0, ...standingOffset?.(marker) };
        dirtySince = undefined;
      }
      if (!snapshot.enabled || routing) {
        retreat = undefined;
        heldPole = 0;
        return false;
      }
      const cell = current;
      const right = Number(keys.has("d")) - Number(keys.has("a")) + stick.x;
      const back = Number(keys.has("s")) - Number(keys.has("w")) + stick.z;
      const steering = !!(right || back);
      if (steering) destination = undefined;
      const inputX = right * Math.cos(yaw) + back * Math.sin(yaw);
      const inputZ = back * Math.cos(yaw) - right * Math.sin(yaw);
      // A held key must not bounce against the cap. Accept a deliberate
      // change of heading immediately, including a turn with the stick.
      if (destination || (steering && heldPole * inputZ >= 0)) retreat = undefined;
      if (!steering || inputZ * heldPole >= 0) heldPole = 0;
      const goal =
        retreat ??
        (destination && sameTravelCell(cell, destination) ? destination : undefined);
      if (!goal && !travelling && !snapshot.routeTarget) destination = undefined;
      // Small heading errors must not turn a head-on sprint into a sideways shuffle.
      const headOn = heldPole && Math.abs(inputX) < 0.25 * Math.abs(inputZ);
      const dx = goal ? goal.x - current.x : headOn ? 0 : inputX;
      const dz = goal ? goal.z - current.z : heldPole ? 0 : inputZ;
      const length = Math.hypot(dx, dz);
      // The first frame after idle establishes the clock. Keep the input for a timed stride.
      if (delta === 0 && length > 0 && !crossing) return true;
      const pace =
        !retreat && (keys.has("shift") || (goal && !snapshot.walkingWithGuide))
          ? sprintSpeed
          : snapshot.walkingWithGuide
            ? 1.85
            : walkSpeed;
      const stride = pace * delta;
      const scale = length ? stride / Math.max(goal ? stride : 1, length) : 0;
      // Lose momentum before pushing off in the opposite direction. A tap still
      // lands exactly on its destination, including after a long frame.
      const reversing = velocity.x * dx + velocity.z * dz < 0;
      // Start the pivot during braking, while displacement still points backwards.
      if (reversing) turnTarget = Math.atan2(dx, dz);
      let ease = 1;
      if (!goal && delta < 0.1) {
        if (steering) ease = -Math.expm1(-(reversing ? 11 : 15) * delta);
        else {
          // A minimum braking force brings the trailing foot to rest in finite time.
          const magnitude = Math.max(0.03, Math.hypot(velocity.x, velocity.z));
          ease = Math.min(
            1,
            Math.max(-Math.expm1(-32 * delta), (14 * delta) / magnitude),
          );
        }
      }
      const rate = delta > 0 ? scale / delta : 0;
      velocity.x += (dx * rate - velocity.x) * ease;
      velocity.z += (dz * rate - velocity.z) * ease;
      if (Math.hypot(velocity.x, velocity.z) < 0.03) velocity.x = velocity.z = 0;
      let moving = !!(velocity.x || velocity.z);
      if (moving && delta > 0) {
        let point =
          goal && length <= stride
            ? { x: goal.x, z: goal.z }
            : { x: current.x + velocity.x * delta, z: current.z + velocity.z * delta };
        if (
          steerSprint &&
          steering &&
          keys.has("shift") &&
          !reversing &&
          leap?.grounded()
        )
          point = steerSprint(current, point);
        if (blocked?.(current, point)) {
          // Only deliberate input can enter, never a path probe, braking or a slide.
          if (
            steering &&
            current.sector === sector &&
            !reversing &&
            walkIntoDoor?.(current, point)
          ) {
            stop();
            shareFooting(snapshot, now, false);
            return !!crossing;
          }
          // Slide along a facade while keeping the player outside it.
          const alongX = { x: point.x, z: current.z };
          const alongZ = { x: current.x, z: point.z };
          if (goal) destination = undefined;
          if (dx && !blocked(current, alongX)) point = alongX;
          else if (dz && !blocked(current, alongZ)) point = alongZ;
          else point = current;
        }
        const outside = !insideTravelCell(point);
        const sprint = keys.has("shift") && !!options.canBatchStep;
        const landing =
          outside &&
          (!crossing ||
            ((crossing.steps < 3 || sprint) &&
              (crossing.requestedAt === undefined || followingLanding))) &&
          nav &&
          options.onStep &&
          (!travelling || followingLanding || (enteredOnFoot && followingMarker))
            ? adjacentFooting(nav, cell, point)
            : undefined;
        // Only run through a second border when the preview has real ground
        // and collision data on the far side. Never skip either admission.
        const border = landing && landing.sector !== cell.sector;
        const preview = border ? previewSector(sector) : undefined;
        if (
          landing &&
          snapshot.walkArea?.(landing) !== false &&
          (preview === undefined ||
            (sprint &&
              preview === cell.sector &&
              nav?.sectorAt(0, 0) === preview &&
              options.hasSector?.(landing.sector))) &&
          (!crossing || crossing.queued.length < SECTOR_WIDTH)
        ) {
          if (!crossing) {
            const batch =
              followingMarker &&
              landing.sector === sector &&
              keys.has("shift") &&
              now < nextSprintStep &&
              options.canBatchStep?.(landing, marker);
            if (!batch) nextSprintStep = 0;
            crossing = { from: current, steps: 1, landing, queued: [] };
          } else {
            // Only the unsent tail can be combined. Evaluate it from the last
            // retained waypoint, since a village street may change zones repeatedly.
            const { queued } = crossing;
            const origin =
              queued.at(-2) ?? (queued.length ? crossing.landing : crossing.from);
            const replace =
              (queued.length || crossing.requestedAt === undefined) &&
              origin.sector === cell.sector &&
              (landing.sector === cell.sector ||
                sharesExit(nav, origin, cell, landing)) &&
              options.canBatchStep?.(cell, origin, sprint ? landing : undefined) !==
                false;
            if (!replace) queued.push(landing);
            else if (queued.length) queued[queued.length - 1] = landing;
            else crossing.landing = landing;
            crossing.steps++;
            nextSprintStep = 0;
          }
          current = landing;
          dirtySince = undefined;
        } else {
          const next = outside ? clipFooting(point, current) : point;
          if (Math.hypot(next.x - current.x, next.z - current.z) > 0.00001) {
            current = { ...cell, ...next };
            dirtySince ??= now;
          } else if (!(outside && crossing && steering)) {
            // A wall or a closed edge can stop even held input. Let the scene rest.
            velocity.x = velocity.z = 0;
            moving = false;
          }
          if (outside && steering && !goal && !heldPole && nav) {
            const pole = polarDirection(cell.sector);
            if (
              pole &&
              cell.row === (pole > 0 ? nav.height - 1 : 0) &&
              footingStep(cell, point).dy === pole
            ) {
              // Step back within this same admitted hex. No crossing or route
              // mutation is needed and the normal controller shares the turn.
              retreat = {
                ...cell,
                ...clipFooting({ x: next.x * 0.65, z: pole * 0.75 }),
              };
              heldPole = pole;
              boundaryAt = now;
              velocity.x = velocity.z = 0;
              moving = true;
            }
          }
        }
      }
      if (goal && (length <= stride || !moving || (!destination && !retreat))) {
        retreat = undefined;
        destination = undefined;
        velocity.x = velocity.z = 0;
      }
      // Include this frame's stride before flushing a queued step. A reply
      // between frames must not turn the send frame into a stop at the edge.
      if (
        crossing &&
        crossing.requestedAt === undefined &&
        !travelling &&
        (now >= nextSprintStep || !keys.has("shift") || !moving)
      ) {
        crossing.requestedAt = now;
        sendStep(crossing.landing, now);
      }
      shareFooting(snapshot, now, moving);
      return moving || !!crossing;
    },
  };
};

/** Projection at the subject's depth, including off-axis actors and the reflected view. */
export const travelPixelsPerMetre = (
  camera: Camera,
  height: number,
  point: { x: number; y: number; z: number },
  upright = false,
) => {
  const scale = height * Math.abs(camera.projectionMatrix.elements[5]) * 0.5;
  const m = camera.matrixWorldInverse.elements;
  if (!(camera instanceof PerspectiveCamera))
    return upright ? scale * projectedHumanScale(Math.hypot(m[4], m[5])) : scale;
  const depth = -(m[2] * point.x + m[6] * point.y + m[10] * point.z + m[14]);
  // Retained objects behind the eye have no projected size. Keep their turn-around
  // detail proportional to range so a distant street cannot request full meshes.
  if (depth <= 0) {
    const eye = camera.position;
    return (
      scale / Math.max(1, Math.hypot(eye.x - point.x, eye.y - point.y, eye.z - point.z))
    );
  }
  const density = scale / Math.max(1, depth);
  if (!upright) return density;
  // A vertical step also changes depth. Include that perspective term for
  // travellers at the edge of the screen without projecting their skinned mesh.
  const x = m[0] * point.x + m[4] * point.y + m[8] * point.z + m[12];
  const y = m[1] * point.x + m[5] * point.y + m[9] * point.z + m[13];
  const slope = m[6] / depth;
  return density * projectedHumanScale(Math.hypot(m[4] + x * slope, m[5] + y * slope));
};

/** Orbit a chase target without feeding obstruction corrections back into the user's preferred distance. */
export const createChaseCamera = (
  canvas: HTMLCanvasElement,
  yaw: number,
  wake: () => void,
  cameraLimit?: (target: Vector3, eye: Vector3, framingProp?: boolean) => number,
  // Home plans can represent a larger estate in the same model-space footprint.
  {
    scale = 1,
    maxDistance = 116,
    joystick = false,
    pan = false,
    groundRadius,
  }: {
    scale?: number;
    maxDistance?: number;
    joystick?: boolean;
    /** Orbit a free ground-plane pivot instead of following a walking character. */
    pan?: boolean;
    /** Stable overview radius, or current coverage at the given focus while streaming. */
    groundRadius?: (target?: Vector3) => number;
  } = {},
) => {
  // Compose dialogue on the live camera while leaving the player's orbit intact.
  let framingSpeaker = 0;
  let speakerYaw: number | undefined;
  let measuredSpeaker: Object3D | undefined;
  let measuredProp: Object3D | undefined;
  let lowSpeaker: { height: number; length: number } | undefined;
  let speakerAspect = 0;
  let groupSize = 0;
  let groupYaw = 0;
  let distantShot = false;
  let propTilt = 0;
  const pivot = new Vector3(),
    face = new Vector3(),
    eye = new Vector3(),
    aim = new Vector3();
  const dialogueSightline = new Line3(eye, face);
  const chest = new Vector3(),
    closest = new Vector3();
  const streetFov = 49;
  const streetRadius = 6;
  const mapPitch = Math.atan2(40, 35);
  const mapFov = 32;
  const mapScale = 1.35;
  const mapReach = 32;
  const streetHeight = 2 * Math.tan((streetFov * Math.PI) / 360);
  const camera = new PerspectiveCamera(streetFov, 1, 0.06, 380);
  const portrait = new Vector2();
  camera.userData.portrait = portrait;
  const boom = new PerspectiveCamera();
  const radius = joystick ? 7 : 5;
  boom.position.set(
    radius * Math.sin(yaw),
    joystick ? 2.65 : 1.05,
    radius * Math.cos(yaw),
  );
  const orbit = new OrbitControls(boom, canvas);
  camera.userData.travelTarget = orbit.target;
  orbit.enablePan = pan;
  // Keep the infiltrator's feet and the edge of a nearby sight cone in frame.
  orbit.minDistance = joystick ? 3.8 : 2.4;
  orbit.maxDistance = maxDistance;
  orbit.zoomSpeed = 1.8;
  orbit.minPolarAngle = 0.36;
  orbit.maxPolarAngle = Math.PI * 0.49;
  orbit.rotateSpeed = 0.61;
  // OrbitControls swaps rotate and pan on Shift. Sprinting must keep the
  // same left drag, even though panning is disabled on the follow camera.
  let turnToQuarry = 0;
  let quarryAim = 0;
  const releaseQuarry = () => {
    turnToQuarry = 0;
    quarryAim = 0;
  };
  const prepareDrag = (event: PointerEvent) => {
    orbit.mouseButtons.LEFT = event.shiftKey ? MOUSE.PAN : MOUSE.ROTATE;
  };
  orbit.addEventListener("start", releaseQuarry);
  if (joystick) {
    // Single-pointer drags steer on a minigame field.
    orbit.mouseButtons.LEFT = null;
    orbit.mouseButtons.RIGHT = MOUSE.ROTATE;
    orbit.touches.ONE = null;
    orbit.touches.TWO = TOUCH.DOLLY_ROTATE;
    orbit.enabled = false;
  } else if (pan) {
    orbit.screenSpacePanning = false;
    orbit.mouseButtons.MIDDLE = MOUSE.ROTATE;
    orbit.listenToKeyEvents(canvas);
  } else canvas.addEventListener("pointerdown", prepareDrag, true);
  let clickToMove = false;
  const changed = () => {
    // At ten metres the player occupies about a fifth of the view. Use
    // requested zoom so a wall shortening the boom never changes controls.
    clickToMove = orbit.getDistance() >= (clickToMove ? 9 : 10);
    wake();
  };
  orbit.addEventListener("change", changed);
  const ray = new Raycaster(),
    direction = new Vector3();
  const lastTarget = new Vector3(Infinity, 0, 0),
    lastBoom = new Vector3();
  const crossingEye = new Vector3();
  let crossingStart: Vector3 | undefined;
  let crossingAspect = 0;
  const probe = new Vector3(),
    shoulder = new Vector3(),
    sight = new Vector3();
  let clearance = Infinity,
    lift = 0,
    desiredLift = 0,
    rush = 0,
    corner = 0,
    zoomLimit = maxDistance,
    reach = orbit.getDistance(),
    distance = Infinity,
    room = 1,
    previous = 0,
    checked = -Infinity;
  return {
    camera,
    orbit,
    target: orbit.target,
    /** Fit a vertical span at the nearest point of a formation as zoom changes lens and boom length. */
    fitDistance: (height: number, depth: number) => {
      let radius = depth + height / streetHeight;
      for (let i = 0; i < 3; i++) {
        const overhead = MathUtils.smoothstep(radius, streetRadius, mapReach);
        const fov = MathUtils.lerp(streetFov, mapFov, overhead);
        radius =
          (depth + height / (2 * Math.tan(MathUtils.degToRad(fov / 2)))) /
          MathUtils.lerp(1, mapScale, overhead);
      }
      return MathUtils.clamp(radius, orbit.minDistance, orbit.maxDistance);
    },
    setEnabled: (enabled: boolean) => {
      orbit.enabled = enabled;
    },
    yaw: () => orbit.getAzimuthalAngle(),
    clickToMove: () => clickToMove,
    sprintIntensity: () => rush,
    dialogueFocus: () => framingSpeaker,
    // A wall can put the chosen shot well off the listener's axis. Keep the
    // actor looking just beside the lens in that case, using the settled shot
    // rather than chasing the moving camera during the cut.
    speakerFacing: (x: number, z: number, yaw: number) => {
      if (speakerYaw === undefined) return yaw;
      if (groupSize && pivot.x === x && pivot.z === z) return groupYaw;
      if (face.x !== x || face.z !== z) return yaw;
      const view = Math.atan2(eye.x - x, eye.z - z);
      const offset =
        MathUtils.euclideanModulo(yaw - view + Math.PI, 2 * Math.PI) - Math.PI;
      const angle = lowSpeaker ? 0.48 : 0.14;
      return view + MathUtils.clamp(offset, -angle, angle);
    },
    /** Keep other bodies out of the close-up without changing their world positions. */
    obscuresSpeaker: (foot: Vector3) => {
      if (framingSpeaker < 0.8) return false;
      chest.copy(foot).y += lowSpeaker?.height ?? 1.45;
      dialogueSightline.closestPointToPoint(chest, true, closest);
      const clearance = lowSpeaker ? 0.35 + lowSpeaker.length / 2 : 0.55;
      return chest.distanceToSquared(closest) < clearance ** 2;
    },
    // A substantial change in radius can carry the camera through a whole detail tier.
    zoomingOut: () => Math.min(orbit.getDistance(), zoomLimit) > reach * 1.25,
    // Bound the final distance by going via the orbit target. Only actors close
    // enough for a full silhouette at any heading can skip a temporary upgrade.
    approachPixelsPerMetre: (
      point: { x: number; y: number; z: number },
      height: number,
    ) => {
      const requested = orbit.getDistance();
      if (requested >= reach || requested > streetRadius) return 0;
      const offset = Math.hypot(
        point.x - orbit.target.x,
        point.y - orbit.target.y,
        point.z - orbit.target.z,
      );
      return height / (streetHeight * (requested + offset));
    },
    rotate: (direction: number, seconds: number) => {
      releaseQuarry();
      orbit.rotateLeft(direction * seconds * 2.2);
    },
    releaseQuarry,
    /** Leave room beside the hunter's shoulder, including for a small animal one tile away. */
    faceQuarry: (
      hunter: { x: number; y: number; z: number },
      target: { x: number; y: number; z: number },
      actors?: Iterable<{ root: { position: Vector3; visible: boolean } }>,
      scenery?: (target: Vector3, eye: Vector3) => number,
      trailhead = false,
    ) => {
      const dx = hunter.x - target.x,
        dz = hunter.z - target.z;
      const bearing = Math.atan2(dx, dz);
      const angle = orbit.getAzimuthalAngle() - bearing;
      const shortest = Math.atan2(Math.sin(angle), Math.cos(angle));
      const range = Math.hypot(dx, dz);
      const shoulderAngle = (width: number) =>
        Math.sign(shortest || 1) * Math.atan2(width, range);
      let offset = shoulderAngle(1.05);
      quarryAim = 0;
      // Choose a clear shoulder once. Nearby players keep their actual footing.
      if (actors || cameraLimit || scenery) {
        const pivot = new Vector3(hunter.x, hunter.y + 1.25 * scale, hunter.z);
        // A visible trailhead needs no adjustment before the player starts tracking.
        if (
          trailhead &&
          (cameraLimit?.(orbit.target, camera.position, true) ?? 1) >= 0.999
        )
          return;
        const shot = (turn: number) => {
          const view = new Vector3()
            .setFromSphericalCoords(
              orbit.getDistance() * scale,
              orbit.getPolarAngle(),
              bearing + turn,
            )
            .add(pivot);
          const subject = new Vector3(
            target.x,
            trailhead ? target.y : target.y + 0.9 * scale,
            target.z,
          );
          // Test both sightlines against the same walls and crowns as a conversation.
          const clearance = (point: Vector3) =>
            Math.min(
              cameraLimit?.(point, view, true) ?? 1,
              scenery?.(point, view) ?? 1,
            );
          // A footprint is on the ground, below the crown. The hunter needs the full clearance.
          const subjectView =
            trailhead && cameraLimit ? cameraLimit(subject, view) : clearance(subject);
          // A crown beside the hunter can hang across their face even though
          // its trunk is behind them. Allow a metre beyond a stationary sign.
          const behind = trailhead
            ? new Vector3().subVectors(pivot, view).setY(0).setLength(scale).add(pivot)
            : pivot;
          const visible = Math.min(clearance(behind), subjectView);
          return {
            turn,
            visible,
            subjectView,
            // When foliage covers both sides, favour a clear path past the bark.
            solid: visible < 1 && cameraLimit ? cameraLimit(subject, view) : 1,
            line: new Line3(view.setY(0), subject.setY(0)),
            clearance: 0.65 ** 2,
          };
        };
        const shots = [shot(offset), shot(-offset)];
        // A tree immediately behind the hunter can cover both shoulders. A
        // close animal fills the edge of a phone, so limit a wider turn to
        // two thirds of its range and require an unobstructed view.
        const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
        const narrow = aspect < 0.65;
        const width = MathUtils.clamp(3 * aspect, 1.68, 2.7);
        if (
          shots.every((s) => s.visible < 1) &&
          (!narrow || width <= (range * 2) / 3)
        ) {
          const wider = shoulderAngle(width);
          const sides = [shot(wider), shot(-wider)];
          if (!narrow || sides.some((side) => side.visible === 1)) shots.push(...sides);
          else if (shots.every((side) => side.subjectView < 1)) {
            // A gap between overlapping crowns may reveal the quarry while
            // the hunter remains under branches. Prefer the tighter framing.
            const gap = shoulderAngle(1.44);
            for (const pair of [[shot(gap), shot(-gap)], sides]) {
              const clear = pair.filter((side) => side.subjectView === 1);
              if (!clear.length) continue;
              shots.push(...clear);
              break;
            }
          }
        }
        if (trailhead && shots.every((shot) => shot.visible < 1)) {
          // No animal is present yet. Look back across the sign from either adjoining hex.
          const side = (2 * Math.PI) / 3;
          shots.push(shot(side), shot(-side));
          if (shots.every((shot) => shot.visible < 1)) return;
        }
        const body = new Vector3();
        const nearest = new Vector3();
        for (const { root } of actors ?? []) {
          const { x, z } = root.position;
          if (
            !root.visible ||
            root.position === hunter ||
            (x - target.x) ** 2 + (z - target.z) ** 2 < 0.04
          )
            continue;
          body.set(x, 0, z);
          for (const candidate of shots) {
            candidate.line.closestPointToPoint(body, true, nearest);
            candidate.clearance = Math.min(
              candidate.clearance,
              nearest.distanceToSquared(body),
            );
          }
        }
        // A passing player must not push the camera into a tree or wall.
        offset = shots.reduce((best, candidate) => {
          if (candidate.solid !== best.solid)
            return candidate.solid > best.solid ? candidate : best;
          if (candidate.visible !== best.visible)
            return candidate.visible > best.visible ? candidate : best;
          return candidate.clearance > best.clearance ? candidate : best;
        }).turn;
        // A wide shoulder can put a tall creature outside a portrait frame.
        // Aim between the two figures without moving the eye back into foliage.
        if (!trailhead && narrow && Math.abs(offset) > Math.abs(shoulderAngle(1.05))) {
          const angle = Math.atan2(
            range * Math.sin(offset),
            orbit.getDistance() * scale + range * Math.cos(offset),
          );
          const edge = Math.atan(0.3 * aspect * streetHeight);
          quarryAim = MathUtils.clamp(angle, -edge, edge) - angle;
        }
      }
      const turn = shortest - offset;
      turnToQuarry = Math.atan2(Math.sin(turn), Math.cos(turn));
    },
    follow: (
      foot: { x: number; y: number; z: number },
      now: number,
      obstacles: ((target: Vector3, reach: number) => Object3D[]) | undefined,
      reducedMotion = false,
      speed = 0,
      liftAboveGround = 0,
      speaker?: Vector3,
      site?: {
        root: { position: Vector3 };
        closeUp: boolean;
        detailScale?: number;
        detailFocus?: number;
        /** Give moving actors room to enter and leave the shot. */
        isCrossing?: boolean;
        runIn?: Vector3;
        progress?: number;
      },
      postYaw?: number,
      heldModel?: Object3D,
      company = 0,
      speakerProp?: Object3D,
    ) => {
      if (!site?.runIn) crossingStart = undefined;
      const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight) || 1;
      const dt = Math.min(0.1, Math.max(0, now - previous) / 1000);
      if (turnToQuarry || quarryAim) {
        if (speaker || site || speed > 0) releaseQuarry();
        else if (turnToQuarry) {
          const step =
            reducedMotion || Math.abs(turnToQuarry) < 0.003
              ? turnToQuarry
              : turnToQuarry * -Math.expm1(-10 * dt);
          orbit.rotateLeft(step);
          turnToQuarry -= step;
        }
      }
      direction.subVectors(boom.position, orbit.target);
      // Keep the map steady over a vault at tactical zoom. Up close, track
      // vertical motion quickly so the character stays in frame on descent.
      const focusY =
        foot.y +
        (pan ? 0 : 1.25 * scale) -
        liftAboveGround * MathUtils.smoothstep(reach, 9, 29);
      const snap =
        reducedMotion ||
        !previous ||
        (orbit.target.x - foot.x) ** 2 +
          (orbit.target.z - foot.z) ** 2 +
          (orbit.target.y - focusY) ** 2 >
          20;
      // At full pace the walking follow delay can put a sideways sprint off screen.
      const sprint = MathUtils.smoothstep(speed, walkSpeed * 1.5, sprintSpeed * 0.8);
      const blend = snap ? 1 : -Math.expm1(-(23 + 40 * sprint) * dt);
      orbit.target.x += (foot.x - orbit.target.x) * blend;
      orbit.target.z += (foot.z - orbit.target.z) * blend;
      orbit.target.y +=
        (focusY - orbit.target.y) *
        (snap ? 1 : -Math.expm1(-(liftAboveGround ? 26 : 13) * dt));
      const following =
        Math.abs(orbit.target.y - focusY) +
          Math.abs(orbit.target.x - foot.x) +
          Math.abs(orbit.target.z - foot.z) >
        0.001;
      boom.position.copy(orbit.target).add(direction);
      if (groundRadius) {
        // Project the far corner of the overview onto the lowest ground plane.
        // Its radius covers every yaw, including diagonal views on wide screens.
        if (!previous || camera.aspect !== aspect) {
          const slope = Math.tan(MathUtils.degToRad(mapFov / 2));
          corner =
            (slope * Math.hypot(aspect, 1 / Math.sin(mapPitch))) /
            (1 - slope / Math.tan(mapPitch));
          orbit.maxDistance = MathUtils.clamp(
            groundRadius() / corner / mapScale,
            mapReach,
            maxDistance,
          );
          direction.clampLength(0, orbit.maxDistance);
          boom.position.copy(orbit.target).add(direction);
        }
        // Keep the requested zoom while new ground arrives, then ease back out.
        const height = orbit.target.y + WORLD_WATER_DROP;
        const radius =
          Math.min(groundRadius(), groundRadius(orbit.target)) -
          height / Math.tan(mapPitch);
        zoomLimit = MathUtils.clamp(
          (radius / corner - height / Math.sin(mapPitch)) / mapScale,
          mapReach,
          maxDistance,
        );
      }
      const requested = Math.min(direction.length(), zoomLimit);
      const elapsed = Math.max(0, now - previous) / 1000;
      reach =
        reducedMotion || Math.abs(requested - reach) < 0.01
          ? requested
          : MathUtils.damp(reach, requested, 15, elapsed);
      // The same orbit opens into a high, flatter view. Keep the player at the
      // centre and use the same heading for picking and walking at every scale.
      reach = Math.min(reach, zoomLimit);
      const overhead = MathUtils.smoothstep(reach, streetRadius, mapReach);
      // Use requested zoom, so a wall pushing the camera in cannot trigger a burst.
      const close = 1 - MathUtils.smoothstep(reach, streetRadius, 12);
      const target = sprint * close;
      rush =
        reducedMotion || !close
          ? 0
          : MathUtils.damp(rush, target, target > rush ? 14 : 9, dt);
      if (rush < 0.001) rush = 0;
      const landmark = site?.root.position;
      const subject = speaker ?? landmark;
      if (!speaker) {
        speakerYaw = undefined;
        measuredProp = undefined;
        measuredSpeaker = undefined;
        lowSpeaker = undefined;
      }
      const goal = subject ? 1 : 0;
      // A Mission Hall briefing can open from across the village. Cut both ways
      // beyond street range so the camera never flies through the intervening buildings.
      if (subject) {
        distantShot = subject.distanceToSquared(orbit.target) > streetRadius ** 2;
        propTilt =
          landmark && !site?.isCrossing ? Math.max(0, 1.08 - aspect) * 0.25 : 0;
        if (site?.closeUp) propTilt = Math.min(propTilt, 0.085);
      }
      framingSpeaker =
        reducedMotion || distantShot
          ? goal
          : MathUtils.damp(framingSpeaker, goal, 9, dt);
      if (Math.abs(framingSpeaker - goal) < 0.001) framingSpeaker = goal;
      const fov = MathUtils.lerp(
        MathUtils.lerp(streetFov, mapFov, overhead) + 6 * rush,
        (speaker || portrait.x) && !site && aspect > 1 ? 36.5 : 38,
        framingSpeaker,
      );
      const length = reach * MathUtils.lerp(1, mapScale, overhead) * scale;
      const near = (0.06 + overhead * (1 - framingSpeaker)) * scale;
      if (camera.aspect !== aspect || camera.fov !== fov || camera.near !== near) {
        camera.aspect = aspect;
        camera.fov = fov;
        camera.near = near;
        camera.updateProjectionMatrix();
      }
      const pitch = MathUtils.lerp(
        Math.PI / 2 - orbit.getPolarAngle(),
        mapPitch,
        overhead,
      );
      direction.setFromSphericalCoords(
        length,
        Math.PI / 2 - pitch,
        orbit.getAzimuthalAngle(),
      );
      const overlook = MathUtils.smoothstep(reach, 7, 17);
      if (overlook === 1 || !obstacles) {
        clearance = Infinity;
        desiredLift = 0;
        checked = -Infinity;
      } else if (
        now - checked > 400 ||
        lastTarget.distanceToSquared(orbit.target) > 0.008 ||
        lastBoom.distanceToSquared(direction) > 0.008
      ) {
        const firstView = checked === -Infinity;
        checked = now;
        lastTarget.copy(orbit.target);
        const meshes = obstacles(orbit.target, length + 0.5);
        let yaw = orbit.getAzimuthalAngle();
        ray.far = length + 0.2;
        const freeDistance = (angle: number, heading: number) => {
          probe.setFromSphericalCoords(1, Math.PI / 2 - angle, heading);
          ray.set(orbit.target, probe);
          const hit = ray.intersectObjects(meshes, true)[0];
          let free = hit ? Math.max(0.65, hit.distance - 0.2) : length;
          // A single centre ray can miss a nearby corner that hides half the player.
          for (const side of [-0.28, 0.28]) {
            if (free < Math.min(3, length)) break;
            shoulder.set(side * Math.cos(heading), 0, -side * Math.sin(heading));
            sight.copy(probe).multiplyScalar(length).sub(shoulder).normalize();
            ray.set(shoulder.add(orbit.target), sight);
            const obstruction = ray.intersectObjects(meshes, true)[0];
            if (obstruction)
              free = Math.min(free, Math.max(0.65, obstruction.distance - 0.2));
          }
          return free;
        };
        clearance = freeDistance(pitch, yaw);
        desiredLift = 0;
        // Start on an open side of the street. After entry only the player turns the view.
        if (firstView && previous === 0 && clearance < 3) {
          for (const turn of [1, -1, 2, -2, 3]) {
            const heading = yaw + (turn * Math.PI) / 3;
            const free = freeDistance(pitch, heading);
            if (free < 3) continue;
            yaw = heading;
            clearance = free;
            direction.setFromSphericalCoords(length, Math.PI / 2 - pitch, yaw);
            boom.position.copy(orbit.target).add(direction);
            orbit.update();
            break;
          }
        }
        lastBoom.copy(direction);
        // Lift above low terrain steps before shortening the camera arm.
        const highPitch = 1.52;
        for (const extra of [0.32, 0.65, 0.86, highPitch]) {
          // A tall wall right behind the player can leave only an overhead
          // view. Check that sightline for roofs before lifting any higher.
          const minimum = extra === highPitch ? 2 : 3;
          if (clearance >= Math.min(minimum, length)) break;
          const angle = Math.min(highPitch, pitch + extra);
          const free = freeDistance(angle, yaw);
          if (free > clearance) {
            clearance = free;
            desiredLift = angle - pitch;
          }
          if (angle >= highPitch) break;
        }
      }
      lift =
        reducedMotion || desiredLift > lift || lift - desiredLift < 0.001
          ? desiredLift
          : MathUtils.damp(lift, desiredLift, 12, elapsed);
      const available = MathUtils.lerp(
        Math.min(length, Math.max(0.85, clearance)),
        length,
        overlook,
      );
      distance =
        reducedMotion || reach !== requested || overlook > 0
          ? available
          : Math.min(available, distance + elapsed * 9);
      previous = now;
      direction.setFromSphericalCoords(
        distance,
        Math.PI / 2 - pitch - lift * (1 - overlook),
        orbit.getAzimuthalAngle(),
      );
      // Rise beside a facade or trunk as horizontal room runs out. Keep the requested
      // heading, and ease back to the player's zoom once the corner clears.
      // Keep rising beside tall roofs until the map camera can clear them.
      const rooftop = MathUtils.smoothstep(reach, 15, 27);
      const limit =
        cameraLimit && rooftop < 1
          ? cameraLimit(orbit.target, probe.copy(orbit.target).add(direction))
          : 1;
      const availableRoom = MathUtils.lerp(limit, 1, rooftop);
      room =
        reducedMotion || snap
          ? availableRoom
          : Math.min(availableRoom, room + elapsed * 1.8);
      if (room < 1) {
        direction.multiplyScalar(room);
        const framing = Math.min(
          distance,
          3.35 * scale + Math.max(0, distance - streetRadius * scale),
        );
        // Start rising before the player would fill the frame. The gradual
        // change in pitch avoids a jolt when the orbit grazes a corner.
        const lateral = Math.hypot(direction.x, direction.z);
        const rise = 1 - MathUtils.smoothstep(lateral, 0, framing * 1.35);
        direction.y = Math.max(direction.y, framing * rise);
      }
      camera.position.copy(orbit.target).add(direction);
      if (speaker) {
        // A remote listener may be on the other side of a village wall. Find an
        // open shoulder on the listener's side once while both positions hold.
        const yaw = postYaw ?? Math.atan2(foot.x - speaker.x, foot.z - speaker.z);
        // A post's model may finish loading after the conversation opens.
        if (measuredProp !== speakerProp?.children[0]) {
          measuredProp = speakerProp?.children[0];
          speakerYaw = undefined;
        }
        // A low creature may sit entirely below a human portrait. Sample its
        // posed mesh on entry so idle animation never rocks the camera.
        if (heldModel !== measuredSpeaker || company !== groupSize) {
          groupSize = company;
          measuredSpeaker = heldModel;
          lowSpeaker = undefined;
          speakerYaw = undefined;
          if (heldModel && !company) {
            heldModel.updateWorldMatrix(true, true);
            const { min, max } = new Box3().setFromObject(heldModel, true);
            if (max.y > min.y && max.y < speaker.y + 1.3) {
              lowSpeaker = {
                height: (min.y + max.y) / 2 - speaker.y,
                length: Math.max(max.x - min.x, max.z - min.z),
              };
            }
          }
        }
        // Stacked replies on a phone need the extra lift beneath a low companion.
        if (lowSpeaker) propTilt = aspect < 1 ? 0.17 : 0.14;
        // Frame the space between a pair. A third actor balances the opposite side.
        const offset = company === 1 ? 0.5 : 0;
        if (company) propTilt = aspect < 1 ? 0.12 : 0.08;
        probe.set(
          speaker.x,
          speaker.y + (company ? 0.98 : (lowSpeaker?.height ?? 1.34)),
          speaker.z,
        );
        if (speakerYaw !== yaw || !pivot.equals(probe) || speakerAspect !== aspect) {
          speakerAspect = aspect;
          speakerYaw = yaw;
          pivot.copy(probe);
          const range = company
            ? Math.max(4.85, (company === 1 ? 3.2 : 4.8) / aspect)
            : lowSpeaker
              ? Math.max(2.4, (1.8 * lowSpeaker.length) / Math.min(aspect, 0.7))
              : 2.02;
          const rise = company
            ? 0.9
            : lowSpeaker
              ? lowSpeaker.height + range * 0.38
              : 1.65;
          const first = company ? 0 : lowSpeaker ? 0.56 : 0.26;
          // A portrait shot may have to back through a doorway to fit the cast.
          // Try the far side of the group before accepting an obstructed view.
          const turns = [first, -0.26, 0.6, -0.6, 0.92, -0.92, 1.22, -1.22];
          if (company) turns.push(1.6, -1.6, 2, -2, 2.5, -2.5, Math.PI);
          // Mission scenery lives outside the sector obstacle index. Probe it
          // only while composing this shot and only as far as the subject.
          speakerProp?.updateWorldMatrix(true, true);
          const propBlocks = (from: Vector3, to: Vector3) => {
            if (!speakerProp) return false;
            ray.set(to, sight.subVectors(from, to).normalize());
            ray.far = from.distanceTo(to);
            return ray.intersectObject(speakerProp).length > 0;
          };
          const clearView = (from: Vector3, to: Vector3) =>
            (!cameraLimit || cameraLimit(from, to, true) === 1) &&
            !propBlocks(from, to);
          let best = -1;
          for (const turn of turns) {
            const angle = yaw + turn;
            const right = probe.set(Math.cos(angle), 0, -Math.sin(angle));
            aim.copy(pivot).addScaledVector(right, offset);
            chest
              .setFromCylindricalCoords(range, angle, rise)
              .add(company ? aim : speaker);
            const clear = clearView(pivot, chest);
            // Guests need standing room and an unobstructed line to the lens.
            let score = clear ? 1 : 0;
            if (clear) {
              for (let i = 0; i < company; i++) {
                shoulder.copy(pivot).addScaledVector(right, i === 0 ? 1 : -1);
                if (clearView(pivot, shoulder) && clearView(shoulder, chest)) score++;
              }
            }
            // Prefer a clear span between actors. A narrow gatepost can split
            // the group without blocking the centre of either face.
            if (company && speakerProp && score === company + 1) {
              for (let x = company === 1 ? 0.25 : -0.75; x < 1; x += 0.25) {
                if (propBlocks(shoulder.copy(pivot).addScaledVector(right, x), chest)) {
                  score -= 0.5;
                  break;
                }
              }
            }
            if (score <= best) continue;
            best = score;
            groupYaw = angle;
            face.copy(aim);
            eye.copy(chest);
            if (score === company + 1) break;
          }
        }
      } else if (landmark && site?.closeUp) {
        // Leave room above portrait dialogue without cropping tall props.
        // Raise the eye for wide props to keep the player out of shot.
        const yaw = Math.atan2(foot.x - landmark.x, foot.z - landmark.z);
        const size = site.detailScale ?? 1;
        // A raised subject needs the same clearance above the sill in landscape.
        const heightScale = site.detailFocus === undefined ? 1 : size;
        face.copy(landmark).y += site.detailFocus ?? 0.18;
        eye
          .setFromCylindricalCoords(
            Math.max((1.55 + propTilt * 7) * heightScale, (1.13 * size) / aspect),
            yaw + 0.34,
            0.86 * size,
          )
          .add(landmark);
      } else if (landmark && site?.runIn) {
        // A fixed eye pans with the pup, then holds on the courier. Checking
        // both ends and the middle avoids swinging through scenery mid-shot.
        const start = site.runIn;
        const heading = Math.atan2(start.x - landmark.x, start.z - landmark.z);
        const progress = site.progress ?? 0;
        face.copy(landmark).lerp(start, (1 - progress) * (aspect < 1 ? 0.96 : 0.8));
        face.y += 0.64 + Math.max(0, progress - 1);
        if (start !== crossingStart || aspect !== crossingAspect) {
          crossingStart = start;
          crossingAspect = aspect;
          let best = -1;
          const angle = aspect < 1 ? 0.7 : 1.4;
          const radius = Math.max(5.8, Math.min(8.5, 3.5 / aspect));
          for (const turn of [angle, -angle, 0.28, -0.28, 0]) {
            eye
              .setFromCylindricalCoords(radius, heading + Math.PI + turn, 2.4)
              .add(landmark);
            let clear = 1;
            for (const t of [-0.5, 0, 0.33, 0.67, 1]) {
              probe.copy(landmark).lerp(start, t);
              probe.y += 0.6;
              clear = Math.min(clear, cameraLimit?.(probe, eye, true) ?? 1);
            }
            if (clear > best) {
              best = clear;
              crossingEye.copy(eye);
            }
            if (clear === 1) break;
          }
        }
        eye.copy(crossingEye);
      } else if (landmark) {
        // Frame the player and the actual prop above the dialogue. Narrow screens
        // look along the approach so the gap between them takes less screen width.
        // In portrait a moving subject needs the width of the shot to itself.
        const track = site?.isCrossing && aspect < 1;
        face.copy(landmark).lerp(foot, track ? 0.04 : 0.45);
        face.y += 0.36;
        const yaw = Math.atan2(foot.x - landmark.x, foot.z - landmark.z);
        const angle = MathUtils.clamp(aspect * 0.82, 0.34, 1.18);
        const distance = track
          ? 7.8
          : (site?.isCrossing ? 2.5 : 0) +
            Math.max(
              5.3,
              (Math.hypot(foot.x - landmark.x, foot.z - landmark.z) * Math.sin(angle) +
                2.4) /
                (0.62 * aspect),
            );
        const height = distance * 0.52;
        // A wall can hide both shoulders. Try looking back from the other side
        // of the prop before lifting the camera over the clearest line of sight.
        let bestClearance = 0;
        let heading = yaw + angle;
        probe.copy(foot);
        for (let side = 0; side < 4; side++) {
          const view = yaw + (side % 2 ? -angle : angle) + (side >= 2 ? Math.PI : 0);
          eye.setFromCylindricalCoords(distance, view, height).add(face);
          if (!cameraLimit) break;
          const visible = cameraLimit(landmark, eye, true);
          if (visible <= bestClearance) continue;
          const clearance = track
            ? visible
            : Math.min(visible, cameraLimit(probe, eye, true));
          if (clearance > bestClearance) {
            bestClearance = clearance;
            heading = view;
          }
          if (bestClearance === 1) break;
        }
        if (cameraLimit && bestClearance < 1) {
          // A slight offset preserves the heading when every side is blocked.
          const arm = distance * Math.max(bestClearance, 0.001);
          eye
            .setFromCylindricalCoords(
              arm,
              heading,
              Math.sqrt(distance ** 2 + height ** 2 - arm ** 2),
            )
            .add(face);
        }
      }
      if (framingSpeaker) camera.position.lerp(eye, framingSpeaker);
      // A speaker can stand between trees on every shoulder. Clear the view only
      // along the final close-up, never across the flight to a distant post.
      const depth = speaker || site?.runIn ? eye.distanceTo(face) : 0;
      camera.userData.speakerDepth =
        depth * MathUtils.smoothstep(framingSpeaker, 0.7, 1);
      // Share the focal plane and the final part of the camera ease. Crossing
      // shots and location clues need the entire path in focus.
      if (site || lowSpeaker || !framingSpeaker) portrait.set(0, 0);
      else {
        if (speaker) portrait.x = depth;
        if (portrait.x) portrait.y = MathUtils.smoothstep(framingSpeaker, 0.76, 1);
      }
      camera.lookAt(
        framingSpeaker
          ? aim.copy(orbit.target).lerp(face, framingSpeaker)
          : orbit.target,
      );
      // Tilt in camera space so even the overhead view clears the portrait dialogue
      // without flipping the horizon or moving the eye through an obstacle.
      if (framingSpeaker && propTilt) camera.rotateX(-framingSpeaker * propTilt);
      if (quarryAim) camera.rotateY(quarryAim);
      camera.updateMatrixWorld(true);
      return (
        framingSpeaker !== goal ||
        !!turnToQuarry ||
        lift !== desiredLift ||
        following ||
        distance < available ||
        room < availableRoom ||
        reach !== requested ||
        rush > 0
      );
    },
    dispose: () => {
      canvas.removeEventListener("pointerdown", prepareDrag, true);
      orbit.removeEventListener("start", releaseQuarry);
      orbit.removeEventListener("change", changed);
      orbit.dispose();
    },
  };
};

/** A small floor compass keeps the player and their heading readable above the rooftops. */
export const createTravelCompass = () => {
  const group = new Group();
  const ring = (
    radius: number,
    hole: number,
    tip: number,
    angle: number,
    color: string,
    order: number,
  ) => {
    const shape = new Shape();
    const front = Math.PI * 1.5;
    shape.absarc(0, 0, radius, front + angle, front + 2 * Math.PI - angle, false);
    shape.lineTo(0, -tip);
    shape.closePath();
    const centre = new Path();
    centre.absarc(0, 0, hole, 0, Math.PI * 2, true);
    shape.holes.push(centre);
    const mesh = new Mesh(
      new ShapeGeometry(shape, 24),
      new MeshBasicMaterial({
        color,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        fog: false,
        toneMapped: false,
      }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.renderOrder = order;
    group.add(mesh);
    return mesh;
  };
  const border = ring(13, 8, 21, 0.44, "#30241d", 10);
  const gold = ring(12, 9, 19, 0.36, "#ffda79", 11);
  group.visible = false;
  return {
    group,
    update: (foot: { x: number; y: number; z: number }, yaw: number, scale: number) => {
      const opacity = 1 - MathUtils.smoothstep(scale, 14, 26);
      group.visible = opacity > 0 && scale > 0;
      if (!group.visible) return;
      border.material.opacity = gold.material.opacity = opacity;
      group.position.set(foot.x, foot.y + 0.05, foot.z);
      group.rotation.y = yaw;
      group.scale.setScalar(1 / scale);
    },
    dispose: () => {
      group.removeFromParent();
      for (const mesh of [border, gold]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  };
};
