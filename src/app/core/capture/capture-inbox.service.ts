import { Injectable, inject } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { DatabaseService } from '../services/database.service';
import { TokenService } from 'src/app/modules/auth/services';
import { separatePayments } from './capture-events';
import { captureFingerprint } from './capture-fingerprint';
import { CaptureItem, CaptureState, NewCapture } from './capture.types';

/** Review inbox: detected payments wait here, on this device only, until accepted or dismissed. */
@Injectable({ providedIn: 'root' })
export class CaptureInboxService {
  private readonly db = inject(DatabaseService);
  private readonly token = inject(TokenService);
  private readonly pendingSubject = new BehaviorSubject<CaptureItem[]>([]);
  readonly pending$ = this.pendingSubject.asObservable();

  private owner(): string | null {
    const id = this.token.getUserId();
    return id ? String(id) : null;
  }

  async load(): Promise<CaptureItem[]> {
    const owner = this.owner();
    if (!owner) {
      this.pendingSubject.next([]);
      return [];
    }
    const rows = await this.db.captureInbox.where('[ownerUserId+state]').equals([owner, 'pending']).toArray();
    rows.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
    this.pendingSubject.next(rows);
    return rows;
  }

  /** Adds a detection. Returns null when the same payment was already seen (any state). */
  async add(input: NewCapture): Promise<CaptureItem | null> {
    const owner = this.owner();
    if (!owner) throw new Error('Authenticated user is required');
    const { rawText: _raw, ...rest } = input;
    const fingerprint = captureFingerprint(input);
    const seen = await this.db.captureInbox.where('fingerprint').equals(fingerprint).toArray();
    if (seen.some((s) => s.ownerUserId === owner)) return null;
    const item: CaptureItem = {
      ...rest,
      currency: input.currency.toUpperCase(),
      id: newId(),
      ownerUserId: owner,
      fingerprint,
      state: 'pending',
      createdAt: new Date().toISOString(),
    };
    await this.db.captureInbox.put(item);
    await this.load();
    return item;
  }

  async resolve(id: string, state: Exclude<CaptureState, 'pending'>): Promise<void> {
    const item = await this.db.captureInbox.get(id);
    if (!item || item.ownerUserId !== this.owner()) return;
    await this.db.captureInbox.update(id, { state });
    await this.load();
  }

  /**
   * Once a card's last 4 digits are linked to an account, the waiting items
   * with the same digits and currency belong to that account too.
   */
  async linkLast4(last4: string, currency: string, accountId: string): Promise<void> {
    const owner = this.owner();
    if (!owner) return;
    const rows = await this.db.captureInbox.where('[ownerUserId+state]').equals([owner, 'pending']).toArray();
    const same = rows.filter((r) => r.last4 === last4 && r.currency === currency.toUpperCase() && !r.accountId);
    await Promise.all(same.map((r) => this.db.captureInbox.update(r.id, { accountId })));
    await this.load();
  }

  /** Marks a waiting item as recorded automatically, with the expense that was created. */
  async markAuto(id: string, expenseId: string, expenseClientId?: string): Promise<void> {
    await this.db.captureInbox.update(id, { state: 'accepted', auto: true, expenseId, expenseClientId });
    await this.load();
  }

  async markUndone(id: string): Promise<void> {
    await this.db.captureInbox.update(id, { undone: true });
  }

  /** Payments recorded automatically in the last days that the person has not taken back. */
  async recentAuto(days = 7): Promise<CaptureItem[]> {
    const owner = this.owner();
    if (!owner) return [];
    const cutoff = new Date(Date.now() - days * 86400000).toISOString();
    const rows = await this.db.captureInbox.where('ownerUserId').equals(owner).toArray();
    return rows.filter((r) => r.auto && !r.undone && r.createdAt >= cutoff).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  }

  /** Payments recorded automatically from text messages in the last day, whether or not they were taken back. */
  async autoFromSmsToday(): Promise<number> {
    const owner = this.owner();
    if (!owner) return 0;
    const cutoff = new Date(Date.now() - 86400000).toISOString();
    const rows = await this.db.captureInbox.where('ownerUserId').equals(owner).toArray();
    return rows.filter((r) => r.auto && r.origin === 'sms' && r.createdAt >= cutoff).length;
  }

  /**
   * What the bank took for a payment, from what it said was left after it and after the one before on the same card.
   * Null unless both messages say so; a payment the app never saw in between makes it too high, so the caller checks it.
   */
  async takenByBank(item: CaptureItem): Promise<number | null> {
    const left = item.available ?? item.balance;
    if (left === undefined || !item.last4) return null;
    const rows = await this.db.captureInbox.where('ownerUserId').equals(item.ownerUserId).toArray();
    const card = rows.filter((r) => r.id !== item.id && r.last4 === item.last4 && r.sender === item.sender);
    // messages only give the minute: two in the same one have no order
    if (card.some((r) => r.occurredAt === item.occurredAt)) return null;
    const before = card.filter((r) => r.occurredAt < item.occurredAt).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))[0];
    const had = before?.available ?? before?.balance;
    return had !== undefined && had > left ? had - left : null;
  }

  /** Other waiting items about the same payment (same amount and currency, minutes apart). */
  async sameEvent(item: CaptureItem, minutes = 10): Promise<CaptureItem[]> {
    const owner = this.owner();
    if (!owner) return [];
    const at = new Date(item.occurredAt).getTime();
    const rows = await this.db.captureInbox.where('ownerUserId').equals(owner).toArray();
    return rows.filter(
      (r) => r.id !== item.id && r.currency === item.currency && r.amount === item.amount && r.type === item.type && Math.abs(new Date(r.occurredAt).getTime() - at) <= minutes * 60000 && !separatePayments(r, item)
    );
  }

  /** Forgets resolved items older than `days`, keeping fingerprints for recent ones so they are not re-detected. */
  async prune(days = 30): Promise<void> {
    const owner = this.owner();
    if (!owner) return;
    const cutoff = new Date(Date.now() - days * 86400000).toISOString();
    const rows = await this.db.captureInbox.where('ownerUserId').equals(owner).toArray();
    const old = rows.filter((r) => r.state !== 'pending' && r.createdAt < cutoff).map((r) => r.id);
    await this.db.captureInbox.bulkDelete(old);
  }

  async clearOwner(ownerUserId: string): Promise<void> {
    await this.db.captureInbox.where('ownerUserId').equals(ownerUserId).delete();
    this.pendingSubject.next([]);
  }
}

function newId(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}
