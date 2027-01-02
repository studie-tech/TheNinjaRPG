import {
  Box3,
  FogExp2,
  Group,
  Matrix4,
  Mesh,
  Raycaster,
  Vector2,
  Vector3,
} from "three";
import type { HomeType } from "@/drizzle/constants";
import { HOME_ART_PLANS } from "@/libs/homeRoomGeometry";
import { AMBIENT_FRAME_RATE } from "@/libs/rendering/frameLoop";
import { reportRendererFailure } from "@/libs/rendering/telemetry";
import { createCameraSightLine } from "@/libs/rendering/world3d/cameraSightLine";
import { characterModelDetail } from "@/libs/rendering/world3d/characterDetail";
import {
  characterWalkCycles,
  createTravelPose,
  createTravelSteering,
  travelStride,
} from "@/libs/rendering/world3d/characterWalk";
import {
  createChaseCamera,
  travelPixelsPerMetre,
} from "@/libs/rendering/world3d/exploration";
import {
  footfallsFor,
  footPan,
  footPosition,
  plantedFeet,
} from "@/libs/rendering/world3d/footfalls";
import { createGroundContacts } from "@/libs/rendering/world3d/groundContacts";
import type { HomeModels } from "@/libs/rendering/world3d/home";
import {
  createHomeArchitecture,
  homeScreenWidth,
  homeTreeLine,
} from "@/libs/rendering/world3d/homeArchitecture";
import type { createHomeFurnitureModels } from "@/libs/rendering/world3d/homeFurniture";
import type { createHomeGarden } from "@/libs/rendering/world3d/homeGarden";
import type { CharacterModelSources } from "@/libs/rendering/world3d/modelProfile";
import type { outdoorSunlight } from "@/libs/rendering/world3d/outdoorLight";
import {
  type createWorldScene,
  startMinigameFrames,
} from "@/libs/rendering/world3d/scene";
import { createSectorSky } from "@/libs/rendering/world3d/sky";
import { loadTravelModel } from "@/libs/rendering/world3d/travelActors";
import { footfallSound, type TravelSound } from "@/libs/rendering/world3d/travelSounds";
import { createVillagePointLights } from "@/libs/rendering/world3d/villageLamps";
import type { Footing } from "@/libs/sector-map/footing";
import type { SpriteAppearance } from "@/validators/characterSprites";

