import { Injectable, inject } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { TokenService } from 'src/app/modules/auth/services';

/**
 * Monthly spending limits per category. They are kept on this phone only (like the
 * merchant memory), so a limit set here is not shared with the person's other devices.
 */
@Injectable({ providedIn: 'root' })
export class BudgetService {
  private readonly token = inject(TokenService);
  private readonly subject = new BehaviorSubject<Record<string, number>>({});
  readonly limits$ = this.subject.asObservable();

  private key(): string {
    return `madarflow.budgets.v1.${String(this.token.getUserId() ?? '')}`;
  }

  /** Reads the saved limits for the signed-in person. */
  load(): Record<string, number> {
    let out: Record<string, number> = {};
    try {
      const raw = JSON.parse(localStorage.getItem(this.key()) ?? '{}');
      if (raw && typeof raw === 'object') {
        for (const [id, v] of Object.entries(raw)) {
          if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[id] = v;
        }
      }
    } catch {
      out = {};
    }
    this.subject.next(out);
    return out;
  }

  get limits(): Record<string, number> {
    return this.subject.value;
  }

  /** Sets a category's monthly limit; a missing or non-positive amount removes it. */
  set(categoryId: string, amount: number | null): void {
    const next = { ...this.load() };
    if (amount && Number.isFinite(amount) && amount > 0) next[categoryId] = Math.round(amount * 100) / 100;
    else delete next[categoryId];
    try {
      localStorage.setItem(this.key(), JSON.stringify(next));
    } catch {
      /* storage unavailable: it just will not remember */
    }
    this.subject.next(next);
  }
}
