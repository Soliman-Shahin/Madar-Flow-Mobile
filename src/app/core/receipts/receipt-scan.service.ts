import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { TokenService } from '../../modules/auth/services/token.service';
import { ApiService } from '../services/api.service';
import { ConnectionService } from '../services/connection.service';
import {
  blobToDataUrl,
  loadBitmap,
  makeThumbnail,
  makeUploadImage,
  prepareForOcr,
} from './receipt-image';
import { refineItems } from './receipt-known-items';
import { ReceiptStoreService } from './receipt-store.service';
import { ReceiptOcrService } from './receipt-ocr.service';
import { ReceiptPrefsService } from './receipt-prefs.service';
import { parseReceipt } from './receipt-parser';
import { correctMerchantName, readMerchantAliases } from './receipt-corrections';
import { correctItemName, learnVocabulary } from './receipt-lexicon';
import { mapOnlineReceipt } from './receipt-online';
import { ReceiptExtraction } from './receipt.types';

export interface ScanResult {
  extraction: ReceiptExtraction;
  thumb: string;
  /** Larger copy kept on the device for full-screen viewing. */
  image: string;
}

export type ScanStage = 'preparing' | 'online' | 'reading';

/**
 * Scans a receipt photo, with two readers and no paid service:
 *  - online: the server's reader (a free model, when the server has one set
 *    up). Better on blurry or handwritten receipts. Any failure, a missing
 *    setup or an exhausted plan allowance simply moves on to the next reader.
 *  - on the device: Tesseract. Works offline and is always available.
 * The person always reviews the result before anything is saved.
 */
@Injectable({ providedIn: 'root' })
export class ReceiptScanService {
  private readonly api = inject(ApiService);
  private readonly connection = inject(ConnectionService);
  private readonly ocr = inject(ReceiptOcrService);
  private readonly prefs = inject(ReceiptPrefsService);
  private readonly store = inject(ReceiptStoreService);
  private readonly tokens = inject(TokenService);

  async scan(
    file: Blob,
    options: {
      onStage?: (stage: ScanStage) => void;
      onProgress?: (fraction: number) => void;
    } = {}
  ): Promise<ScanResult> {
    options.onStage?.('preparing');
    const bitmap = await loadBitmap(file);
    try {
      const thumb = await makeThumbnail(bitmap);
      const image = await makeThumbnail(bitmap, 1200, 0.7);

      if (this.prefs.onlineAllowed && this.connection.isOnline() && (await this.onlineReady())) {
        options.onStage?.('online');
        const online = await this.tryOnline(bitmap);
        if (online) return { extraction: online, thumb, image };
      }

      options.onStage?.('reading');
      let text = await this.ocr.recognize(
        await prepareForOcr(bitmap),
        options.onProgress,
        { source: file }
      );
      let extraction = parseReceipt(text, { source: 'offline' });
      // No total found: the binarization may have eaten faint print, so read
      // the softer grayscale version once more and keep the better result.
      if (extraction.total === undefined) {
        const retryText = await this.ocr.recognize(
          await prepareForOcr(bitmap, { binarize: false }),
          options.onProgress,
          { pageSegMode: 'single-block' }
        );
        const retry = parseReceipt(retryText, { source: 'offline' });
        if (retry.total !== undefined) {
          extraction = retry;
          text = retryText;
        }
      }
      // Correct names and prices with what the online reader read before for
      // the same shop (a failure here must never lose the device reading).
      try {
        const owner = this.tokens.getUserId();
        const known = owner
          ? await this.store.knownItems(owner, extraction.merchant)
          : [];
        const vocab = learnVocabulary(
          owner ? await this.store.trustedItemNames(owner) : []
        );
        extraction = {
          ...extraction,
          merchant: owner
            ? correctMerchantName(readMerchantAliases(owner), extraction.merchant)
            : extraction.merchant,
          items: refineItems(extraction.items, known).map((item, i) =>
            // a name the online reader's history already fixed is trusted; the
            // others get the local dictionary's spelling help
            item.name === extraction.items[i]?.name
              ? { ...item, name: correctItemName(item.name, vocab) }
              : item
          ),
        };
      } catch {
        /* keep the plain device reading */
      }
      return { extraction, thumb, image };
    } finally {
      bitmap.close?.();
    }
  }

  /** Whether the server has a reader set up. Without one the picture must not leave the phone, and the person is not asked. */
  async onlineReady(): Promise<boolean> {
    try {
      return (await firstValueFrom(this.api.get<{ available?: boolean }>('/receipts/usage'))).available === true;
    } catch {
      return false;
    }
  }

  private async tryOnline(
    bitmap: ImageBitmap
  ): Promise<ReceiptExtraction | null> {
    try {
      const image = await blobToDataUrl(await makeUploadImage(bitmap));
      return await this.readOnlineImage(image);
    } catch {
      return null;
    }
  }

  /** Sends a (reduced) receipt picture to the server's reader. */
  async readOnlineImage(imageDataUrl: string): Promise<ReceiptExtraction | null> {
    const res = await firstValueFrom(
      this.api.post<any>(
        '/receipts/extract',
        { image: imageDataUrl },
        // reading a photo with a model can take 20-30 s
        { timeoutMs: 40_000 }
      )
    );
    return mapOnlineReceipt(res);
  }
}
