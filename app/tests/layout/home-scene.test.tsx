import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import {
  HOME_FLOOR_TILES,
  HOME_WALL_PAINTS,
  HomeTypeDetails,
  HomeTypes,
  IMG_HOME_PROPERTIES,
} from "@/drizzle/constants";
import { getHomeOverviewCamera, getHomeRooms } from "@/libs/homeProperty";
import { HOME_ART_PLANS } from "@/libs/homeRoomGeometry";
import { bunnyImageUrl, transformImageUrl } from "@/utils/image";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";
import {
  cameraTransform,
  firePointerEvent,
  HomeScene,
  sceneProps as props,
  rugDefinition,
  sceneCamera,
  sceneHud,
  starterFurniture,
  stubSceneImages,
} from "../setup/homeScene";

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  installBrowserGlobals();
  stubSceneImages();
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  restoreBrowserGlobals();
  vi.restoreAllMocks();
});

/** The picture of a home and its controls; walking has its own suite, and so has decorating. */
describe("Home scene", () => {
  it.each([...HomeTypes])(
    "renders %s as one complete property with depth masks from the same painting",
    (homeType) => {
      const view = render(<HomeScene {...props} homeType={homeType} />);
      const scene = view.getByRole("group", { name: "Home scene" });
      const plan = HOME_ART_PLANS[homeType];
      const painting = view.getByAltText(
        `${HomeTypeDetails[homeType].name} interior and garden`,
      );
      expect(painting.getAttribute("src")).toBe(
        bunnyImageUrl(IMG_HOME_PROPERTIES[homeType].ground, 1448),
      );
      const mobileSource = painting.closest("picture")!.querySelector("source")!;
      expect(mobileSource.getAttribute("media")).toBe("(max-width: 768px)");
      expect(mobileSource.getAttribute("srcset")).toBe(
        bunnyImageUrl(IMG_HOME_PROPERTIES[homeType].ground, 960),
      );
      const art = scene.querySelector<HTMLElement>("[data-home-art]")!;
      expect(art.style.width).toBe(`${plan.size}%`);
      expect(art.style.height).toBe(`${plan.size}%`);
      const foreground = [
        ...scene.querySelectorAll<HTMLElement>("[data-home-foreground]"),
      ];
      expect(foreground).toHaveLength(plan.foreground.length);
      expect(foreground.length).toBeGreaterThan(0);
      foreground.forEach((mask, index) => {
        const { polygon, depth } = plan.foreground[index]!;
        expect(mask.querySelector("img")?.getAttribute("src")).toBe(
          painting.getAttribute("src"),
        );
        expect(mask.querySelector("source")?.outerHTML).toBe(mobileSource.outerHTML);
        expect(mask.style.clipPath).toBe(
          `polygon(${polygon.map(([x, y]) => `${x}% ${y}%`).join(", ")})`,
        );
        expect(mask.style.zIndex).toBe(`${Math.round((depth * plan.size) / 10)}`);
      });
      expect(
        scene.querySelector<HTMLElement>("[data-home-camera]")!.style.transform,
      ).toBe(cameraTransform(getHomeOverviewCamera(homeType)));
    },
  );

  it.each(
    HomeTypes.flatMap((homeType) =>
      (
        [
          ["ground", "ground"],
          ["dessert", "dessert"],
          ["ice", "snow"],
        ] as const
      ).map(([biome, terrain]) => ({ homeType, biome, terrain })),
    ),
  )(
    "uses one matching $homeType/$biome painting for the home, garden and foreground",
    ({ homeType, biome, terrain }) => {
      const view = render(<HomeScene {...props} homeType={homeType} biome={biome} />);
      const scene = view.getByRole("group", { name: "Home scene" });
      const source = bunnyImageUrl(IMG_HOME_PROPERTIES[homeType][terrain], 1448);
      expect(
        view
          .getByAltText(`${HomeTypeDetails[homeType].name} interior and garden`)
          .getAttribute("src"),
      ).toBe(source);
      expect(
        scene.querySelector("[data-home-biome]")?.getAttribute("data-home-biome"),
      ).toBe(terrain);
      expect(
        [...scene.querySelectorAll("[data-home-foreground] img")].every(
          (image) => image.getAttribute("src") === source,
        ),
      ).toBe(true);
      fireEvent.click(view.getByRole("button", { name: "Bed: Sleep" }));
      expect(props.onSleep).toHaveBeenCalledTimes(1);
    },
  );

  it.each(Object.keys(HOME_FLOOR_TILES) as (keyof typeof HOME_FLOOR_TILES)[])(
    "clips %s to the authored floor and leaves the garden painting intact",
    (material) => {
      const view = render(
        <HomeScene
          {...props}
          homeType="TOWN_HOUSE"
          styles={[
            { room: "room-1", paint: "sage", floor: material },
            { room: "yard", paint: "rose", floor: "terracotta" },
          ]}
        />,
      );
      const scene = view.getByRole("group", { name: "Home scene" });
      expect(scene.querySelectorAll("[data-home-room-style]")).toHaveLength(
        material === "original" ? 0 : 1,
      );
      const floor = scene.querySelector('[data-home-room-style="room-1"] image');
      const surfaces = HOME_ART_PLANS.TOWN_HOUSE.floorSurfaces[1]!;
      if (material === "original") expect(floor).toBeNull();
      else {
        expect(floor?.getAttribute("href")).toBe(
          transformImageUrl(HOME_FLOOR_TILES[material]),
        );
        const pattern = floor?.closest("pattern");
        const finish = scene.querySelector('[data-home-room-style="room-1"] rect');
        expect(finish?.getAttribute("width")).toBe("100");
        expect(finish?.getAttribute("height")).toBe("100");
        expect(finish?.getAttribute("fill")).toBe(`url(#${pattern?.id})`);
        expect(finish?.getAttribute("clip-path")).toBe(
          `url(#${scene.querySelector('[data-home-room-style="room-1"] clipPath')?.id})`,
        );
        const masks = [
          ...scene.querySelectorAll('[data-home-room-style="room-1"] clipPath polygon'),
        ];
        expect(masks.map((mask) => mask.getAttribute("points"))).toEqual(
          surfaces.map((polygon) => polygon.map(([x, y]) => `${x},${y}`).join(" ")),
        );
        // A finish replaces the source material completely, including its tile or wood pattern.
        expect(
          scene.querySelectorAll('[data-home-room-style="room-1"] image'),
        ).toHaveLength(1);
      }
      expect(scene.querySelector('[data-home-room-style="yard"]')).toBeNull();
      view.rerender(<HomeScene {...props} homeType="TOWN_HOUSE" />);
      expect(scene.querySelector("[data-home-room-style]")).toBeNull();
    },
  );

  it.each([...HomeTypes])(
    "anchors every %s room finish to the painting with the texture's physical proportions",
    (homeType) => {
      const rooms = getHomeRooms(homeType).filter(({ isYard }) => !isYard);
      const view = render(
        <HomeScene
          {...props}
          homeType={homeType}
          styles={rooms.map(({ id }) => ({ room: id, paint: "sage", floor: "slate" }))}
        />,
      );
      const patterns = [
        ...view
          .getByRole("group", { name: "Home scene" })
          .querySelectorAll("[data-home-room-style] pattern"),
      ];
      expect(patterns).toHaveLength(rooms.length);
      const aspectRatio = HOME_ART_PLANS[homeType].aspectRatio ?? 4 / 3;
      patterns.forEach((pattern) => {
        expect(pattern.getAttribute("patternUnits")).toBe("userSpaceOnUse");
        expect(pattern.getAttribute("x")).toBe("0");
        expect(pattern.getAttribute("y")).toBe("0");
        expect(pattern.getAttribute("width")).toBe("32");
        expect(pattern.getAttribute("height")).toBe("24");
        expect(pattern.getAttribute("patternTransform")).toBe(
          `scale(${1 / aspectRatio} 1)`,
        );
        const image = pattern.querySelector("image")!;
        expect(image.getAttribute("width")).toBe(pattern.getAttribute("width"));
        expect(image.getAttribute("height")).toBe(pattern.getAttribute("height"));
        expect(image.getAttribute("preserveAspectRatio")).toBe("xMidYMid meet");
      });
    },
  );

  it.each([...HomeTypes])(
    "tints the measured %s wall panels without recoloring timber, windows or the garden",
    (homeType) => {
      const rooms = getHomeRooms(homeType).filter(({ isYard }) => !isYard);
      const view = render(
        <HomeScene
          {...props}
          homeType={homeType}
          styles={rooms.map(({ id }) => ({
            room: id,
            paint: "sage",
            floor: "original",
          }))}
        />,
      );
      const scene = view.getByRole("group", { name: "Home scene" });
      const plan = HOME_ART_PLANS[homeType];
      rooms.forEach((room, index) => {
        const panels = [
          ...scene.querySelectorAll<SVGSVGElement>(
            `[data-home-wall-paint="${room.id}"]`,
          ),
        ];
        expect(plan.paint[index]?.length).toBeGreaterThan(0);
        expect(panels).toHaveLength(plan.paint[index]!.length);
        panels.forEach((panel, panelIndex) => {
          const polygon = plan.paint[index]![panelIndex]!;
          expect(panel.style.width).toBe(`${plan.size}%`);
          expect(panel.style.height).toBe(`${plan.size}%`);
          expect(panel.style.mixBlendMode).toBe("color");
          expect(panel.querySelector("polygon")?.getAttribute("points")).toBe(
            polygon.map(([x, y]) => `${x},${y}`).join(" "),
          );
          expect(panel.querySelector("polygon")?.getAttribute("fill")).toBe(
            HOME_WALL_PAINTS.sage,
          );
        });
      });
      expect(scene.querySelector('[data-home-wall-paint="yard"]')).toBeNull();
    },
  );

  it("leaves the walls as painted in a room that only has a new floor", () => {
    const view = render(
      <HomeScene
        {...props}
        homeType="TOWN_HOUSE"
        styles={[{ room: "room-1", floor: "slate" }]}
      />,
    );
    const scene = view.getByRole("group", { name: "Home scene" });
    expect(scene.querySelector('[data-home-room-style="room-1"]')).not.toBeNull();
    expect(
      scene.querySelector("[data-home-wall-paint],[data-home-foreground-paint]"),
    ).toBeNull();
  });

  it("retains wall finishes on the foreground while furniture remains above rear walls", () => {
    const view = render(
      <HomeScene
        {...props}
        homeType="MANSION"
        styles={[{ room: "room-2", paint: "rose", floor: "original" }]}
      />,
    );
    const scene = view.getByRole("group", { name: "Home scene" });
    const front = scene.querySelector('[data-home-foreground="70.5"]')!;
    const finish = front.querySelector(
      '[data-home-foreground-paint="room-2"] polygon',
    )!;
    expect(finish.getAttribute("fill")).toBe(HOME_WALL_PAINTS.rose);
    const rear = scene.querySelector<SVGSVGElement>('[data-home-wall-paint="room-2"]')!;
    expect(Number(rear.style.zIndex)).toBeLessThan(
      Number(
        scene.querySelector<HTMLElement>('[aria-label="Bed: Sleep"]')!.style.zIndex,
      ),
    );
  });

  it("keeps the original painting when an optional floor texture fails", () => {
    const view = render(
      <HomeScene
        {...props}
        homeType="TOWN_HOUSE"
        styles={[{ room: "room-1", paint: "sage", floor: "terracotta" }]}
      />,
    );
    const scene = view.getByRole("group", { name: "Home scene" });
    const painting = view.getByAltText(townHouseArt);
    const foreground = [...scene.querySelectorAll("[data-home-foreground]")];
    fireEvent.error(scene.querySelector('[data-home-room-style="room-1"] image')!);
    expect(view.queryByText(ART_FAILED)).toBeNull();
    expect(view.getByAltText(townHouseArt)).toBe(painting);
    const kept = [...scene.querySelectorAll("[data-home-foreground]")];
    expect(kept.map((part) => foreground.indexOf(part))).toEqual([
      ...foreground.keys(),
    ]);
  });

  it.each(["painting", "foreground"] as const)(
    "keeps furniture, dock and camera usable when the property %s fails",
    (layer) => {
      const view = render(<HomeScene {...props} homeType="TOWN_HOUSE" />);
      const scene = view.getByRole("group", { name: "Home scene" });
      fireEvent.error(
        layer === "painting"
          ? view.getByAltText(townHouseArt)
          : scene.querySelector("[data-home-foreground] img")!,
      );
      expect(scene.querySelector("[data-home-art],[data-home-foreground]")).toBeNull();
      expect(view.getByText(ART_FAILED).closest("[data-home-camera]")).toBeNull();
      fireEvent.click(view.getByRole("button", { name: "Bed: Sleep" }));
      expect(props.onSleep).toHaveBeenCalledTimes(1);
      const dock = within(view.getByRole("group", { name: "Home actions" }));
      fireEvent.click(dock.getByRole("button", { name: /^Storage/ }));
      expect(props.onStorage).toHaveBeenCalledTimes(1);
      fireEvent.click(view.getByRole("button", { name: "Zoom in" }));
      expect(sceneCamera(scene).scale).toBeCloseTo(0.4167, 4);
    },
  );

  it("shows the next home after an artwork failure and keeps window triggers mounted", () => {
    const view = render(<HomeScene {...props} />);
    const trigger = view.getByRole("button", { name: /^Storage/ });
    fireEvent.error(view.getByAltText("Tent interior and garden"));
    expect(view.getByText(ART_FAILED)).not.toBeNull();
    view.rerender(<HomeScene {...props} homeType="PALACE" />);
    expect(view.queryByText(ART_FAILED)).toBeNull();
    expect(
      view.getByAltText(`${HomeTypeDetails.PALACE.name} interior and garden`),
    ).not.toBeNull();
    expect(view.getByRole("button", { name: /^Storage/ })).toBe(trigger);
  });

  it("serves responsive property and furniture renditions through Bunny", () => {
    const view = render(<HomeScene {...props} />);
    expect(view.getByAltText("Tent interior and garden").getAttribute("src")).toBe(
      bunnyImageUrl(IMG_HOME_PROPERTIES.NONE.ground, 1448),
    );
    const bedSource = view
      .getByRole("button", { name: "Bed: Sleep" })
      .querySelector("source");
    expect(bedSource?.getAttribute("srcset")).toContain(
      `${bunnyImageUrl(starterFurniture[0]!.image, 128)} 128w`,
    );
    expect(bedSource?.getAttribute("sizes")).toBe("(max-width: 768px) 34vw, 261px");
  });

  it.each([...HomeTypes])(
    "upgrades every %s painting layer together when the camera zooms",
    (homeType) => {
      const view = render(<HomeScene {...props} homeType={homeType} />);
      const scene = view.getByRole("group", { name: "Home scene" });
      const expectWidth = (width: number) => {
        const sources = [
          ...scene.querySelectorAll(
            "[data-home-art] source, [data-home-foreground] source",
          ),
        ].map((image) => image.getAttribute("srcset"));
        expect(sources.length).toBeGreaterThan(1);
        expect(new Set(sources)).toEqual(
          new Set([bunnyImageUrl(IMG_HOME_PROPERTIES[homeType].ground, width)]),
        );
      };
      expectWidth(960);
      fireEvent.click(view.getByRole("button", { name: "Zoom in" }));
      expectWidth(1448);
      fireEvent.click(view.getByRole("button", { name: "Show the whole house" }));
      expectWidth(960);
    },
  );

  it.each([
    { name: "Bed: Sleep", action: "onSleep" },
    { name: "Armory: Open storage", action: "onStorage" },
    { name: "Kitchen: Open kitchen", action: "onKitchen" },
    { name: "Garden: Open farm", action: "onFarm" },
  ] as const)("opens $action from the furniture itself", ({ name, action }) => {
    const view = render(<HomeScene {...props} />);
    const piece = view.getByRole("button", { name });
    fireEvent.click(piece);
    for (const other of ["onSleep", "onStorage", "onKitchen", "onFarm"] as const)
      expect(props[other]).toHaveBeenCalledTimes(other === action ? 1 : 0);
    // A window returns the focus to what opened it.
    if (action === "onKitchen" || action === "onFarm")
      expect(props[action]).toHaveBeenCalledWith(piece);
  });

  it("says whether the player sleeps and takes no second press while that changes", () => {
    const view = render(<HomeScene {...props} sleepStatus="ASLEEP" />);
    const dock = within(view.getByRole("group", { name: "Home actions" }));
    fireEvent.click(dock.getByRole("button", { name: "Wake up" }));
    fireEvent.click(view.getByRole("button", { name: "Bed: Wake up" }));
    expect(props.onSleep).toHaveBeenCalledTimes(2);
    view.rerender(<HomeScene {...props} sleepStatus="ASLEEP" isTogglingSleep />);
    fireEvent.click(dock.getByRole("button", { name: /wait…$/i }));
    fireEvent.click(view.getByRole("button", { name: "Bed: Please wait…" }));
    expect(props.onSleep).toHaveBeenCalledTimes(2);
    expect(view.getByText("Changing sleep status…").getAttribute("role")).toBe(
      "status",
    );
    view.rerender(<HomeScene {...props} />);
    expect(view.queryByText("Changing sleep status…")).toBeNull();
    // The toast of the change says the result; twice would be read twice.
    expect(view.queryByText(/you are asleep/i)).toBeNull();
    expect(dock.getByRole("button", { name: /sleep$/i })).not.toBeNull();
    expect(view.getByRole("button", { name: "Bed: Sleep" })).not.toBeNull();
  });

  it("offers no sleep to somebody who is neither awake nor asleep", () => {
    const view = render(<HomeScene {...props} sleepStatus="HOSPITALIZED" />);
    const dock = within(view.getByRole("group", { name: "Home actions" }));
    fireEvent.click(dock.getByRole("button", { name: /sleep$/i }));
    fireEvent.click(view.getByRole("button", { name: "Bed: Sleep" }));
    expect(props.onSleep).not.toHaveBeenCalled();
  });

  it("keeps storage and management unavailable in a guest residence", () => {
    const view = render(
      <HomeScene {...props} isGuest hud={{ ...sceneHud, onManage: undefined }} />,
    );
    fireEvent.click(view.getByRole("button", { name: /^Storage/ }));
    expect(props.onStorage).not.toHaveBeenCalled();
    const plate = view.getByRole("button", { name: /^Home, / });
    expect((plate as HTMLButtonElement).disabled).toBe(true);
    expect(view.queryByRole("button", { name: /Manage home/ })).toBeNull();
    fireEvent.click(view.getByRole("button", { name: /^Sleep$/ }));
    expect(props.onSleep).toHaveBeenCalledTimes(1);
  });

  it("shows a turned piece from its painted side and falls back when that art is gone", () => {
    const bed = {
      ...starterFurniture[0]!,
      views: { "180": { image: "/bed-180.webp", width: 20 } },
    };
    const layout = [{ ...props.layout[0]!, rotation: 2 as const }];
    const view = render(<HomeScene {...props} furniture={[bed]} layout={layout} />);
    const image = () =>
      view
        .getByRole("button", { name: "Bed: Sleep" })
        .querySelector("img")
        ?.getAttribute("src");
    expect(image()).toBe("/bed-180.webp");
    view.rerender(
      <HomeScene {...props} furniture={[{ ...bed, views: {} }]} layout={layout} />,
    );
    expect(image()).toBe(bunnyImageUrl(bed.image, 400));
  });

  it("renders custom furniture by its own metadata, with floor pieces underneath", () => {
    const mat = { ...rugDefinition, id: "new-inventory-row", name: "Cloud Mat" };
    const planter = { ...starterFurniture[3]!, id: "custom-farm-row", name: "Planter" };
    const view = render(
      <HomeScene
        {...props}
        furniture={[mat, planter]}
        layout={[
          { id: mat.id, x: 50, y: 50, rotation: 1 },
          { id: planter.id, x: 50, y: 50, rotation: 0 },
        ]}
      />,
    );
    const farm = view.getByRole("button", { name: "Planter: Open farm" });
    fireEvent.click(farm);
    expect(props.onFarm).toHaveBeenCalledWith(farm);
    const rug = view.getByRole("img", { name: "Cloud Mat" });
    expect(rug.querySelector("img")?.getAttribute("src")).toBe("/custom-rug-90.webp");
    expect(rug.style.zIndex).toBe("1");
    expect(Number(farm.style.zIndex)).toBeGreaterThan(1);
  });
});

