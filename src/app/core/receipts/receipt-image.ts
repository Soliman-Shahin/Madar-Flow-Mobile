/**
 * Image helpers for receipt scanning. Everything runs on the device with
 * canvas; nothing is uploaded from here.
 */

export async function loadBitmap(file: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return await createImageBitmap(file);
  }
}

function drawScaled(bitmap: ImageBitmap, maxSide: number): HTMLCanvasElement {
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas unavailable');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function toBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality?: number
): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('encode failed'))),
      type,
      quality
    )
  );
}

/**
 * Draws the photo at a size tesseract reads well. Receipts are tall and
 * narrow, so the size is chosen from the width (about 1600 px, small photos
 * are enlarged up to 2.5x) and capped by total pixels, instead of capping the
 * longest side, which left a long receipt only ~500 px wide.
 */
function drawForOcr(bitmap: ImageBitmap): HTMLCanvasElement {
  const TARGET_WIDTH = 1600;
  const MAX_PIXELS = 9_000_000;
  const shortSide = Math.min(bitmap.width, bitmap.height);
  let scale = Math.min(2.5, TARGET_WIDTH / shortSide);
  const pixels = bitmap.width * bitmap.height * scale * scale;
  if (pixels > MAX_PIXELS) scale *= Math.sqrt(MAX_PIXELS / pixels);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas unavailable');
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/**
 * Grayscale plus auto-levels: the 2nd and 98th percentile of brightness are
 * stretched to black and white. Operates on RGBA bytes in place.
 */
export function grayscaleAutoLevels(
  d: Uint8ClampedArray,
  pixelCount: number
): void {
  const hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) {
    const g = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000;
    d[i] = d[i + 1] = d[i + 2] = g;
    hist[g | 0]++;
  }
  let acc = 0;
  let lo = 0;
  let hi = 255;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= pixelCount * 0.02) {
      lo = v;
      break;
    }
  }
  acc = 0;
  for (let v = 255; v >= 0; v--) {
    acc += hist[v];
    if (acc >= pixelCount * 0.02) {
      hi = v;
      break;
    }
  }
  const range = Math.max(1, hi - lo);
  for (let i = 0; i < d.length; i += 4) {
    const v = Math.max(0, Math.min(255, ((d[i] - lo) * 255) / range));
    d[i] = d[i + 1] = d[i + 2] = v;
  }
}

/**
 * Adaptive (Bradley) threshold with an integral image: each pixel is compared
 * with the mean of its neighbourhood, so shadows, uneven light and faded
 * thermal paper turn into clean black text on white. Expects grayscale RGBA.
 */
export function adaptiveThreshold(
  d: Uint8ClampedArray,
  width: number,
  height: number
): void {
  const w1 = width + 1;
  const integral = new Float64Array(w1 * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += d[(y * width + x) * 4];
      integral[(y + 1) * w1 + x + 1] = integral[y * w1 + x + 1] + row;
    }
  }
  const half = Math.max(8, Math.round(width / 24));
  const ratio = 0.9; // a pixel 10% darker than its surroundings is ink
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - half);
    const y1 = Math.min(height - 1, y + half);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - half);
      const x1 = Math.min(width - 1, x + half);
      const count = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum =
        integral[(y1 + 1) * w1 + x1 + 1] -
        integral[y0 * w1 + x1 + 1] -
        integral[(y1 + 1) * w1 + x0] +
        integral[y0 * w1 + x0];
      const i = (y * width + x) * 4;
      const v = d[i] * count <= sum * ratio ? 0 : 255;
      d[i] = d[i + 1] = d[i + 2] = v;
    }
  }
}

/**
 * Prepares a receipt photo for tesseract: sized by width, grayscale with
 * auto-levels and (by default) adaptive binarization. `binarize: false` gives
 * the softer grayscale version, used as a second attempt.
 */
export async function prepareForOcr(
  bitmap: ImageBitmap,
  options: { binarize?: boolean } = {}
): Promise<Blob> {
  const canvas = drawForOcr(bitmap);
  const ctx = canvas.getContext('2d')!;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  grayscaleAutoLevels(img.data, canvas.width * canvas.height);
  if (options.binarize !== false) {
    adaptiveThreshold(img.data, canvas.width, canvas.height);
  }
  ctx.putImageData(img, 0, 0);
  return toBlob(canvas, 'image/png');
}

/** A small picture to keep with the transaction (about 20-40 KB). */
export async function makeThumbnail(
  bitmap: ImageBitmap,
  maxSide = 320,
  quality = 0.6
): Promise<string> {
  const canvas = drawScaled(bitmap, maxSide);
  const blob = await toBlob(canvas, 'image/jpeg', quality);
  return blobToDataUrl(blob);
}

/** A reduced picture for the online reader. */
export async function makeUploadImage(bitmap: ImageBitmap): Promise<Blob> {
  return toBlob(drawScaled(bitmap, 1400), 'image/jpeg', 0.72);
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
