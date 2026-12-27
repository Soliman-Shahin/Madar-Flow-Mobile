import { CaptureNativeService } from './capture-native.service';

describe('CaptureNativeService: collecting what waited on the phone', () => {
  let owner: string;
  let waiting: any[];
  let ingested: any[][];
  let service: any;

  beforeEach(() => {
    localStorage.removeItem('madarflow_capture_owner');
    owner = 'u1';
    waiting = [];
    ingested = [];
    service = Object.assign(Object.create(CaptureNativeService.prototype), {
      supported: true,
      token: { getUserId: () => owner },
      bridge: { drain: async () => ({ items: waiting.splice(0) }) },
      ingest: {
        ingest: async (...args: any[]) => {
          if (args[0] === 'broken') throw new Error('disk');
          ingested.push(args);
          return { status: 'added' };
        },
      },
      say: async () => undefined,
    });
  });
  afterEach(() => localStorage.removeItem('madarflow_capture_owner'));

  const note = (text: string) => ({ kind: 'notification', text, package: 'com.wallet', label: 'Wallet', at: 1000 });

  it('passes on when each one arrived, and one that fails does not lose the rest', async () => {
    waiting = [note('broken'), note('paid')];
    await service.drain();
    expect(ingested).toEqual([['paid', 'notification', 'com.wallet', 'Wallet', 1000]]);
  });

  it('leaves the messages app alone, also when it was chosen before', async () => {
    const sms = 'com.samsung.android.messaging';
    waiting = [{ ...note('bank text'), package: sms }, note('paid'), { kind: 'share', text: 'shared by hand', package: sms }];
    await service.drain();
    expect(ingested.map(([text]) => text)).toEqual(['paid', 'shared by hand']);
    localStorage.setItem('madarflow_capture_apps', JSON.stringify([sms, 'com.wallet']));
    expect(service.allowedApps()).toEqual(['com.wallet']);
    localStorage.removeItem('madarflow_capture_apps');
  });

  it('never hands what waited to the next person who signs in', async () => {
    await service.drain();
    owner = 'u2';
    waiting = [note('for u1')];
    await service.drain();
    expect(ingested).toEqual([]);
    waiting = [note('for u2')];
    await service.drain();
    expect(ingested.length).toBe(1);
  });
});
