import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { TokenService } from 'src/app/modules/auth/services';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';

/**
 * Which account each listed income (salary, side job) is paid into. It is kept with the income
 * itself in the person's profile, so it follows them to another device and into a backup.
 *
 * Links made before that were kept on this phone only; they are moved into the profile the
 * first time they are needed, then the phone copy is removed.
 */
@Injectable({ providedIn: 'root' })
export class IncomeLinksService {
  private readonly token = inject(TokenService);
  private readonly profile = inject(ProfileService);

  private legacyKey(): string | null {
    const id = this.token.getUserId();
    return id ? `madarflow.income-links.v1.${id}` : null;
  }

  private legacy(): Record<string, string> {
    const key = this.legacyKey();
    if (!key) return {};
    try {
      const v = JSON.parse(localStorage.getItem(key) ?? '{}');
      return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, string>) : {};
    } catch {
      return {};
    }
  }

  /** The account this income lands in: the profile's, or an older link kept on this phone. */
  accountFor(label: string): string | null {
    const row = (this.profile.getProfile()?.salary ?? []).find((s) => s.label === label);
    return row?.accountId ?? this.legacy()[label] ?? null;
  }

  /** Links an income to an account (or removes the link) and saves it in the profile. */
  async set(label: string, accountId: string | null): Promise<void> {
    const salary = (this.profile.getProfile()?.salary ?? []).map((s) => {
      const { accountId: current, ...rest } = s;
      const old = this.legacy()[s.label];
      const next = s.label === label ? accountId : current ?? old ?? null;
      return next ? { ...rest, accountId: next } : rest;
    });
    if (!(await firstValueFrom(this.profile.updateProfile({ salary })))) return; // not saved: keep the phone copy
    // the old phone-only links are now in the profile
    const key = this.legacyKey();
    if (key) {
      try {
        localStorage.removeItem(key);
      } catch {
        /* storage unavailable */
      }
    }
  }
}
