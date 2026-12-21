import { prepareCharacterIndices } from "@/libs/rendering/world3d/characterIndices";
import {
  type FittedPaintJob,
  type FittedPaintResult,
  paintFittedAtlas,
} from "@/libs/rendering/world3d/fittedPaint";

const canvas = (width: number, height: number) => new OffscreenCanvas(width, height);
const scope = self as unknown as {
  onmessage: (event: MessageEvent<FittedPaintJob>) => void;
  postMessage: (result: FittedPaintResult, transfer: Transferable[]) => void;
};

scope.onmessage = ({ data }) => {
  const { width, height } = data.base.image;
  const target = canvas(width, height);
  try {
    const pending = data.figures && prepareCharacterIndices(data.figures);
    paintFittedAtlas(target, data, canvas);
    const image = target.transferToImageBitmap();
    if (!pending) {
      scope.postMessage({ image }, [image]);
      return;
    }
    void pending.then((cuts) => {
      scope.postMessage({ image, cuts }, [
        image,
        ...(cuts?.map((cut) => cut.buffer) ?? []),
      ]);
    });
  } finally {
    // The worker owns only the structured clones. Other outfits still use the originals.
    for (const layer of [data.base, ...data.layers]) {
      if (layer.image instanceof ImageBitmap) layer.image.close();
      if (layer.mask instanceof ImageBitmap) layer.mask.close();
    }
  }
};
