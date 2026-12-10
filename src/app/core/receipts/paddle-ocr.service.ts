import { Injectable } from '@angular/core';

/**
 * On-device PaddleOCR (PP-OCRv3 detection + Arabic recognition) running on
 * onnxruntime-web (WASM). Models ship inside the app (assets/ocr/paddle).
 * Returns the text as lines, ordered top to bottom, with the boxes of one
 * row ordered left to right and separated by spaces proportional to the gap.
 */

import { PaddleBox, boxesToText, ctcDecode, reverseArabicRuns } from './paddle-text';

export type { PaddleBox };

const DET_MEAN = [0.485, 0.456, 0.406];
const DET_STD = [0.229, 0.224, 0.225];
const DET_WIDTH = 960;
const TILE_H = 960;
const TILE_STEP = 800;
const DET_THRESH = 0.3;
const BOX_THRESH = 0.55;
const UNCLIP = 1.6;
const REC_H = 48;
const REC_MAX_W = 1600;

@Injectable({ providedIn: 'root' })
export class PaddleOcrService {
  private ort: any;
  private det: any;
  private rec: any;
  private dict: string[] = [];
  private loading?: Promise<void>;

  private base(): string {
    return new URL('assets/ocr/', document.baseURI).href;
  }

  private load(): Promise<void> {
    this.loading ??= (async () => {
      const ort: any = await import('onnxruntime-web/wasm');
      ort.env.wasm.wasmPaths = this.base() + 'ort/';
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.proxy = false;
      const opts = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
      const get = async (n: string) =>
        new Uint8Array(
          await (await fetch(this.base() + 'paddle/' + n)).arrayBuffer()
        );
      this.det = await ort.InferenceSession.create(await get('det.onnx'), opts);
      this.rec = await ort.InferenceSession.create(await get('rec.onnx'), opts);
      const txt = await (await fetch(this.base() + 'paddle/dict.txt')).text();
      this.dict = ['', ...txt.split(/\r?\n/).filter((l) => l.length), ' '];
      this.ort = ort;
    })().catch((e) => {
      this.loading = undefined;
      throw e;
    });
    return this.loading;
  }

  /** Recognises boxes (with text) in an image; coordinates are in image px. */
  async recognizeBoxes(
    image: Blob,
    onProgress?: (fraction: number) => void
  ): Promise<PaddleBox[]> {
    await this.load();
    const bmp = await createImageBitmap(image, { imageOrientation: 'from-image' }).catch(
      () => createImageBitmap(image)
    );
    try {
      // Detection works at ~960 px width; the page is cut into overlapping
      // tiles so a long receipt keeps its text size.
      const scale = Math.min(1, DET_WIDTH / bmp.width);
      const w = Math.max(32, Math.round((bmp.width * scale) / 32) * 32);
      const sw = w / bmp.width;
      const fullH = Math.round(bmp.height * sw);
      const page = document.createElement('canvas');
      page.width = w;
      page.height = fullH;
      const pctx = page.getContext('2d', { willReadFrequently: true })!;
      pctx.fillStyle = '#fff';
      pctx.fillRect(0, 0, w, fullH);
      pctx.drawImage(bmp, 0, 0, w, fullH);

      const rects: { x0: number; y0: number; x1: number; y1: number; cy: number }[] = [];
      const tiles: number[] = [];
      for (let t = 0; t === 0 || t + TILE_H - TILE_STEP < fullH; t += TILE_STEP) {
        tiles.push(t);
        if (t + TILE_H >= fullH) break;
      }
      for (let i = 0; i < tiles.length; i++) {
        const top = tiles[i];
        const h = Math.min(TILE_H, fullH - top);
        const hp = Math.max(32, Math.ceil(h / 32) * 32);
        const found = await this.detect(pctx.getImageData(0, top, w, h), w, h, hp);
        const last = i === tiles.length - 1;
        const lo = i === 0 ? -1 : top + (TILE_H - TILE_STEP) / 2;
        const hi = last ? Infinity : top + TILE_H - (TILE_H - TILE_STEP) / 2;
        for (const r of found) {
          const cy = top + (r.y0 + r.y1) / 2;
          if (cy > lo && cy <= hi) {
            rects.push({ x0: r.x0, y0: r.y0 + top, x1: r.x1, y1: r.y1 + top, cy: r.cy + top });
          }
        }
        onProgress?.(((i + 1) / tiles.length) * 0.3);
      }

      const boxes: PaddleBox[] = [];
      for (let i = 0; i < rects.length; i++) {
        const r = rects[i];
        // read the words from the ORIGINAL photo at its full resolution: the
        // page canvas used for detection is far smaller, and small print read
        // from it loses the letter details that tell similar letters apart
        const { text, score } = await this.recognizeCrop(bmp, {
          x0: r.x0 / sw,
          y0: r.y0 / sw,
          x1: r.x1 / sw,
          y1: r.y1 / sw,
          cy: r.cy / sw,
        });
        const text2 = reverseArabicRuns(text);
        if (text2.trim()) {
          boxes.push({
            x0: r.x0 / sw,
            y0: r.y0 / sw,
            x1: r.x1 / sw,
            y1: r.y1 / sw,
            cy: r.cy / sw,
            text: text2,
            score,
          });
        }
        onProgress?.(0.3 + ((i + 1) / rects.length) * 0.7);
      }
      return boxes;
    } finally {
      bmp.close?.();
    }
  }

