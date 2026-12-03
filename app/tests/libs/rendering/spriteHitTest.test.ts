import { describe, expect, it, vi } from "bun:test";
import { BufferImageSource, Container, Rectangle, Sprite, Texture } from "pixi.js";
import { createSpriteHitTest } from "@/libs/rendering/spriteHitTest";

describe("static sprite picking", () => {
  it("samples atlas coverage through anchors, trim, mirrored scale, rotation, pan and zoom", () => {
    const pixels = new Uint8Array(8 * 8 * 4);
    pixels[(3 * 8 + 4) * 4 + 3] = 255;
    pixels[(4 * 8 + 3) * 4 + 3] = 1;
    const texture = new Texture({
      source: new BufferImageSource({ resource: pixels, width: 8, height: 8 }),
      frame: new Rectangle(2, 2, 4, 4),
      orig: new Rectangle(0, 0, 8, 8),
      trim: new Rectangle(1, 2, 4, 4),
    });
    const sprite = new Sprite(texture);
    sprite.anchor.set(0.25, 0.75);
    sprite.scale.set(-3, 5);
    sprite.rotation = 0.3;
    sprite.skew.y = 0.15;
    sprite.alpha = 0.45;
    const world = new Container();
    world.addChild(sprite);
    const read = vi.fn(() => pixels);
    const hit = createSpriteHitTest(sprite, read);
    try {
      for (const zoom of [0.8, 2.3]) {
        world.scale.set(zoom, -zoom);
        world.position.set(120 * zoom, 90);
        const check = (x: number, y: number, expected: boolean) => {
          const point = sprite.toGlobal({ x: x + 1 - 2, y: y + 2 - 6 });
          expect(hit(point.x, point.y)).toBe(expected);
        };
        check(2.5, 1.5, true);
        check(1.5, 2.5, true);
        check(0.5, 0.5, false);
        check(2.5, 2.5, false);
        check(-0.5, 1.5, false);
        check(4.5, 1.5, false);
      }
      expect(read).toHaveBeenCalledTimes(1);
    } finally {
      world.destroy({ children: true });
      texture.destroy(true);
    }
  });

  it("shares coverage between views of the same frame and keeps adjacent atlas frames separate", () => {
    const pixels = new Uint8Array(8 * 4 * 4);
    pixels[3] = 255;
    const source = new BufferImageSource({ resource: pixels, width: 8, height: 4 });
    const textures = [0, 0, 4].map(
      (x) => new Texture({ source, frame: new Rectangle(x, 0, 4, 4) }),
    );
    const sprites = textures.map((texture) => new Sprite(texture));
    const read = vi.fn(() => pixels);
    try {
      const hits = sprites.map((sprite) => createSpriteHitTest(sprite, read));
      expect(hits.map((hit) => hit(0.5, 0.5))).toEqual([true, true, false]);
      expect(read).toHaveBeenCalledTimes(2);
    } finally {
      for (const sprite of sprites) sprite.destroy();
      for (const texture of textures) texture.destroy(false);
      source.destroy();
    }
  });

  it("keeps unreadable artwork selectable within its bounds", () => {
    const texture = new Texture({
      source: new BufferImageSource({
        resource: new Uint8Array(4),
        width: 1,
        height: 1,
      }),
    });
    const sprite = new Sprite(texture);
    const hit = createSpriteHitTest(sprite, () => {
      throw new Error("Pixel access unavailable");
    });
    try {
      expect(hit(0.5, 0.5)).toBe(true);
      expect(hit(2, 0.5)).toBe(false);
    } finally {
      sprite.destroy();
      texture.destroy(true);
    }
  });
});