describe("Home camera", () => {
  const renderZoomed = () => {
    const view = render(<HomeScene {...props} homeType="TOWN_HOUSE" />);
    fireEvent.click(view.getByRole("button", { name: "Zoom in" }));
    const scene = view.getByRole("group", { name: "Home scene" });
    scene.setPointerCapture = vi.fn();
    scene.getBoundingClientRect = () => new DOMRect(0, 0, 800, 600);
    return { view, scene };
  };

  it("zooms around the middle within its limits and returns to the whole house", () => {
    const { view, scene } = renderZoomed();
    expectCamera(scene, { x: -12.5, y: -12.5, scale: 1.25 / 3 });
    fireEvent.click(view.getByRole("button", { name: "Zoom out" }));
    expectCamera(scene, { x: 0, y: 0, scale: 1 / 3 });
    fireEvent.click(view.getByRole("button", { name: "Zoom out" }));
    expectCamera(scene, { x: 0, y: 0, scale: 1 / 3 });
    for (let step = 0; step < 12; step++)
      fireEvent.click(view.getByRole("button", { name: "Zoom in" }));
    expectCamera(scene, { x: -220, y: -220, scale: 1.8 });
    fireEvent.click(view.getByRole("button", { name: "Show the whole house" }));
    expectCamera(scene, { x: 0, y: 0, scale: 1 / 3 });
  });

  it("zooms with the wheel around the pointer and ignores it while the scene has no size", () => {
    const { scene } = renderZoomed();
    scene.getBoundingClientRect = () => new DOMRect(40, 50, 0, 600);
    fireEvent.wheel(scene, { deltaY: -1, clientX: 240, clientY: 200 });
    expectCamera(scene, { x: -12.5, y: -12.5, scale: 1.25 / 3 });
    scene.getBoundingClientRect = () => new DOMRect(40, 50, 800, 600);
    // The pointer is a quarter into the picture, so that point of the home stays there.
    fireEvent.wheel(scene, { deltaY: -1, clientX: 240, clientY: 200 });
    expectCamera(scene, { x: -16.25, y: -16.25, scale: 1.375 / 3 });
    fireEvent.wheel(scene, { deltaY: 1, clientX: 240, clientY: 200 });
    expectCamera(scene, { x: -12.125, y: -12.125, scale: 1.2375 / 3 });
  });

  it("pinches around both fingers and resumes after the scene had no size", () => {
    const { scene } = renderZoomed();
    firePointerEvent(scene, "pointerdown", 1, 200, 240);
    firePointerEvent(scene, "pointerdown", 2, 400, 240);
    scene.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
    firePointerEvent(scene, "pointermove", 2, 600, 240);
    expectCamera(scene, { x: -12.5, y: -12.5, scale: 1.25 / 3 });
    scene.getBoundingClientRect = () => new DOMRect(0, 0, 800, 600);
    firePointerEvent(scene, "pointermove", 2, 500, 240);
    expectCamera(scene, { x: -31.25, y: -38.75, scale: 0.625 });
    firePointerEvent(scene, "pointerup", 2, 500, 240);
    firePointerEvent(scene, "pointerup", 1, 200, 240);
    expectCamera(scene, { x: -31.25, y: -38.75, scale: 0.625 });
  });

  it("pans with one pointer up to the edge and resumes after the scene had no size", () => {
    const { scene } = renderZoomed();
    firePointerEvent(scene, "pointerdown", 1, 400, 300);
    scene.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
    firePointerEvent(scene, "pointermove", 1, 300, 200);
    expectCamera(scene, { x: -12.5, y: -12.5, scale: 1.25 / 3 });
    scene.getBoundingClientRect = () => new DOMRect(0, 0, 800, 600);
    firePointerEvent(scene, "pointermove", 1, 360, 285);
    expectCamera(scene, { x: -17.5, y: -15, scale: 1.25 / 3 });
    firePointerEvent(scene, "pointermove", 1, 0, 285);
    expectCamera(scene, { x: -25, y: -15, scale: 1.25 / 3 });
    firePointerEvent(scene, "pointerup", 1, 0, 285);
    firePointerEvent(scene, "pointermove", 1, 400, 285);
    expectCamera(scene, { x: -25, y: -15, scale: 1.25 / 3 });
  });

  it.each(["background", "furniture"])(
    "pinches from the %s without using what is under the fingers",
    (start) => {
      const { view, scene } = renderZoomed();
      const bed = view.getByRole("button", { name: "Bed: Sleep" });
      const first = start === "background" ? scene : bed;
      firePointerEvent(first, "pointerdown", 1, 200, 200);
      firePointerEvent(scene, "pointerdown", 2, 400, 200);
      firePointerEvent(scene, "pointermove", 2, 600, 200);
      expect(sceneCamera(scene).scale).toBeCloseTo(2.5 / 3, 4);
      firePointerEvent(scene, "pointerup", 2, 600, 200);
      firePointerEvent(first, "pointerup", 1, 200, 200);
      fireEvent.click(bed, { detail: 1 });
      expect(props.onSleep).not.toHaveBeenCalled();
      // The small slip of a tap is no gesture.
      const before = sceneCamera(scene);
      firePointerEvent(bed, "pointerdown", 3, 200, 200);
      firePointerEvent(bed, "pointermove", 3, 202, 201);
      firePointerEvent(bed, "pointerup", 3, 202, 201);
      fireEvent.click(bed, { detail: 1 });
      expect(props.onSleep).toHaveBeenCalledTimes(1);
      expect(sceneCamera(scene)).toEqual(before);
    },
  );
});

