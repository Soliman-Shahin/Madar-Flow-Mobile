import { signal } from '@angular/core';

/** "Hide my amounts": one switch for every screen with the eye button, remembered on this device. */
const KEY = 'home.amountsMasked';

export const amountsMasked = signal(false);

export function loadAmountsMasked(): void {
  try {
    amountsMasked.set(localStorage.getItem(KEY) === '1');
  } catch {
    /* storage unavailable: amounts stay visible */
  }
}

export function setAmountsMasked(masked: boolean): void {
  amountsMasked.set(masked);
  try {
    localStorage.setItem(KEY, masked ? '1' : '0');
  } catch {
    /* storage unavailable: it holds until the app closes */
  }
}
