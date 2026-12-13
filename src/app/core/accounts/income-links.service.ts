import { Injectable, inject } from '@angular/core';
import { TokenService } from 'src/app/modules/auth/services';

/**
 * Which account each listed income (salary, side job) is paid into. Kept on
 * this phone under a key that carries the person's id, so deleting the account
 * removes it with everything else.
 */
@Injectable({ providedIn: 'root' })
export class IncomeLinksService {
  private readonly token = inject(TokenService);

  private key(): string | null {
    const id = this.token.getUserId();
    return id ? `madarflow.income-links.v1.${id}` : null;
  }

  all(): Record<string, string> {
    const key = this.key();
    if (!key) return {};
    try {
      const v = JSON.parse(localStorage.getItem(key) ?? '{}');
      return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, string>) : {};
    } catch {
      return {};
    }
  }

  accountFor(label: string): string | null {
    return this.all()[label] ?? null;
  }

  set(label: string, accountId: string | null): void {
    const key = this.key();
    if (!key) return;
    const next = { ...this.all() };
    if (accountId) next[label] = accountId;
    else delete next[label];
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* storage unavailable */
    }
  }
}
