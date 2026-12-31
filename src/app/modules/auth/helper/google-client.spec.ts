import { Capacitor } from '@capacitor/core';
import { googleClientId } from './google-client';

describe('googleClientId', () => {
  const both = { webClientId: 'web', iosClientId: 'ios' };

  it('gives iOS its own client, and everyone else the web one', () => {
    const platform = spyOn(Capacitor, 'getPlatform');
    platform.and.returnValue('ios');
    expect(googleClientId(both)).toBe('ios');
    platform.and.returnValue('android');
    expect(googleClientId(both)).toBe('web');
    platform.and.returnValue('web');
    expect(googleClientId(both)).toBe('web');
  });

  it('never falls back to the web client on iOS', () => {
    spyOn(Capacitor, 'getPlatform').and.returnValue('ios');
    expect(googleClientId({ ...both, iosClientId: '' })).toBeNull();
  });
});
