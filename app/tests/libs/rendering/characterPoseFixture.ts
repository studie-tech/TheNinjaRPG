import { Matrix4 } from "three";
import type { createCharacterPoseAtlas } from "@/libs/rendering/world3d/characterPoseAtlas";

/** Decode three consecutive RGBA texels as the crowd vertex shader does. */
export const poseMatrix = (
  atlas: Pick<ReturnType<typeof createCharacterPoseAtlas>, "texture">,
  frame: number,
  joint: number,
) => {
  const { data, width } = atlas.texture.image;
  if (!(data instanceof Float32Array)) throw new Error("Missing floating pose table");
  const start = frame * width * 4 + joint * 12;
  return new Matrix4()
    .fromArray([...data.slice(start, start + 12), 0, 0, 0, 1])
    .transpose();
};