/** A visit is local. Only the editor changes saved anchors, never the walk or camera. */
export const createHomeWalk = async ({
  game,
  visitor,
  signal,
  homeType,
  property,
  propertyRoot,
  garden,
  furniture,
  rooms,
  terrain,
}: {
  game: ReturnType<typeof createWorldScene>;
  visitor: HomeVisitor;
  signal: AbortSignal;
  homeType: HomeType;
  property: HomeModels["properties"][HomeType];
  propertyRoot: Group;
  garden: ReturnType<typeof createHomeGarden>;
  furniture: ReturnType<typeof createHomeFurnitureModels>;
  rooms: Map<string, Box3>;
  terrain: string;
}) => {
  const onError = (error: unknown) =>
    reportRendererFailure(error, { surface: "home", phase: "init" });
  const { canvas, scene } = game;
  const model = await loadTravelModel({
    appearance: visitor.appearance,
    sources: visitor.sources,
    detail: game.detail.models,
    height: canvas.clientHeight * 0.4,
    invalidate: game.invalidate,
    signal,
    onError,
  });
  if (signal.aborted) {
    model.dispose();
    signal.throwIfAborted();
  }
  if (!model.readyFor("walk")) void model.prepare("walk");
  const owner = new AbortController(),
    events = { signal: owner.signal };
  // A visitor spans 1.8 m in sector space. Match the fixed furniture scale
  // on the compressed plots, capped so the head clears the starter lintel.
  const scale = Math.min(0.82, 166 / HOME_ART_PLANS[homeType].size);
  const climate: "arid" | "winter" | "temperate" =
    terrain === "snow" ? "winter" : terrain === "dessert" ? "arid" : "temperate";
  const world = new Group(),
    actor = new Group();
  world.add(actor);
  scene.add(world);
  actor.scale.setScalar(scale);
  actor.add(model.root);
  actor.rotation.y = Math.PI;
  const foot = actor.position.set(0, property.yardY, garden.front * 0.74);
  const contacts = createGroundContacts(world);
  const steps = footfallsFor(
    visitor.appearance.layers.find((layer) => layer.slot === "body")?.profile,
  );
  const strikePoint = new Vector3();
  const sky = createSectorSky(scene, owner.signal);
  const lights = createVillagePointLights(scene, owner.signal);

  const barriers = homeBarriers(rooms, garden, homeType);
  const ray = new Raycaster(),
    cursor = new Vector2(),
    hit = new Vector3();
  const floors: Mesh[] = [];
  propertyRoot.traverseVisible((node) => {
    if (
      node instanceof Mesh &&
      (node.userData.homeSurface?.kind === "floor" ||
        node.name.startsWith("property-engawa") ||
        node.name.startsWith("property-garden"))
    )
      floors.push(node);
  });
  const groundAt = (foot: Vector3) => {
    ray.ray.origin.set(foot.x, 1, foot.z);
    ray.ray.direction.set(0, -1, 0);
    const landing =
      homeType === "NONE" &&
      Math.abs(foot.x + 0.09) < 1.1 &&
      foot.z >= -1.3 &&
      foot.z < 0.4;
    return landing
      ? property.floorY
      : (ray.intersectObjects(floors, false)[0]?.point.y ?? property.yardY);
  };
  foot.y = groundAt(foot);
  const sight = createCameraSightLine(0.1 * scale),
    identity = new Matrix4();
  const blocked = (x: number, z: number) => {
    const touches = (b: Box3) =>
      x > b.min.x - 0.17 * scale &&
      x < b.max.x + 0.17 * scale &&
      z > b.min.z - 0.17 * scale &&
      z < b.max.z + 0.17 * scale;
    return (
      Math.abs(x) > 7.45 ||
      Math.abs(z) > garden.front - 0.19 ||
      barriers.some(touches) ||
      furniture.contacts.some(({ bounds }) => touches(bounds))
    );
  };
  let active = true;
  const orbit = createChaseCamera(
    canvas,
    0,
    () => {
      active = true;
      wake();
    },
    (target, eye) => {
      let limit = 1;
      for (const box of barriers)
        limit = Math.min(limit, sight(target, eye, identity, box));
      // Use one boom limit for furnishings and walls. A second mesh probe can
      // collapse the camera against the player before the boom can rise.
      for (const box of furniture.objects.values()) {
        if (box.max.y > target.y)
          limit = Math.min(limit, sight(target, eye, identity, box));
      }
      return limit;
    },
    { scale, maxDistance: 24 },
  );
  const { camera } = orbit;
  const architecture = createHomeArchitecture(
    world,
    rooms,
    climate === "winter",
    orbit.target,
  );
  const releaseTrees = homeTreeLine(world, climate);
  const lots = [
    { model: { container: world, scenery: garden, structures: architecture } },
  ];
  const keys = new Set<string>();
  let stick: Footing = { x: 0, z: 0 };
  const stop = () => {
    keys.clear();
    stick = { x: 0, z: 0 };
  };
  const steer = (input: Footing) => {
    stick = input;
    active = true;
    wake();
  };
  const focus = () => canvas.focus({ preventScroll: true });
  let down: Vector2 | undefined;
  canvas.tabIndex = 0;
  canvas.style.pointerEvents = "auto";
  canvas.setAttribute(
    "aria-label",
    "Third-person home. WASD to walk, Shift to run, drag or Q and E to look around, scroll to zoom.",
  );
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      focus();
      down =
        e.isPrimary && e.button === 0 ? new Vector2(e.clientX, e.clientY) : undefined;
    },
    events,
  );
  canvas.addEventListener(
    "pointermove",
    (e) => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5)
        down = undefined;
    },
    events,
  );
  canvas.addEventListener(
    "pointercancel",
    () => {
      down = undefined;
    },
    events,
  );
  canvas.addEventListener(
    "pointerup",
    (e) => {
      if (!down || !e.isPrimary || e.button !== 0) return;
      down = undefined;
      const rect = canvas.getBoundingClientRect();
      cursor.set(
        ((e.clientX - rect.left) * 2) / rect.width - 1,
        1 - ((e.clientY - rect.top) * 2) / rect.height,
      );
      ray.setFromCamera(cursor, camera);
      let nearest = Infinity,
        selected: string | undefined;
      for (const [id, box] of furniture.objects) {
        if (!ray.ray.intersectBox(box, hit)) continue;
        const distance = hit.distanceTo(camera.position);
        if (distance < nearest) {
          nearest = distance;
          selected = id;
        }
      }
      if (
        selected &&
        !barriers.some(
          (box) =>
            ray.ray.intersectBox(box, hit) && hit.distanceTo(camera.position) < nearest,
        )
      )
        visitor.activate(selected);
    },
    events,
  );
  window.addEventListener(
    "keydown",
    (event) => {
      if (
        !game.isActive() ||
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        (event.target !== document.body &&
          (!(event.target instanceof Node) ||
            !canvas.closest("fieldset")?.contains(event.target)))
      )
        return;
      const key = event.key.toLowerCase();
      if (!["w", "a", "s", "d", "e", "q", "shift"].includes(key)) return;
      if (key !== "shift") event.preventDefault();
      keys.add(key);
      active = true;
      wake();
    },
    events,
  );
  window.addEventListener(
    "keyup",
    (event) => keys.delete(event.key.toLowerCase()),
    events,
  );
  window.addEventListener("blur", stop, events);
  document.addEventListener(
    "focusin",
    (event) => {
      if (event.target !== canvas) stop();
    },
    events,
  );
  document.addEventListener("visibilitychange", stop, events);
  const axis = (a: string, b: string) => Number(keys.has(a)) - Number(keys.has(b));
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const pose = createTravelPose(),
    steering = createTravelSteering();
  let yaw = Math.PI,
    cycles = 0,
    detail = game.detail.models,
    light = 0;
  const fog = scene.fog;
  scene.fog = new FogExp2("#a9bed3", 0.033);
  game.setPerspective(camera);
  const wake = startMinigameFrames({
    game,
    signal: owner.signal,
    motion,
    onError: visitor.fail,
    frameRate: () => (active ? Number(game.detail.frameRate) : AMBIENT_FRAME_RATE),
    render: (frame, dt, sleep) => {
      const reduced = motion.matches || !game.visualEffects.spriteAnimations;
      const turn = axis("e", "q");
      if (turn) orbit.rotate(turn, dt);
      const x = axis("d", "a") + stick.x,
        z = axis("s", "w") + stick.z;
      const step =
        (dt * scale * (keys.has("shift") ? 4.7 : 2.05)) / Math.max(1, Math.hypot(x, z));
      const sin = Math.sin(orbit.yaw()),
        cos = Math.cos(orbit.yaw());
      const dx = step * (x * cos + z * sin),
        dz = step * (z * cos - x * sin);
      const fromX = foot.x,
        fromZ = foot.z;
      // Slide along the free axis and keep each probe shorter than a post.
      const probes = Math.ceil(Math.hypot(dx, dz) / 0.09);
      for (let i = 0; i < probes; i++) {
        if (!blocked(foot.x + dx / probes, foot.z)) foot.x += dx / probes;
        if (!blocked(foot.x, foot.z + dz / probes)) foot.z += dz / probes;
      }
      const distance = Math.hypot(foot.x - fromX, foot.z - fromZ);
      if (distance) {
        foot.y = groundAt(foot);
        yaw = Math.atan2(foot.x - fromX, foot.z - fromZ);
      }
      const speed = dt ? distance / dt / scale : 0;
      const moving = orbit.follow(foot, frame.now, undefined, reduced, speed);
      const height =
        travelPixelsPerMetre(camera, canvas.clientHeight, foot, true) *
        1.8 *
        scale *
        game.modelPixelRatio;
      detail = characterModelDetail(height, detail, game.detail.models);
      model.setDetail(detail, height);
      const stride = travelStride(speed);
      const before = cycles;
      cycles += characterWalkCycles(
        distance,
        scale,
        dt,
        model.humanBody,
        stride,
        model.strideLengths,
      );
      steering.restore();
      const walking = distance > 0 && !reduced && model.readyFor("walk");
      const blending = pose(model.root, walking, frame.now, reduced, () =>
        walking
          ? model.render("walk", cycles * model.duration("walk"), true, stride)
          : model.render("idle", reduced ? 0 : frame.now / 1000),
      );
      model.groundPose?.(blending);
      const turning = steering.apply(actor, yaw, speed, dt);
      const feet = plantedFeet(steps, before, cycles);
      if (feet) {
        const at = footPosition(strikePoint, model.root, feet, foot);
        const yard = terrain === "snow" || terrain === "dessert" ? terrain : "ground";
        const surface = groundAt(at) === property.yardY ? yard : undefined;
        visitor.onStep({
          ...footfallSound(surface, Math.floor(cycles * 2), speed, false),
          pan: footPan(at, foot, camera),
        });
      }
      contacts.begin(1);
      if (game.detail.contacts === "on") contacts.add(foot.x, foot.y, foot.z, scale);
      contacts.finish();
      lights(
        lots,
        orbit.target,
        game.quality === "low" ? 0 : light,
        game.detail.materials === "detailed",
      );
      architecture.update(camera.position, light);
      game.renderNow(frame);
      active = !!(x || z || turn || moving || turning || blending);
      if (reduced && !active) sleep();
    },
  });
  return {
    steer,
    climate,
    update: (sun: ReturnType<typeof outdoorSunlight>, warmth: number) => {
      light = warmth;
      scene.userData.characterSunlight =
        game.visualEffects.sunlight && game.detail.materials === "detailed";
      scene.userData.characterDaylight = game.quality === "high" && sun.day > 0;
      sky(
        camera,
        sun,
        undefined,
        0,
        game.detail.sky === "simple" ? "low" : game.quality,
        climate,
      );
      wake();
    },
    dispose: () => {
      if (owner.signal.aborted) return;
      owner.abort();
      orbit.dispose();
      model.dispose();
      contacts.dispose();
      architecture.dispose();
      releaseTrees?.();
      world.removeFromParent();
      scene.fog = fog;
      game.setPerspective();
      game.controls.enabled = false;
      canvas.tabIndex = -1;
      canvas.style.pointerEvents = "none";
      canvas.setAttribute("aria-label", "Three-dimensional furnished home");
    },
  };
};

