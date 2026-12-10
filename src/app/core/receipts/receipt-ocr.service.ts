import { Injectable, inject } from '@angular/core';
import { PaddleOcrService } from './paddle-ocr.service';

/**
 * Reads the text of a receipt on the device with Tesseract (free, runs in a
 * Web Worker). The engine, its WebAssembly core and the Arabic + English
 * language data ship inside the app (assets/ocr), so it works offline and
 * nothing leaves the phone. It is loaded only when a receipt is scanned.
 *
 * When the original photo is given (`options.source`), PaddleOCR (PP-OCRv5
 * Arabic, onnxruntime-web) reads it first: it recognises Arabic item names far
 * better. Tesseract is the fallback when Paddle fails or finds nothing.
 */
@Injectable({ providedIn: 'root' })
export class ReceiptOcrService {
  private readonly paddle = inject(PaddleOcrService);
  private paddleBroken = false;

  private base(): string {
    return new URL('assets/ocr/', document.baseURI).href;
  }

  async recognize(
    image: Blob,
    onProgress?: (fraction: number) => void,
    options: {
      pageSegMode?: 'single-column' | 'single-block';
      /** The original photo: read with PaddleOCR when possible. */
      source?: Blob;
    } = {}
  ): Promise<string> {
    if (options.source && !this.paddleBroken) {
      try {
        const text = await this.paddle.recognize(options.source, onProgress);
        if (text.replace(/\s/g, '').length >= 20) return text;
      } catch {
        // WASM unsupported or out of memory: do not try again this session
        this.paddleBroken = true;
      }
    }
    const { createWorker, PSM } = await import('tesseract.js');
    const base = this.base();
    const worker = await createWorker(['eng', 'ara'], 1, {
      workerPath: base + 'worker.min.js',
      corePath: base,
      langPath: base + 'lang',
      gzip: false,
      cacheMethod: 'none',
      logger: (m: { status?: string; progress?: number }) => {
        if (m.status === 'recognizing text' && typeof m.progress === 'number') {
          onProgress?.(m.progress);
        }
      },
    });
    try {
      await worker.setParameters({
        // 4 = one column of text of variable sizes: how a receipt is laid out
        tessedit_pageseg_mode:
          options.pageSegMode === 'single-block'
            ? PSM.SINGLE_BLOCK
            : PSM.SINGLE_COLUMN,
        // keep the gaps between name / qty / price columns
        preserve_interword_spaces: '1',
        user_defined_dpi: '300',
      });
      const { data } = await worker.recognize(image);
      return data.text || '';
    } finally {
      await worker.terminate();
    }
  }
}