  async recognize(
    image: Blob,
    onProgress?: (fraction: number) => void
  ): Promise<string> {
    return boxesToText(await this.recognizeBoxes(image, onProgress));
  }

  private async detect(
    img: ImageData,
    w: number,
    h: number,
    hp: number
  ): Promise<{ x0: number; y0: number; x1: number; y1: number; cy: number }[]> {
    const plane = w * hp;
    const data = new Float32Array(3 * plane).fill(
      (1 - DET_MEAN[0]) / DET_STD[0]
    );
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 4;
        const o = y * w + x;
        for (let c = 0; c < 3; c++) {
          data[c * plane + o] = (img.data[p + c] / 255 - DET_MEAN[c]) / DET_STD[c];
        }
      }
    }
    const res = await this.det.run({
      [this.det.inputNames[0]]: new this.ort.Tensor('float32', data, [1, 3, hp, w]),
    });
    const prob = res[this.det.outputNames[0]].data as Float32Array;
    return this.boxesFromMap(prob, w, hp, h);
  }

  /** Connected components of the thresholded map -> unclipped rectangles. */
  private boxesFromMap(
    prob: Float32Array,
    w: number,
    hp: number,
    h: number
  ): { x0: number; y0: number; x1: number; y1: number; cy: number }[] {
    const seen = new Uint8Array(w * hp);
    const out: { x0: number; y0: number; x1: number; y1: number; cy: number }[] = [];
    const stack: number[] = [];
    for (let s = 0; s < w * h; s++) {
      if (seen[s] || prob[s] <= DET_THRESH) continue;
      let x0 = w, y0 = hp, x1 = 0, y1 = 0, sum = 0, n = 0;
      stack.push(s);
      seen[s] = 1;
      while (stack.length) {
        const p = stack.pop()!;
        const x = p % w;
        const y = (p / w) | 0;
        sum += prob[p];
        n++;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        if (x > 0 && !seen[p - 1] && prob[p - 1] > DET_THRESH) { seen[p - 1] = 1; stack.push(p - 1); }
        if (x < w - 1 && !seen[p + 1] && prob[p + 1] > DET_THRESH) { seen[p + 1] = 1; stack.push(p + 1); }
        if (y > 0 && !seen[p - w] && prob[p - w] > DET_THRESH) { seen[p - w] = 1; stack.push(p - w); }
        if (y < h - 1 && !seen[p + w] && prob[p + w] > DET_THRESH) { seen[p + w] = 1; stack.push(p + w); }
      }
      const bw = x1 - x0 + 1;
      const bh = y1 - y0 + 1;
      if (Math.min(bw, bh) < 4 || sum / n < BOX_THRESH) continue;
      const d = (bw * bh * UNCLIP) / (2 * (bw + bh));
      out.push({
        cy: (y0 + y1 + 1) / 2,
        x0: Math.max(0, x0 - d),
        y0: Math.max(0, y0 - d * 0.4),
        x1: Math.min(w, x1 + 1 + d),
        y1: Math.min(h, y1 + 1 + d * 0.4),
      });
    }
    return out;
  }

  private async recognizeCrop(
    page: CanvasImageSource,
    r: { x0: number; y0: number; x1: number; y1: number; cy: number }
  ): Promise<{ text: string; score: number }> {
    const cw = r.x1 - r.x0;
    const ch = r.y1 - r.y0;
    const tw = Math.min(REC_MAX_W, Math.max(16, Math.ceil((REC_H * cw) / ch)));
    const c = document.createElement('canvas');
    c.width = tw;
    c.height = REC_H;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, tw, REC_H);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(page, r.x0, r.y0, cw, ch, 0, 0, tw, REC_H);
    const px = ctx.getImageData(0, 0, tw, REC_H).data;
    const plane = tw * REC_H;
    const data = new Float32Array(3 * plane);
    for (let i = 0; i < plane; i++) {
      for (let k = 0; k < 3; k++) data[k * plane + i] = (px[i * 4 + k] / 255 - 0.5) / 0.5;
    }
    const res = await this.rec.run({
      [this.rec.inputNames[0]]: new this.ort.Tensor('float32', data, [1, 3, REC_H, tw]),
    });
    const o = res[this.rec.outputNames[0]];
    const [, steps, classes] = o.dims as number[];
    return ctcDecode(o.data as Float32Array, steps, classes, this.dict);
  }
}