describe("Visited home", () => {
  it("lets visitors look around but not act or decorate", () => {
    const view = render(
      <HomeScene {...props} homeType="TOWN_HOUSE" isVisiting canDecorate />,
    );
    expect(view.queryByRole("group", { name: "Home actions" })).toBeNull();
    expect(view.getAllByRole("button").map((button) => button.ariaLabel)).toEqual([
      "Zoom in",
      "Zoom out",
      "Show the whole house",
    ]);
    const scene = view.getByRole("group", { name: "Home scene" });
    fireEvent.click(view.getByRole("button", { name: "Zoom in" }));
    fireEvent.click(view.getByRole("button", { name: "Zoom in" }));
    fireEvent.keyDown(scene, { key: "ArrowLeft" });
    expectCamera(scene, { x: -8.125, y: -28.125, scale: 1.5625 / 3 });
    fireEvent.keyDown(scene, { key: "ArrowUp" });
    expectCamera(scene, { x: -8.125, y: -8.125, scale: 1.5625 / 3 });
    fireEvent.contextMenu(scene);
    expect(view.queryByRole("menu")).toBeNull();
  });

  it("names furniture for visitors without exposing its actions", () => {
    const view = render(
      <HomeScene
        {...props}
        homeType="TOWN_HOUSE"
        isVisiting
        furniture={[starterFurniture[0]!, rugDefinition]}
        layout={[
          { id: "owned-bed", room: "room-1", x: 50, y: 50, rotation: 0 },
          { id: rugDefinition.id, x: 50, y: 50, rotation: 0 },
        ]}
      />,
    );
    for (const name of ["Bed", "Woven Rug"]) {
      const image = view.getByRole("img", { name });
      expect(image.querySelector("img")?.getAttribute("alt")).toBe("");
      expect(image.hasAttribute("tabindex")).toBe(false);
      fireEvent.click(image);
    }
    expect(props.onSleep).not.toHaveBeenCalled();
  });
});

const townHouseArt = `${HomeTypeDetails.TOWN_HOUSE.name} interior and garden`;
const ART_FAILED = /artwork is unavailable|did not load/i;

/** Styles keep six digits of a number. */
const expectCamera = (
  scene: HTMLElement,
  expected: { x: number; y: number; scale: number },
) => {
  const { x, y, scale } = sceneCamera(scene);
  expect(x).toBeCloseTo(expected.x, 3);
  expect(y).toBeCloseTo(expected.y, 3);
  expect(scale).toBeCloseTo(expected.scale, 4);
};
