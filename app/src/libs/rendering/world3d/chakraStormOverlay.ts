import type { Vector3 } from "three";
import type { CsState } from "@/libs/chakraStorm/sim";

/** Screen-size semantic labels and edge pointers remain legible independently of camera distance and scene depth. */
export const createChakraStormOverlay = (mount: HTMLElement) => {
  const canvas = document.createElement("canvas"),
    ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Scout indicators are unavailable");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText =
    "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
  mount.append(canvas);
  return {
    render: (options: {
      state: CsState;
      now: number;
      reduced: boolean;
      width: number;
      height: number;
      project: (x: number, y: number, above?: number) => Vector3;
      actors: ReadonlyMap<number, { x: number; y: number }>;
      flash?: { color: number; alpha: number };
    }) => {
      const { state, width, height, project } = options,
        dpr = Math.min(2, window.devicePixelRatio || 1);
      if (
        canvas.width !== Math.ceil(width * dpr) ||
        canvas.height !== Math.ceil(height * dpr)
      ) {
        canvas.width = Math.ceil(width * dpr);
        canvas.height = Math.ceil(height * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.textAlign = "center";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#191d1b";
      ctx.font = "700 12px Arial,sans-serif";
      const pointer = (p: Vector3, color: string, size: number) => {
        if (
          p.z >= -1 &&
          p.z <= 1 &&
          p.x >= 0 &&
          p.x <= width &&
          p.y >= 0 &&
          p.y <= height
        )
          return;
        const dx = p.x - width / 2,
          dy = p.y - height / 2,
          reach = Math.min(
            (width / 2 - 22) / Math.max(1, Math.abs(dx)),
            (height / 2 - 22) / Math.max(1, Math.abs(dy)),
          ),
          px = width / 2 + dx * reach,
          py = height / 2 + dy * reach,
          length = Math.hypot(dx, dy) || 1,
          ux = dx / length,
          uy = dy / length,
          tip = size * (options.reduced ? 1 : 1 + Math.sin(options.now / 160) * 0.12);
        ctx.beginPath();
        ctx.moveTo(px + ux * tip, py + uy * tip);
        ctx.lineTo(
          px - uy * tip * 0.6 - ux * tip * 0.5,
          py + ux * tip * 0.6 - uy * tip * 0.5,
        );
        ctx.lineTo(
          px + uy * tip * 0.6 - ux * tip * 0.5,
          py - ux * tip * 0.6 - uy * tip * 0.5,
        );
        ctx.closePath();
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.fill();
      };
      for (const enemy of state.enemies) {
        if (enemy.hp <= 0 || (!enemy.elite && enemy.kind !== "boss")) continue;
        const at = options.actors.get(enemy.id) ?? enemy,
          boss = enemy.kind === "boss",
          color = boss ? "#ff6b6b" : "#ffb02e",
          p = project(at.x, at.y, (3 * enemy.radius) / 0.4 + 0.3);
        pointer(p, color, boss ? 16 : 11);
        if (boss && p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height) {
          ctx.strokeText(enemy.name || "RAID CAPTAIN", p.x, p.y);
          ctx.fillStyle = "#ffd36b";
          ctx.fillText(enemy.name || "RAID CAPTAIN", p.x, p.y);
        }
      }
      for (const orb of state.orbs) {
        if (orb.kind === "scroll") pointer(project(orb.x, orb.y, 0.5), "#ffd36b", 11);
        else if (orb.kind === "onigiri")
          pointer(project(orb.x, orb.y, 0.5), "#7dff9a", 9);
        else if (orb.kind === "talisman")
          pointer(project(orb.x, orb.y, 0.5), "#8fd3ff", 9);
      }
      const flash = options.flash;
      if (flash && flash.alpha > 0) {
        ctx.globalAlpha = flash.alpha;
        ctx.fillStyle = `#${flash.color.toString(16).padStart(6, "0")}`;
        ctx.fillRect(0, 0, width, height);
        ctx.globalAlpha = 1;
      }
    },
    dispose: () => canvas.remove(),
  };
};
