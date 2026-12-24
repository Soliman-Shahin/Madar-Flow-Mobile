import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { ApiService } from '../services/api.service';
import { ConnectionService } from '../services/connection.service';
import { TokenService } from '../../modules/auth/services/token.service';
import { ReceiptOcrService } from './receipt-ocr.service';
import { ReceiptPrefsService } from './receipt-prefs.service';
import { ReceiptScanService } from './receipt-scan.service';
import { ReceiptStoreService } from './receipt-store.service';

describe('ReceiptScanService: the picture leaves the phone only for a reader that exists', () => {
  let usage: any;
  let sent: number;
  let service: ReceiptScanService;
  let photo: Blob;

  beforeEach(async () => {
    sent = 0;
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiService, useValue: { get: () => usage, post: () => { sent++; return of({ data: { total: 50 } }); } } },
        { provide: ConnectionService, useValue: { isOnline: () => true } },
        { provide: ReceiptPrefsService, useValue: { onlineAllowed: true } },
        { provide: ReceiptOcrService, useValue: { recognize: async () => 'TOTAL 20.00' } },
        { provide: ReceiptStoreService, useValue: {} },
        { provide: TokenService, useValue: { getUserId: () => null } },
      ],
    });
    service = TestBed.inject(ReceiptScanService);
    const canvas = Object.assign(document.createElement('canvas'), { width: 60, height: 60 });
    canvas.getContext('2d')!.fillRect(0, 0, 60, 60);
    photo = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), 'image/png'));
  });

  it('reads on the device when the server has none, or cannot say', async () => {
    usage = of({ available: false });
    expect((await service.scan(photo)).extraction.total).toBe(20);
    usage = throwError(() => new Error('down'));
    await service.scan(photo);
    expect(sent).toBe(0);
  });

  it('uses the reader when there is one', async () => {
    usage = of({ available: true });
    expect((await service.scan(photo)).extraction.total).toBe(50);
    expect(sent).toBe(1);
  });
});
