/** Mount a non-interactive scene overlay and prepare each frame in CSS pixels. */
export const createOverlayCanvas = (mount: HTMLElement, label: string) => {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error(`${label} indicators are unavailable`);
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText =
    "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
  mount.append(canvas);
  const beginFrame = (width: number, height: number) => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pixelWidth = Math.ceil(width * dpr);
    const pixelHeight = Math.ceil(height * dpr);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
  };
  return { canvas, ctx, beginFrame };
};
