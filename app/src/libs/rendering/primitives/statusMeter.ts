import { Container, Sprite, Texture } from "pixi.js";
import { createStatusMeterState } from "@/libs/rendering/statusMeterState";

/** Flat color sprites keep status updates inside the normal sprite batch. */
export const createStatusMeter = (options: {
  width: number;
  height: number;
  color: number;
  backgroundColor?: number;
  trackColor?: number;
  y: number;
  x?: number;
  /** Lost value lingers in this color, then drains into the new value. */
  trailColor?: number;
}) => {
  const container = new Container();
  const rect = (color: number, x: number, y: number, width: number, height: number) => {
    const sprite = new Sprite(Texture.WHITE);
    sprite.tint = color;
    sprite.position.set(x, y);
    sprite.width = width;
    sprite.height = height;
    return sprite;
  };
  const { width, height } = options;
  const border = Math.min(height / 2, Math.max(1 / 3, Math.min(4 / 3, height / 6)));
  const background = rect(
    options.backgroundColor ?? 0x000000,
    0,
    -height / 2,
    width,
    height,
  );
  const track = rect(
    options.trackColor ?? 0x808080,
    border / 2,
    -height / 2 + border / 2,
    width - border,
    height - border,
  );
  const fill = rect(options.color, 0, 0, 1, height - border);
  fill.position.set(border / 2, -height / 2 + border / 2);
  const trail =
    options.trailColor === undefined
      ? null
      : rect(
          options.trailColor,
          border / 2,
          -height / 2 + border / 2,
          1,
          height - border,
        );
  container.position.set(options.x ?? width / 2, options.y);
  container.addChild(background, track, fill, ...(trail ? [trail] : []));
  const state = createStatusMeterState();
  const showTrail = () => {
    if (!trail) return;
    // Only the lost section shows, directly after what remains.
    trail.visible = state.trail > state.value;
    trail.x = border / 2 + (width - border) * state.value;
    trail.width = Math.max(0, (width - border) * (state.trail - state.value));
  };
  return {
    container,
    set: (fraction: number, color = options.color) => {
      fill.tint = color;
      if (!state.set(fraction)) return;
      fill.width = Math.max(0, (width - border) * state.value);
      fill.visible = state.value > 0;
      showTrail();
    },
    /** Drain lost value after a beat; true while it is still on show. */
    drain: (deltaMs: number, reducedMotion = false) => {
      if (!trail) return false;
      const draining = state.drain(deltaMs, reducedMotion);
      showTrail();
      return draining;
    },
  };
};