/** Each authored room is open towards the courtyard. Keep the entrance passable. */
export const homeBarriers = (
  rooms: ReadonlyMap<string, Box3>,
  garden: Pick<ReturnType<typeof createHomeGarden>, "lanterns" | "trunks">,
  type: HomeType,
) => {
  const boxes: Box3[] = [];
  const block = (x: number, z: number, w: number, d: number, h: number) =>
    boxes.push(new Box3(new Vector3(x - w, 0, z - d), new Vector3(x + w, h, z + d)));
  for (const bounds of rooms.values()) {
    const { min, max } = bounds;
    block((min.x + max.x) / 2, min.z + 0.08, (max.x - min.x) / 2, 0.1, max.y);
    for (const x of [min.x + 0.08, max.x - 0.08])
      block(x, (min.z + max.z) / 2, 0.1, (max.z - min.z) / 2, max.y);
    for (const side of [-1, 1]) {
      const width = homeScreenWidth(bounds, side);
      const edge = side > 0 ? max.x : min.x;
      block(edge - (side * width) / 2, max.z, width / 2, 0.055, max.y);
    }
  }
  for (const p of garden.lanterns) block(p.x, p.z, 0.23, 0.23, 1.14);
  for (const p of garden.trunks) block(p.x, p.z, 0.18, 0.18, 2.4);
  if (type === "NONE") {
    block(6.47, -2.41, 0.94, 0.76, 1.91);
    block(-6.22, -1.87, 1.16, 1.21, 0.48);
  }
  return boxes;
};

export type HomeVisitor = {
  appearance: SpriteAppearance;
  sources: CharacterModelSources;
  onStep: (sound: TravelSound) => void;
  activate: (id: string) => void;
  fail: (error: unknown) => void;
};
