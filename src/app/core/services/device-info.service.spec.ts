import { clean, DeviceInfoService } from './device-info.service';

describe('DeviceInfoService', () => {
  it('is empty off a phone (the browser is described by its User-Agent)', async () => {
    const service = new DeviceInfoService();
    await service.init();
    expect(service.header).toBeUndefined();
  });

  it('cleans a device name to one short line', () => {
    expect(clean('  Galaxy   S25\nUltra ')).toBe('Galaxy S25 Ultra');
    expect(clean('a\u0000b')).toBe('a b');
    expect(clean('x'.repeat(100)).length).toBe(60);
  });

  it('sends the name header-safe, so an Arabic device name survives', () => {
    const service = new DeviceInfoService() as unknown as { label: string; header?: string };
    service.label = 'موبايل سليمان';
    expect(decodeURIComponent(service.header!)).toBe('موبايل سليمان');
    expect(service.header).not.toMatch(/[^\x20-\x7e]/);
  });
});
