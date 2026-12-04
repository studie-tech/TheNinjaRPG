import type { Vector3 } from "three";
import type { TdEvent, TdState } from "@/libs/towerDefense/sim";

/** Keep currency and role labels at readable screen sizes; world art, meters and effects retain physical scene depth. */
export const createTowerDefenseOverlay = (mount: HTMLElement) => {
  const canvas = document.createElement("canvas"),
    ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Battlefield indicators are unavailable");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText =
    "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
  mount.append(canvas);
  const labels: { x: number; y: number; text: string; at: number }[] = [];
  return {
    event: (event: TdEvent, now: number) => {
      if (labels.length >= 40) labels.shift();
      if (event.type === "ryo") {
        const reason = {
          wave: "wave cleared",
          interest: "interest",
          early: "called early",
          loot: "",
        }[event.source];
        labels.push({
          ...event,
          text: `+${event.amount} ryo${reason ? ` · ${reason}` : ""}`,
          at: now,
        });
      } else if (event.type === "kill" && event.ryo > 0)
        labels.push({ ...event, text: `+${event.ryo}`, at: now });
    },
    render: (options: {
      state: TdState;
      now: number;
      reduced: boolean;
      width: number;
      height: number;
      project: (x: number, y: number, above?: number) => Vector3;
      actors: ReadonlyMap<number, { x: number; y: number }>;
      flash?: { color: number; alpha: number };
    }) => {
      const { state, now, reduced, width, height, project } = options,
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
      const text = (value: string, p: Vector3, color: string, size: number) => {
        ctx.font = `700 ${size}px Arial,sans-serif`;
        ctx.strokeText(value, p.x, p.y);
        ctx.fillStyle = color;
        ctx.fillText(value, p.x, p.y);
      };
      for (const enemy of state.enemies) {
        if (!enemy.boss && !enemy.elite && !enemy.camo) continue;
        const at = options.actors.get(enemy.id) ?? enemy,
          p = project(at.x, at.y, 3 * enemy.size * (enemy.boss ? 1.25 : 1) + 0.3);
        text(
          enemy.boss ? (enemy.titan ? "TITAN" : "BOSS") : enemy.camo ? "◇" : "◆",
          p,
          enemy.boss ? "#ffd36b" : enemy.camo ? "#bda6ff" : "#ffb96b",
          enemy.boss ? 13 : 11,
        );
      }
      for (let i = labels.length - 1; i >= 0; i--) {
        const label = labels[i];
        if (!label) continue;
        const age = (now - label.at) / 1000;
        if (age >= 1.2) {
          labels.splice(i, 1);
          continue;
        }
        const p = project(label.x, label.y, 2.2);
        p.y -= reduced ? 0 : age * 28;
        ctx.globalAlpha = Math.min(1, (1.2 - age) * 3);
        text(label.text, p, "#ffd36b", 13);
        ctx.globalAlpha = 1;
      }
      if (options.flash && options.flash.alpha > 0) {
        ctx.globalAlpha = options.flash.alpha;
        ctx.fillStyle = `#${options.flash.color.toString(16).padStart(6, "0")}`;
        ctx.fillRect(0, 0, width, height);
        ctx.globalAlpha = 1;
      }
    },
    dispose: () => {
      labels.length = 0;
      canvas.remove();
    },
  };
};
