import { Container, type RenderLayer, Sprite, type Texture } from "pixi.js";
import {
  createSceneAssets,
  readTexturePixels,
  sharedFrameTexture,
  textureGroundContact,
} from "@/libs/rendering/assets";
import { acquireMaskedTexture } from "@/libs/rendering/maskedTextures";
import { acquireSoftShadowTexture } from "@/libs/rendering/primitives/shadow";
import {
  createWindSprite,
  isWindSprite,
  updateWindSprites,
} from "@/libs/rendering/primitives/windSprites";
import type { GameFrame, GameRenderer } from "@/libs/rendering/runtime";
import type { WorldSpriteDescription } from "@/libs/rendering/sectorSprites";
import { WORLD_DETAIL } from "@/libs/rendering/worldDetail";
import {
  acquireCasterMaterial,
  acquireCasterSurfaces,
  type WorldShadows,
} from "@/libs/rendering/worldShadows";
import {
  sampleWorldWind,
  type WorldWind,
  worldWindGroup,
} from "@/libs/rendering/worldWind";

/**
 * Owns upright artwork in a Y-up world. Resolves after all art attempts, counting
 * skipped images in missing. Cancellation rejects. Zoom is renderer pixels per world unit.
 */
export const createWorldSprites = async (
  game: GameRenderer,
  descriptions: WorldSpriteDescription[],
  worldShadows?: WorldShadows,
) => {
  /** Physical casters provide their own footprint. */
  const needsContactShadow = (description: WorldSpriteDescription) =>
    description.shadow && !(worldShadows && description.shadowCaster);
  const assets = createSceneAssets();
  const masked: ReturnType<typeof acquireMaskedTexture>[] = [];
  const materials: ReturnType<WorldShadows["register"]>[] = [];
  // Physical shadow materials and frame topology download beside their artwork;
  // registration reuses these leases.
  const preparedMaterials = worldShadows
    ? descriptions
        .filter((description) => !description.mask && !description.unlit)
        .flatMap((description) => {
          const surfaces = acquireCasterSurfaces(description);
          const material = acquireCasterMaterial(description);
          return surfaces ? [material, surfaces] : [material];
        })
    : [];
  const releasePreparedMaterials = () => {
    for (const lease of preparedMaterials.splice(0)) lease.release();
  };
  let shadowLease: ReturnType<typeof acquireSoftShadowTexture> | null = null;
  const container = new Container();
  const entries: {
    sprite: Sprite;
    shadow?: Sprite;
    description: WorldSpriteDescription;
    groundY: number;
  }[] = [];
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const release of materials) release();
    materials.length = 0;
    releasePreparedMaterials();
    if (!container.destroyed)
      container.destroy({ children: true, texture: false, textureSource: false });
    shadowLease?.release();
    assets.dispose();
    for (const lease of masked) lease.release();
    masked.length = 0;
  };
  game.own(dispose);
  const settled = await Promise.allSettled(
    descriptions.map(async (description) => {
      const lease = description.mask
        ? acquireMaskedTexture(
            description.image,
            description.mask,
            description.rendition,
          )
        : null;
      if (lease) masked.push(lease);
      const texture = await (lease?.resource ??
        assets.texture(
          description.image,
          description.rendition,
          description.nearest ? "nearest" : "linear",
        ));
      return { texture, description };
    }),
  );
  let shadowTexture: Texture | null = null;
  if (!disposed && !game.signal.aborted && descriptions.some(needsContactShadow)) {
    shadowLease = acquireSoftShadowTexture();
    try {
      shadowTexture = await shadowLease.resource;
    } catch (error) {
      dispose();
      throw error;
    }
  }
  if (disposed || game.signal.aborted) {
    dispose();
    throw new DOMException("Scenery cancelled", "AbortError");
  }
  let missing = 0;
  let shadows: Container | null = null;
  const sourcePixels = new Map<Texture["source"], Uint8Array>();
  /** Decode each shared sheet once per scenery load; only occupied metadata survives this batch. */
  const readSourcePixels = (texture: Texture) => {
    let pixels = sourcePixels.get(texture.source);
    if (!pixels) {
      pixels = readTexturePixels(
        texture,
        texture.source.pixelWidth,
        texture.source.pixelHeight,
      );
      sourcePixels.set(texture.source, pixels);
    }
    return pixels;
  };
  for (const result of settled) {
    if (result.status === "fulfilled") {
      const { description } = result.value;
      let { texture } = result.value;
      if (texture && description.frame)
        texture = sharedFrameTexture(texture.source, description.frame);
      const sprite =
        description.mask || description.unlit
          ? new Sprite(texture)
          : createWindSprite(
              game.renderer,
              texture,
              description.wind == null
                ? 0
                : worldWindGroup(description.wind, description.small) + 1,
            );
      sprite.label = description.id;
      sprite.anchor.set(description.anchorX ?? 0.5, description.anchorY ?? 0.5);
      sprite.position.set(description.x, description.y);
      sprite.width =
        description.width ??
        (description.preserveAspect
          ? (description.size * texture.width) / texture.height
          : description.size);
      sprite.height = description.size;
      sprite.scale.y *= -1;
      if (description.shearY) {
        sprite.skew.y = Math.atan(description.shearY);
        sprite.scale.x /= Math.cos(sprite.skew.y);
      }
      sprite.tint = description.tint ?? 0xffffff;
      sprite.alpha = description.opacity ?? 1;
      sprite.rotation = description.rotation ?? 0;
      sprite.updateLocalTransform();
      const footY =
        description.entrance?.y ??
        description.y - description.size * (1 - (description.anchorY ?? 0.5));
      let groundY = description.groundY;
      if (
        !description.small &&
        !description.mask &&
        !description.unlit &&
        !description.entrance &&
        (description.kind === "decoration" || description.kind === "garden")
      ) {
        const contact = textureGroundContact(sprite.texture, () =>
          readSourcePixels(sprite.texture),
        );
        // Transparent padding belongs to the artwork, not to its painter-order ground contact.
        const foot = sprite.localTransform.apply({
          x: contact.x - sprite.anchor.x * sprite.texture.orig.width,
          y: contact.y - sprite.anchor.y * sprite.texture.orig.height,
        });
        groundY = foot.y;
      }
      let shadow: Sprite | undefined;
      if (worldShadows && !description.mask && !description.unlit)
        materials.push(worldShadows.register(sprite, description));
      if (needsContactShadow(description) && description.shadow && shadowTexture) {
        if (!shadows) {
          shadows = new Container();
          shadows.label = "scenery-shadows";
          container.addChildAt(shadows, 0);
        }
        // A shared contact mask grounds the footprint without projecting roof or canopy pixels onto the terrain.
        shadow = new Sprite(shadowTexture);
        shadow.anchor.set(0.5);
        shadow.position.set(description.x, footY);
        shadow.width = sprite.width * 0.7;
        shadow.height = Math.min(
          description.size * description.shadow,
          shadow.width * 0.3,
        );
        shadow.alpha = 0.6;
        shadow.label = `shadow:${description.id}`;
        shadows.addChild(shadow);
      }
      entries.push({ sprite, shadow, description, groundY });
      container.addChild(sprite);
    } else {
      missing++;
      console.warn("Map scenery unavailable", result.reason);
    }
  }
  sourcePixels.clear();
  await Promise.all(materials.map((material) => material.ready));
  releasePreparedMaterials();
  if (disposed || game.signal.aborted) {
    dispose();
    throw new DOMException("Scenery cancelled", "AbortError");
  }
  const wind = entries
    .filter(
      (entry) =>
        entry.description.wind !== null && entry.description.wind !== undefined,
    )
    .flatMap((entry) => {
      if (isWindSprite(entry.sprite)) return [];
      const sprite = entry.sprite;
      entry.sprite.updateLocalTransform();
      return [
        {
          ...entry,
          sprite,
          scaleY: entry.sprite.scale.y,
          offset: Number.NaN,
          rotation: entry.sprite.rotation,
          columnX: entry.sprite.localTransform.c,
          columnY: entry.sprite.localTransform.d,
        },
      ];
    });
  const hasGpuWind = entries.some(
    (entry) => isWindSprite(entry.sprite) && entry.description.wind != null,
  );
  const groundDetails = entries.filter((entry) => entry.description.small);
  let flatGround: Container | null = null;
  let detailZoom = Number.NaN;
  let attached: {
    ground?: RenderLayer;
    world: RenderLayer;
    ui: RenderLayer;
    offsetY: number;
  } | null = null;
  const contacts = entries.filter((entry) => entry.shadow);
  return {
    container,
    entries,
    missing,
    dispose,
    /** Render layers preserve scope ownership/transforms while keeping identity pins outside physical lighting. */
    attachLayers: (
      layers: { ground?: RenderLayer; world: RenderLayer; ui: RenderLayer },
      offsetY = 0,
    ) => {
      if (
        attached &&
        attached.ground === layers.ground &&
        attached.world === layers.world &&
        attached.ui === layers.ui &&
        attached.offsetY === offsetY
      )
        return;
      attached = { ...layers, offsetY };
      worldShadows?.invalidate();
      if (flatGround) flatGround.zIndex = -offsetY;
      for (const entry of entries) {
        // Draw contact masks after terrain, before upright artwork.
        if (entry.shadow) layers.ground?.attach(entry.shadow);
        entry.sprite.zIndex = -(entry.groundY + offsetY);
        // Ground cover stays below upright scenery at every zoom; screen size controls only its fade.
        if (
          entry.description.small &&
          layers.ground &&
          !entry.description.mask &&
          !entry.description.unlit
        ) {
          flatGround ??= new Container({
            isRenderGroup: container.renderable,
            label: "flat-ground",
          });
          if (!flatGround.parent) container.addChild(flatGround);
          flatGround.zIndex = -offsetY;
          if (entry.sprite.parent !== flatGround) flatGround.addChild(entry.sprite);
          layers.ground.attach(flatGround);
          continue;
        }
        if (flatGround && entry.sprite.parent === flatGround)
          container.addChild(entry.sprite);
        (entry.description.mask || entry.description.unlit
          ? layers.ui
          : layers.world
        ).attach(entry.sprite);
      }
      layers.world.sortRenderLayerChildren();
      layers.ui.sortRenderLayerChildren();
    },
    animate: (frame: GameFrame, zoom: number, sampledWind?: WorldWind) => {
      if (disposed) return;
      for (const entry of contacts) {
        if (entry.shadow)
          entry.shadow.visible =
            entry.sprite.visible && game.visualEffects?.shadows !== false;
      }
      if (zoom !== detailZoom && groundDetails.length) {
        detailZoom = zoom;
        const [hidden, visible] = WORLD_DETAIL.groundFadePixels;
        for (const entry of groundDetails) {
          const pixels = Math.abs(entry.sprite.height) * zoom;
          const fade =
            visible > hidden
              ? Math.max(0, Math.min(1, (pixels - hidden) / (visible - hidden)))
              : 1;
          entry.sprite.alpha =
            (entry.description.opacity ?? 1) * fade * fade * (3 - 2 * fade);
          entry.sprite.renderable = entry.sprite.alpha > 0;
          if (entry.shadow) entry.shadow.renderable = entry.sprite.renderable;
        }
        if (flatGround && !flatGround.children.length) {
          flatGround.destroy();
          flatGround = null;
        }
        flatGround?.sortChildren();
        attached?.ground?.sortRenderLayerChildren();
        attached?.world.sortRenderLayerChildren();
        worldShadows?.invalidate();
      }
      if (!wind.length && !hasGpuWind) return;
      const breeze =
        sampledWind ?? sampleWorldWind(frame, zoom, game.visualEffects?.wind);
      if (hasGpuWind) updateWindSprites(game.renderer, breeze);
      for (const entry of wind) {
        const { sprite, description } = entry;
        if (!sprite.renderable) continue;
        const group = worldWindGroup(description.wind ?? 0, description.small);
        const dx = (group < 4 ? breeze.large[group] : breeze.small[group - 4]) ?? 0;
        if (entry.offset === dx) continue;
        entry.offset = dx;
        const shift = 1 - (description.anchorY ?? 0.5);
        // Counter-scale the skew so the root row and physical height remain fixed.
        const columnX = entry.columnX - dx / sprite.texture.orig.height;
        const scaleY = Math.sign(entry.scaleY) * Math.hypot(columnX, entry.columnY);
        sprite.scale.y = scaleY;
        sprite.skew.x =
          entry.rotation - Math.atan2(-columnX / scaleY, entry.columnY / scaleY);
        sprite.position.set(description.x + dx * shift, description.y);
      }
    },
  };
};
