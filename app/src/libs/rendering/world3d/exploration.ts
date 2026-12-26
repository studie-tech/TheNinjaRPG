import {
  type Camera,
  Group,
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
  Vector3,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { SECTOR_WALK_STEP_MS } from "@/drizzle/constants";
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
  insideTravelCell,
  type SectorFooting,
  sameTravelCell,
  type TravelCell,
  WORLD_HEX_RADIUS,
} from "@/libs/sector-map/footing";
import type { WindowNav } from "@/libs/sector-map/navigation";
import { chebyshevDistance } from "@/libs/sector-map/validation";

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
// Cover up to one second of latency on validated local ground. A border still
// needs admission before the player can run more than two tiles past it.
const sprintLookahead = Math.ceil(1000 / SECTOR_WALK_STEP_MS);
// Leave room for a pair of impulses inside the 60 samples per minute budget.
const shareInterval = 1050;
// Match the centre-to-centre distance covered by a single routed hex step.
const sprintSpeed = (Math.sqrt(3) * WORLD_HEX_RADIUS * 1000) / SECTOR_WALK_STEP_MS;

/** Keep input, tile handoff and precise stopping points independent of camera projection. */
export const createSectorWalker = (
  options: Pick<TravelSceneOptions, "onStep" | "onFooting" | "canBatchStep">,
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
        steps: number;
        requestedAt?: number;
      }
    | undefined;
  let dirtySince: number | undefined;
  let nextShare = 0;
  let enteredOnFoot = false;
  let nextSprintStep = 0;
  const sendStep = (landing: SectorFooting, now: number) => {
    // Leave half a stride of timing tolerance for non-uniform frame intervals.
    nextSprintStep = keys.has("shift") ? now + 2.5 * SECTOR_WALK_STEP_MS : 0;
    options.onStep?.(landing);
  };
  let turnTarget: number | undefined;
  const stop = () => {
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
          (!moving || now - dirtySince >= 160)) &&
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
    isLanding: (cell: TravelCell) =>
      !!crossing && sameTravelCell(crossing.landing, cell),
    isMoving: () => !!(crossing || velocity.x || velocity.z),
    turnTarget: () => turnTarget,
    arrival: (sector: number, col: number, row: number) => {
      if (!crossing || !sameTravelCell(crossing.landing, { sector, col, row })) return;
      const { x, z } = crossing.landing;
      const jump = leap?.takeSample();
      return jump ? { x, z, jump } : { x, z };
    },
    update: (
      snapshot: Pick<
        TravelSnapshot,
        | "sector"
        | "col"
        | "row"
        | "enabled"
        | "thirdPerson"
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
        enteredOnFoot = travelling === true && crossing.from.sector === sector;
        const arrived = crossing.landing;
        const across = crossing.from.sector !== sector;
        if (across) {
          dirtySince = now;
          nextSprintStep = 0;
        }
        // A delayed border acknowledgement can trail the camera by up to
        // two more tiles. Submit the pending landing from the accepted entry.
        crossing =
          across && current && !sameTravelCell(current, arrived)
            ? { from: arrived, landing: current, steps: crossing.steps - 1 }
            : undefined;
      }
      const target = snapshot.routeTarget;
      const followingMarker =
        target?.sector === sector && target.x === col && target.y === row;
      const entry =
        crossing && crossing.from.sector !== crossing.landing.sector
          ? crossing.landing
          : undefined;
      const followingEntry =
        entry &&
        travelling &&
        target?.sector === entry.sector &&
        target.x === entry.col &&
        target.y === entry.row;
      // The entry can already be queued behind the last local write. Preserve
      // that entry and let the same prediction budget cover both waits.
      const entering = entry && (crossing?.requestedAt === undefined || followingEntry);
      if (crossing) {
        const { from, landing, requestedAt } = crossing;
        // A diagonal corner is one stride, but the server crosses east/west first.
        const intermediate =
          followingEntry &&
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
          dirtySince = undefined;
        }
      }
      if (!current || (!crossing && !sameTravelCell(current, marker))) {
        enteredOnFoot = false;
        current = { ...marker, x: 0, z: 0, ...standingOffset?.(marker) };
        dirtySince = undefined;
      }
      if (!snapshot.enabled || routing) return false;
      const cell = current;
      const right = Number(keys.has("d")) - Number(keys.has("a")) + stick.x;
      const back = Number(keys.has("s")) - Number(keys.has("w")) + stick.z;
      const steering = !!(right || back);
      if (steering) destination = undefined;
      const goal =
        destination && sameTravelCell(cell, destination) ? destination : undefined;
      if (!goal && !travelling && !snapshot.routeTarget) destination = undefined;
      const dx = goal
        ? goal.x - current.x
        : right * Math.cos(yaw) + back * Math.sin(yaw);
      const dz = goal
        ? goal.z - current.z
        : back * Math.cos(yaw) - right * Math.sin(yaw);
      const length = Math.hypot(dx, dz);
      // The first frame after idle establishes the clock. Keep the input for a timed stride.
      if (delta === 0 && length > 0 && !crossing) return true;
      const pace = goal || keys.has("shift") ? sprintSpeed : walkSpeed;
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
        // A sprint can cover several cells during a single round trip. Coalesce
        // only unsent steps, keeping a bounded prediction and one request in flight.
        const border = entry ? crossing : undefined;
        const localSprint = !border && keys.has("shift") && !!options.canBatchStep;
        let landing =
          outside &&
          (!crossing ||
            ((crossing.steps < 3 || localSprint) &&
              (crossing.requestedAt === undefined || entering))) &&
          // The entry is always submitted. Further tiles must be safe to batch.
          (!crossing ||
            (entering && sameTravelCell(cell, crossing.landing)) ||
            options.canBatchStep?.(cell, border?.landing ?? marker) !== false) &&
          nav &&
          options.onStep &&
          (!travelling || (border && entering) || (enteredOnFoot && followingMarker))
            ? adjacentFooting(nav, cell, point)
            : undefined;
        // Skimming a hex corner can cross two edges in one stride. Bound
        // divergence from the submitted marker, allowing turns back towards it.
        if (
          localSprint &&
          landing?.sector === sector &&
          chebyshevDistance({ x: col, y: row }, { x: landing.col, y: landing.row }) >
            sprintLookahead
        )
          landing = undefined;
        if (landing && entering && border && landing.sector === cell.sector) {
          // Keep the requested entry for reconciliation, even when sprinting
          // beyond it. Never predict a second sector change.
          border.steps++;
          current = landing;
        } else if (
          landing &&
          !border &&
          (landing.sector === sector ||
            !crossing ||
            sharesExit(nav, marker, cell, landing))
        ) {
          // A queued stride along this same edge can ride with the crossing.
          // Reaching a new edge still requires its own confirmed position.
          const batch =
            !crossing &&
            followingMarker &&
            landing.sector === sector &&
            keys.has("shift") &&
            now < nextSprintStep &&
            options.canBatchStep?.(landing, marker);
          if (!batch) nextSprintStep = 0;
          crossing = {
            from: crossing?.from ?? current,
            steps: (crossing?.steps ?? 0) + 1,
            landing,
          };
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
        }
      }
      if (goal && (length <= stride || !moving || !destination)) {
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
  cameraLimit?: (target: Vector3, eye: Vector3) => number,
  // Home plans can represent a larger estate in the same model-space footprint.
  {
    scale = 1,
    maxDistance = 116,
    joystick = false,
    groundRadius,
  }: {
    scale?: number;
    maxDistance?: number;
    joystick?: boolean;
    /** Stable overview radius, or current coverage at the given focus while streaming. */
    groundRadius?: (target?: Vector3) => number;
  } = {},
) => {
  const streetFov = 49;
  const streetRadius = 6;
  const mapPitch = Math.atan2(40, 35);
  const mapFov = 32;
  const mapScale = 1.35;
  const mapReach = 32;
  const streetHeight = 2 * Math.tan((streetFov * Math.PI) / 360);
  const camera = new PerspectiveCamera(streetFov, 1, 0.06, 380);
  const boom = new PerspectiveCamera();
  const radius = joystick ? 7 : 5;
  boom.position.set(
    radius * Math.sin(yaw),
    joystick ? 2.65 : 1.05,
    radius * Math.cos(yaw),
  );
  const orbit = new OrbitControls(boom, canvas);
  camera.userData.travelTarget = orbit.target;
  orbit.enablePan = false;
  // Keep the infiltrator's feet and the edge of a nearby sight cone in frame.
  orbit.minDistance = joystick ? 3.8 : 2.4;
  orbit.maxDistance = maxDistance;
  orbit.zoomSpeed = 1.8;
  orbit.minPolarAngle = 0.36;
  orbit.maxPolarAngle = Math.PI * 0.49;
  orbit.rotateSpeed = 0.61;
  // OrbitControls swaps rotate and pan on Shift. Sprinting must keep the
  // same left drag, even though panning is disabled on the follow camera.
  const prepareDrag = (event: PointerEvent) => {
    orbit.mouseButtons.LEFT = event.shiftKey ? MOUSE.PAN : MOUSE.ROTATE;
  };
  if (joystick) {
    // Single-pointer drags steer on a minigame field.
    orbit.mouseButtons.LEFT = null;
    orbit.mouseButtons.RIGHT = MOUSE.ROTATE;
    orbit.touches.ONE = null;
    orbit.touches.TWO = TOUCH.DOLLY_ROTATE;
    orbit.enabled = false;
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
    target: orbit.target,
    setEnabled: (enabled: boolean) => {
      orbit.enabled = enabled;
    },
    yaw: () => orbit.getAzimuthalAngle(),
    clickToMove: () => clickToMove,
    sprintIntensity: () => rush,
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
    rotate: (direction: number, seconds: number) =>
      orbit.rotateLeft(direction * seconds * 2.2),
    follow: (
      foot: { x: number; y: number; z: number },
      now: number,
      obstacles: ((target: Vector3, reach: number) => Object3D[]) | undefined,
      reducedMotion = false,
      speed = 0,
      liftAboveGround = 0,
    ) => {
      const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight) || 1;
      direction.subVectors(boom.position, orbit.target);
      const dt = Math.min(0.1, Math.max(0, now - previous) / 1000);
      // Keep the map steady over a vault at tactical zoom. Up close, track
      // vertical motion quickly so the character stays in frame on descent.
      const focusY =
        foot.y + 1.25 * scale - liftAboveGround * MathUtils.smoothstep(reach, 9, 29);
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
      const fov = MathUtils.lerp(streetFov, mapFov, overhead) + 6 * rush;
      const length = reach * MathUtils.lerp(1, mapScale, overhead) * scale;
      const near = (0.06 + overhead) * scale;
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
        for (const extra of [0.32, 0.65, 0.86]) {
          if (clearance >= Math.min(3, length)) break;
          const angle = Math.min(1.52, pitch + extra);
          const free = freeDistance(angle, yaw);
          if (free > clearance) {
            clearance = free;
            desiredLift = angle - pitch;
          }
          if (angle >= 1.52) break;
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
      camera.lookAt(orbit.target);
      camera.updateMatrixWorld(true);
      return (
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
