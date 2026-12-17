import { type Camera, Vector3 } from "three";
import { farmPlotPosition } from "@/libs/rendering/scenes/farmLayout";
import type { createFarmCrops } from "@/libs/rendering/world3d/farmCrops";
import type { FarmPlotState } from "@/validators/farming";

/** Screen-size plot statuses stay readable over real plant geometry without adding scene textures. */
export const createFarmOverlay = (mount: HTMLElement) => {
  const canvas = document.createElement("canvas"),
    ctx = canvas.getContext("2d"),
    point = new Vector3();
  if (!ctx) throw new Error("Farm indicators are unavailable");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText =
    "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
  mount.append(canvas);
  const indicators: { x: number; y: number; slot: number }[] = [];
  return {
    dispose: () => canvas.remove(),
    hit: (x: number, y: number) =>
      indicators.find(
        (badge) => Math.abs(x - badge.x) <= 7 && Math.abs(y - badge.y) <= 7,
      )?.slot,
    render: (
      plots: readonly FarmPlotState[],
      total: number,
      camera: Camera,
      width: number,
      height: number,
      status: ReturnType<typeof createFarmCrops>["status"],
    ) => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (
        canvas.width !== Math.ceil(width * dpr) ||
        canvas.height !== Math.ceil(height * dpr)
      ) {
        canvas.width = Math.ceil(width * dpr);
        canvas.height = Math.ceil(height * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      indicators.length = 0;
      ctx.clearRect(0, 0, width, height);
      ctx.font = "700 9px Arial,sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const plot of plots) {
        if (!plot.seedItemId) continue;
        const at = farmPlotPosition(plot.slotIndex, total);
        point.set(at.x, 0.15, at.y + 0.7).project(camera);
        if (point.z < -1 || point.z > 1) continue;
        const x = ((point.x + 1) * width) / 2,
          y = ((1 - point.y) * height) / 2,
          s = status(plot);
        const badges: { color: string; label: string }[] = [];
        if (s !== "ready")
          badges.push({
            color: s === "unavailable" ? "#a74032" : "#52634b",
            label: s === "unavailable" ? "!" : "…",
          });
        if (plot.isReady) badges.push({ color: "#97700d", label: "✓" });
        else if (plot.canWater) badges.push({ color: "#167bba", label: "drop" });
        if (plot.fertilizerApplied) badges.push({ color: "#7a5d19", label: "leaf" });
        for (const [i, badge] of badges.entries()) {
          const bx = x + (i - (badges.length - 1) / 2) * 13;
          ctx.beginPath();
          indicators.push({ x: bx, y, slot: plot.slotIndex });
          ctx.roundRect(bx - 5.5, y - 5.5, 11, 11, 3);
          ctx.fillStyle = badge.color;
          ctx.fill();
          ctx.strokeStyle = "#eee5c6";
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.fillStyle = "#fff7de";
          if (badge.label === "drop") {
            ctx.beginPath();
            ctx.moveTo(bx, y - 3.5);
            ctx.bezierCurveTo(bx - 5, y + 2, bx + 5, y + 5, bx, y - 3.5);
            ctx.fill();
          } else if (badge.label === "leaf") {
            ctx.beginPath();
            ctx.ellipse(bx, y, 2, 3.5, 0.65, 0, Math.PI * 2);
            ctx.fill();
          } else ctx.fillText(badge.label, bx, y + 0.5);
        }
      }
    },
  };
};
