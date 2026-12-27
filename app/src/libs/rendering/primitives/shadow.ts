import { Texture } from "pixi.js";
import { createLeaseCache } from "@/libs/rendering/leaseCache";

/** Creates a soft ellipse to share within a scene; its owner must destroy the texture/source. */
export const createSoftShadowTexture = () => {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 64;
  const context = canvas.getContext("2d");
  if (context) {
    context.scale(2, 1);
    const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, "rgba(0,0,0,.45)");
    gradient.addColorStop(1, "rgba(0,0,0,0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 64, 64);
  }
  return Texture.from(canvas, true);
};

let contactTexture: Texture | null = null;
const contacts = createLeaseCache<Texture>({
  load: async () => {
    contactTexture = createSoftShadowTexture();
    return contactTexture;
  },
  unload: async () => {
    contactTexture?.destroy(true);
    contactTexture = null;
  },
  bytes: (texture) => texture.width * texture.height * 4,
  idleBudget: 0,
});

/** Actors and scenery lease one contact mask; the final release destroys its texture and source. */
export const acquireSoftShadowTexture = () => contacts.acquire("contact");
