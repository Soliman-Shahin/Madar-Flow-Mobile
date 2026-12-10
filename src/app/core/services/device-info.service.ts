import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Device } from '@capacitor/device';

/**
 * The name this phone gives itself ("Galaxy S25 Ultra"), sent with sign-in and
 * renewal so the Active sessions list says which device is which instead of a
 * model code with the name of the WebView engine. Read once at startup; the
 * header is empty until then (the server falls back to what the User-Agent
 * says).
 */
@Injectable({ providedIn: 'root' })
export class DeviceInfoService {
  private label = '';

  /** Fire and forget at startup. */
  async init(): Promise<void> {
    if (!Capacitor.isNativePlatform()) return;
    try {
      const info = await Device.getInfo();
      const model = [info.manufacturer, info.model].filter(Boolean).join(' ');
      this.label = clean(info.name || model);
    } catch {
      /* the server's own guess from the User-Agent is used instead */
    }
  }

  /** Header-safe value for X-Client-Device, or undefined. */
  get header(): string | undefined {
    return this.label ? encodeURIComponent(this.label) : undefined;
  }
}

/** One short line: no control characters, at most 60. */
export function clean(value: string): string {
  return value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
}
