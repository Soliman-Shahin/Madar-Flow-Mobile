import { Injectable, inject } from '@angular/core';
import { AccountService } from '../accounts/account.service';
import { parseBankMessage, toNewCapture } from './bank-message-parser';
import { splitSmsNotification } from './sms-notification';
import { AutoRecordService } from './auto-record.service';
import { CaptureInboxService } from './capture-inbox.service';
import { CaptureItem, CaptureOrigin } from './capture.types';
import { matchAccount, parseSharedText } from './shared-message';

export type IngestResult = { status: 'added'; item: CaptureItem } | { status: 'auto'; item: CaptureItem } | { status: 'duplicate' } | { status: 'unrecognised' };

/** Entry point for message text that reached the app (shared by the person, or from a notification). */
@Injectable({ providedIn: 'root' })
export class CaptureIngestService {
  private readonly inbox = inject(CaptureInboxService);
  private readonly accounts = inject(AccountService);
  private readonly auto = inject(AutoRecordService);

  async ingest(text: string, origin: Extract<CaptureOrigin, 'share' | 'shortcut' | 'notification'>, senderHint?: string, appLabel?: string, at?: number | string): Promise<IngestResult> {
    // A text message shown as a notification by the phone's own messages app is the SMS itself:
    // its title is the real sender, so the bank's own rules apply (and it counts as an SMS).
    const sms = origin === 'notification' ? splitSmsNotification(text, senderHint) : null;
    const smsParsed = sms ? parseBankMessage(sms.sender, sms.body) : null;
    if (smsParsed) origin = 'sms' as typeof origin;
    const parsed = smsParsed ?? parseSharedText(sms ? sms.body : text, senderHint, origin === 'notification');
    if (!parsed) return { status: 'unrecognised' };
    // the plain reader finds no time in the text: the payment happened when the message arrived, not when the app was opened
    if (parsed.generic && at && !Number.isNaN(new Date(at).getTime())) parsed.occurredAt = new Date(at).toISOString();
    const list = this.accounts.accounts.length ? this.accounts.accounts : await this.accounts.load();
    // a message only the generic reader understood is never matched to an account on its own
    const account = parsed.generic ? null : matchAccount(list, parsed);
    const item = await this.inbox.add({ ...toNewCapture(parsed, account?.id), origin, title: parsed.title });
    if (!item) return { status: 'duplicate' };
    // a message about a payment that was already recorded automatically is the same payment
    const sameEvent = await this.inbox.sameEvent(item);
    if (sameEvent.some((r) => r.auto && !r.undone)) {
      await this.inbox.resolve(item.id, 'accepted');
      return { status: 'duplicate' };
    }
    if (await this.auto.tryRecord(item, !parsed.generic)) {
      // the other messages about this payment are covered too
      for (const r of sameEvent) if (r.state === 'pending') await this.inbox.resolve(r.id, 'accepted');
      return { status: 'auto', item };
    }
    // the bank's app may confirm a text message that was left waiting for exactly that
    if (origin === 'notification') {
      for (const r of sameEvent) {
        if (r.origin !== 'sms' || r.state !== 'pending' || !r.accountId) continue;
        if (await this.auto.tryRecord(r, true)) {
          for (const other of [item, ...sameEvent]) if (other.id !== r.id && other.state === 'pending') await this.inbox.resolve(other.id, 'accepted');
          return { status: 'auto', item: r };
        }
      }
    }
    return { status: 'added', item };
  }
}
