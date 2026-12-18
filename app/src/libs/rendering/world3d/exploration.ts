import { type Object3D, PerspectiveCamera, Raycaster, Vector3 } from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type {
  TravelSceneOptions,
  TravelSnapshot,
} from "@/libs/rendering/scenes/travel";
import {
  adjacentFooting,
  clipFooting,
  type Footing,
  insideTravelCell,
  type SectorFooting,
  sameTravelCell,
  type TravelCell,
} from "@/libs/sector-map/footing";

const speed = 3.6;

/** Keep input, tile handoff and precise stopping points independent of camera projection. */
export const createSectorWalker = (
  options: Pick<TravelSceneOptions, "onStep" | "onFooting">,
  wake: () => void,
  blocked?: (from: SectorFooting, to: Footing) => boolean,
  standingOffset?: (cell: TravelCell) => Footing | undefined,
) => {
  const keys = new Set<string>();
  let stick = { x: 0, z: 0 };
  let current: SectorFooting | undefined;
  let destination: SectorFooting | undefined;
  let crossing: SectorFooting | undefined;
  let dirtySince: number | undefined;
  let nextShare = 0,
    requestedAt = 0;
  const stop = () => {
    keys.clear();
    stick = { x: 0, z: 0 };
  };
  const release = (e: KeyboardEvent) => {
    if (keys.delete(e.key.toLowerCase())) wake();
  };
  return {
    stop,
    release,
    key: (key: string) => {
      keys.add(key);
      wake();
    },
    steer: (input: Footing) => {
      stick = input;
      wake();
    },
    aim: (target?: SectorFooting) => {
      destination = target;
      wake();
    },
    point: () => current,
    arrival: (sector: number, col: number, row: number) =>
      crossing && sameTravelCell(crossing, { sector, col, row })
        ? { x: crossing.x, z: crossing.z }
        : undefined,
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
    ) => {
      const { sector, col, row, travelling, nav } = snapshot;
      const cell = { sector, col, row };
      if (!snapshot.thirdPerson || !snapshot.enabled) stop();
      if (!current || !sameTravelCell(current, cell)) {
        const previousSector = current?.sector;
        current =
          crossing && sameTravelCell(crossing, cell)
            ? crossing
            : { ...cell, x: 0, z: 0, ...standingOffset?.(cell) };
        // An ordinary edge carries its landing on the confirmed travel event.
        dirtySince =
          current === crossing && current.sector !== previousSector ? now : undefined;
        crossing = undefined;
      }
      if (!snapshot.enabled) return false;
      if (crossing) {
        // The travel queue is scheduled by React and may start on a later frame.
        if (travelling || now - requestedAt < 300) return true;
        crossing = undefined;
      }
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
      const stride = speed * delta;
      const scale = length
        ? Math.min(1, stride / (goal ? length : Math.max(1, length)))
        : 0;
      const moving = length > 0.0001;
      if (moving && scale > 0) {
        let point = { x: current.x + dx * scale, z: current.z + dz * scale };
        if (blocked?.(current, point)) {
          // Slide along a facade instead of letting the camera enter the building.
          const alongX = { x: point.x, z: current.z };
          const alongZ = { x: current.x, z: point.z };
          if (goal) destination = undefined;
          if (dx && !blocked(current, alongX)) point = alongX;
          else if (dz && !blocked(current, alongZ)) point = alongZ;
          else point = current;
        }
        if (!insideTravelCell(point) && nav && !travelling && options.onStep) {
          crossing = adjacentFooting(nav, cell, point);
          if (crossing) {
            requestedAt = now;
            options.onStep(crossing);
          }
        }
        const next = clipFooting(point);
        if (Math.hypot(next.x - current.x, next.z - current.z) > 0.00001) {
          current = { ...cell, ...next };
          dirtySince ??= now;
        }
      }
      if (goal && length <= stride) destination = undefined;
      // Keep the last sample even if the player releases the keys during a tile request.
      if (
        dirtySince !== undefined &&
        !travelling &&
        !crossing &&
        now >= nextShare &&
        (!moving || now - dirtySince >= 160)
      ) {
        options.onFooting?.(current);
        nextShare = now + 1050;
        dirtySince = undefined;
      }
      return moving || dirtySince !== undefined;
    },
  };
};

/** Orbit a chase target without feeding obstruction corrections back into the user's preferred distance. */
export const createChaseCamera = (
  canvas: HTMLCanvasElement,
  yaw: number,
  wake: () => void,
) => {
  const camera = new PerspectiveCamera(49, 1, 0.06, 180);
  const boom = new PerspectiveCamera();
  boom.position.set(5 * Math.sin(yaw), 2.15, 5 * Math.cos(yaw));
  const orbit = new OrbitControls(boom, canvas);
  orbit.enablePan = false;
  orbit.minDistance = 2.4;
  orbit.maxDistance = 10;
  orbit.minPolarAngle = 0.36;
  orbit.maxPolarAngle = Math.PI * 0.49;
  orbit.rotateSpeed = 0.68;
  orbit.addEventListener("change", wake);
  const ray = new Raycaster(),
    direction = new Vector3();
  const lastTarget = new Vector3(Infinity, 0, 0),
    lastBoom = new Vector3();
  const probe = new Vector3(),
    shoulder = new Vector3(),
    sight = new Vector3();
  let clearance = Infinity,
    lift = 0,
    distance = Infinity,
    previous = 0,
    checked = -Infinity;
  return {
    camera,
    target: orbit.target,
    yaw: () => orbit.getAzimuthalAngle(),
    follow: (
      foot: { x: number; y: number; z: number },
      now: number,
      obstacles: () => Object3D[],
    ) => {
      const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
      if (aspect && aspect !== camera.aspect) {
        camera.aspect = aspect;
        camera.updateProjectionMatrix();
      }
      direction.subVectors(boom.position, orbit.target);
      orbit.target.set(foot.x, foot.y + 1.17, foot.z);
      boom.position.copy(orbit.target).add(direction);
      const length = direction.length();
      if (
        now - checked > 400 ||
        lastTarget.distanceToSquared(orbit.target) > 0.008 ||
        lastBoom.distanceToSquared(direction) > 0.008
      ) {
        const firstView = checked === -Infinity;
        checked = now;
        lastTarget.copy(orbit.target);
        const meshes = obstacles();
        const pitch = Math.asin(direction.y / length);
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
        lift = 0;
        // Start on an open side of the street. After entry only the player turns the view.
        if (firstView && clearance < 3) {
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
        // Look over near walls before squeezing the camera against the character.
        for (const extra of [0.32, 0.65, 0.86, 1.1, 1.45]) {
          if (clearance >= Math.min(3, length)) break;
          const angle = Math.min(1.52, pitch + extra);
          const free = freeDistance(angle, yaw);
          if (free > clearance) {
            clearance = free;
            lift = angle - pitch;
          }
          if (angle >= 1.52) break;
        }
      }
      const available = Math.min(length, clearance);
      distance = Math.min(available, distance + Math.max(0, now - previous) * 0.009);
      previous = now;
      direction.setFromSphericalCoords(
        distance,
        orbit.getPolarAngle() - lift,
        orbit.getAzimuthalAngle(),
      );
      camera.position.copy(orbit.target).add(direction);
      camera.lookAt(orbit.target);
      camera.updateMatrixWorld(true);
      return distance < available;
    },
    dispose: () => {
      orbit.removeEventListener("change", wake);
      orbit.dispose();
    },
  };
};
