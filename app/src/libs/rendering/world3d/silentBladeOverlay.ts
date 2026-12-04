import type { Vector3 } from "three";
import type { SbEvent, SbState } from "@/libs/silentBlade/sim";

/** Keep stealth indicators legible at a fixed screen size without adding a material draw for each guard. */
export const createSilentBladeOverlay = (mount: HTMLElement) => {
  const canvas = document.createElement("canvas"),
    ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Camp indicators are unavailable");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText =
    "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
  mount.append(canvas);
  const pickups: { x: number; y: number; value: number; at: number }[] = [];
  let width = 0,
    height = 0;
  const label = (text: string, x: number, y: number, color: string, size = 23) => {
    ctx.font = `900 ${size}px Arial,sans-serif`;
    ctx.textAlign = "center";
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#171b19";
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  };
  return {
    /** Collected marks remain visible above their pickup without introducing another world material. */
    event: (event: SbEvent, now: number) => {
      if (event.type === "pouch" && pickups.length < 24)
        pickups.push({ ...event, at: now });
    },
    /** Only semantic labels and outlines live here; terrain, cover, figures and smoke use physical scene depth. */
    render: (options: {
      state: SbState;
      started: boolean;
      now: number;
      reduced: boolean;
      width: number;
      height: number;
      project: (x: number, y: number, above?: number) => Vector3;
      projectActor: (id: number | null, above?: number) => Vector3;
      hidden: boolean;
      flash: number;
      won: boolean;
    }) => {
      const o = options,
        dpr = Math.min(2, window.devicePixelRatio || 1);
      if (
        width !== o.width ||
        height !== o.height ||
        canvas.width !== Math.ceil(o.width * dpr)
      ) {
        width = o.width;
        height = o.height;
        canvas.width = Math.ceil(width * dpr);
        canvas.height = Math.ceil(height * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const ring = (x: number, y: number, color: string, radius: number) => {
        ctx.beginPath();
        ctx.ellipse(x, y, radius, radius * 0.42, 0, 0, Math.PI * 2);
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.stroke();
      };
      const hero = o.projectActor(null);
      ring(hero.x, hero.y, o.hidden ? "#a5e5ff" : "#e8fbff", 13);
      if (!o.started) {
        const top = o.projectActor(null, 2.1);
        label("YOU", top.x, top.y - 8, "#7fe0ff", 20);
        label("▼", top.x, top.y + 8, "#7fe0ff", 15);
      }
      const placed: { x: number; y: number }[] = [];
      const pointer = (p: Vector3, color: string, size: number) => {
        if (p.x >= 8 && p.x <= width - 8 && p.y >= 0 && p.y <= height) return;
        const dx = p.x - width / 2,
          dy = p.y - height / 2,
          top = 76 + (o.state.level.deadline === null ? 0 : 20),
          left = 22,
          right = width - 22,
          bottom = height - 26;
        const gain = Math.min(
          (dx > 0 ? right - width / 2 : width / 2 - left) / Math.max(1, Math.abs(dx)),
          (dy > 0 ? bottom - height / 2 : height / 2 - top) / Math.max(1, Math.abs(dy)),
        );
        let x = width / 2 + dx * gain,
          y = height / 2 + dy * gain;
        if (x > width - 96 && y > height - 96) {
          if (Math.abs(dx) > Math.abs(dy)) y = height - 96;
          else x = width - 96;
        }
        for (
          let i = 0;
          i < 6 &&
          placed.some(
            (p) => Math.abs(p.x - x) < size * 2.2 && Math.abs(p.y - y) < size * 2.2,
          );
          i++
        ) {
          if (y < top + size || y > bottom - size)
            x += x < width / 2 ? size * 2.4 : -size * 2.4;
          else y += y < height / 2 ? size * 2.4 : -size * 2.4;
        }
        x = Math.max(left, Math.min(right, x));
        y = Math.max(top, Math.min(bottom, y));
        placed.push({ x, y });
        const angle = Math.atan2(dy, dx);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle);
        ctx.beginPath();
        ctx.moveTo(size, 0);
        ctx.lineTo(-size * 0.8, size * 0.55);
        ctx.lineTo(-size * 0.35, 0);
        ctx.lineTo(-size * 0.8, -size * 0.55);
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      };
      for (const guard of o.state.guards) {
        if (guard.state === "down" || guard.state === "grabbed") continue;
        const at = o.projectActor(
            guard.id,
            guard.kind === "hound" ? 1.1 : guard.kind === "captain" ? 2.45 : 2.05,
          ),
          stunned = o.state.tick < guard.stunUntil;
        const wary = guard.state === "suspicious" || guard.state === "search",
          alert = guard.state === "alert";
        if (stunned || wary || alert) {
          label(
            stunned ? "~" : alert ? "!" : "?",
            at.x,
            at.y,
            alert ? "#ff4d4d" : stunned ? "#b8c4ff" : "#ffd36b",
          );
          if (wary && guard.suspicion > 0.02) {
            ctx.beginPath();
            ctx.arc(
              at.x,
              at.y - 8,
              16,
              -Math.PI / 2,
              -Math.PI / 2 + Math.PI * 2 * Math.min(1, guard.suspicion),
            );
            ctx.strokeStyle = "#ffd36b";
            ctx.lineWidth = 3;
            ctx.stroke();
          }
        } else if (guard.target) {
          label("◆", at.x, at.y, "#ff4d4d", 18);
        }
        if (guard.target) {
          const foot = o.projectActor(guard.id);
          ring(foot.x, foot.y, "#ff5959", 12);
          if (o.started) pointer(at, "#ff4d4d", width >= 640 ? 16 : 13);
        }
      }
      for (const pouch of o.state.pouches) {
        const at = o.project(pouch.x, pouch.y, 0.4);
        ctx.beginPath();
        ctx.arc(at.x, at.y, 9, 0, Math.PI * 2);
        ctx.strokeStyle = "#ffd36b";
        ctx.lineWidth = 2;
        ctx.stroke();
        if (o.started) pointer(at, "#f5b301", 9);
      }
      for (let i = pickups.length - 1; i >= 0; i--) {
        const p = pickups[i];
        if (!p) continue;
        const age = (o.now - p.at) / 1000;
        if (age >= 1.1) {
          pickups.splice(i, 1);
          continue;
        }
        const at = o.project(p.x, p.y, 1.2);
        ctx.globalAlpha = Math.min(1, (1.1 - age) * 3);
        label(
          `+${p.value} marks`,
          at.x,
          at.y - (o.reduced ? 0 : age * 24),
          "#ffd36b",
          15,
        );
        ctx.globalAlpha = 1;
      }
      if (o.flash > 0) {
        ctx.globalAlpha = o.flash;
        ctx.fillStyle = o.won ? "#fff3c4" : "#ff2a2a";
        ctx.fillRect(0, 0, width, height);
        ctx.globalAlpha = 1;
      }
    },
    dispose: () => canvas.remove(),
  };
};
