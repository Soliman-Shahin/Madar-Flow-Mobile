import { Injectable, inject, signal } from '@angular/core';
import { App } from '@capacitor/app';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { TokenService } from 'src/app/modules/auth/services';
import { Permission } from 'src/app/shared/models/plan.model';
import { ToastService } from 'src/app/shared/services/toast.service';
import { ApiService } from './api.service';
import { BackupService } from './backup.service';
import { ConnectionService } from './connection.service';
import { PlanService } from './plan.service';

interface DriveAccessPlugin {
  chooseAccount(): Promise<{ account: string }>;
  getToken(options: { account: string; interactive?: boolean; stale?: string }): Promise<{ token: string }>;
}

export type DriveProblem = 'RECONNECT' | 'FULL' | 'EMPTY' | 'CANCELLED' | 'FAILED';

export class DriveError extends Error {
  constructor(readonly code: DriveProblem) {
    super(`Google Drive backup: ${code}`);
  }
}

export interface DriveState {
  /** The Google account that holds the copies. */
  account: string;
  /** 0 = only when the person asks. */
  everyDays: 0 | 1 | 7 | 30;
  lastAt?: string;
  lastSize?: number;
  /** Why the newest try did not work; gone once one works. */
  problem?: DriveProblem;
  failedAt?: number;
  told?: boolean;
}

export interface DriveCopy {
  id: string;
  createdTime: string;
  size: string;
}

const FILES = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,size,createdTime';
/** More than one, so a bad copy never replaces the only good one. */
const KEEP = 5;
const DAY = 86_400_000;
const RETRY_AFTER = 3_600_000;

/**
 * Backups in the app's hidden folder of the person's own Google Drive. They choose the Google
 * account once; copies are locked with the Madar account's key, so signing in is enough to open them.
 *
 * shortcut: the automatic copy is made while the app is open (the data lives in the web view),
 * move it to a native background job if people go days without opening the app.
 */
@Injectable({ providedIn: 'root' })
export class DriveBackupService {
  private readonly backups = inject(BackupService);
  private readonly api = inject(ApiService);
  private readonly token = inject(TokenService);
  private readonly plans = inject(PlanService);
  private readonly connection = inject(ConnectionService);
  private readonly toast = inject(ToastService);
  private readonly translate = inject(TranslateService);
  private google = registerPlugin<DriveAccessPlugin>('DriveAccess');
  private timer?: ReturnType<typeof setInterval>;
  private running?: Promise<void>;

  /** iPhone and the browser have no way to renew the access without asking each time. */
  supported = Capacitor.getPlatform() === 'android';
  readonly state = signal<DriveState | null>(null);

  constructor() {
    if (this.supported) void App.addListener('resume', () => void this.runIfDue());
  }

  start(): void {
    this.stop();
    if (!this.supported) return;
    this.load();
    // the first sync and the lock screen come first
    this.timer = setInterval(() => void this.runIfDue(), 60_000);
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
    this.state.set(null);
  }

  load(): void {
    this.state.set(this.read(this.owner()));
  }

  /** Without an account: the person picks one. With it: they agree again for the same one. */
  async connect(known?: string): Promise<void> {
    const owner = this.owner();
    const account = known ?? (await this.ask(() => this.google.chooseAccount())).account;
    await this.ask(() => this.google.getToken({ account, interactive: true }));
    const newest = (await this.listOf(owner, account))[0];
    const before = this.read(owner);
    this.write(owner, {
      account,
      everyDays: before?.everyDays ?? 1,
      lastAt: newest?.createdTime,
      lastSize: newest && Number(newest.size),
    });
  }

  /** Forgets the Google account on this phone. The copies stay in Drive. */
  disconnect(): void {
    localStorage.removeItem(this.key(this.owner()));
    this.state.set(null);
  }

  setEvery(everyDays: DriveState['everyDays']): void {
    this.patch(this.owner(), { everyDays });
  }

  list(): Promise<DriveCopy[]> {
    const owner = this.owner();
    return this.listOf(owner, this.accountOf(owner));
  }

  backupNow(): Promise<void> {
    return (this.running ??= this.upload().finally(() => (this.running = undefined)));
  }

  async restore(id: string): Promise<void> {
    const owner = this.owner();
    const file = await (await this.call(this.accountOf(owner), `${FILES}/${id}?alt=media`)).text();
    const backup = await this.backups.importBackup(file, await this.backupKey());
    this.backups.assertRestoreOwnership(backup);
    if (!(await firstValueFrom(this.backups.restoreFromBackup(backup)))) throw new DriveError('FAILED');
  }

  async runIfDue(): Promise<void> {
    const owner = this.token.getUserId();
    const state = owner ? this.read(String(owner)) : null;
    if (!owner || !state?.everyDays || this.running || !this.connection.isOnline()) return;
    if (state.failedAt && Math.abs(Date.now() - state.failedAt) < RETRY_AFTER) return;
    if (state.lastAt && this.daysSince(state.lastAt) < state.everyDays) return;
    this.patch(String(owner), { failedAt: Date.now() }); // whatever stops this try, the next is not a minute away
    try {
      if (!this.plans.hasPermission(Permission.BACKUP_GDRIVE)) {
        await this.plans.getMyPlan();
        if (!this.plans.hasPermission(Permission.BACKUP_GDRIVE)) return;
      }
      await this.backupNow();
    } catch {
      this.tellOnce(String(owner));
    }
  }

  private async upload(): Promise<void> {
    const owner = this.owner();
    const account = this.accountOf(owner);
    try {
      const key = await this.backupKey();
      const backup = await this.backups.buildBackup(true, key);
      // someone else signed in meanwhile: their data must not go to this person's Drive
      if (this.token.getUserId() !== owner) throw new DriveError('FAILED');
      if (!backup.metadata.totalExpenses) throw new DriveError('EMPTY');
      const body = JSON.stringify({ ...backup, profileImage: undefined });
      const session = await this.call(account, UPLOAD, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: JSON.stringify({
          name: `madar-flow-${new Date().toISOString()}.json`,
          mimeType: 'application/json',
          parents: ['appDataFolder'],
          appProperties: { owner },
        }),
      });
      const address = session.headers.get('Location');
      if (!address) throw new DriveError('FAILED');
      const saved: DriveCopy = await (await this.call(account, address, { method: 'PUT', body })).json();
      this.patch(owner, {
        lastAt: saved.createdTime,
        lastSize: Number(saved.size),
        problem: undefined,
        failedAt: undefined,
        told: undefined,
      });
      await this.removeOld(owner, account);
    } catch (error) {
      if (!(error instanceof DriveError)) console.error('Google Drive backup failed:', error);
      const code = error instanceof DriveError ? error.code : 'FAILED';
      // nothing to save yet is not a fault: it is tried again later without a warning
      this.patch(owner, { failedAt: Date.now(), problem: code === 'EMPTY' ? undefined : code });
      throw error instanceof DriveError ? error : new DriveError('FAILED');
    }
  }

  private async removeOld(owner: string, account: string): Promise<void> {
    try {
      for (const copy of (await this.listOf(owner, account)).slice(KEEP))
        await this.call(account, `${FILES}/${copy.id}`, { method: 'DELETE' });
    } catch {
      // the new copy is safe; the old ones go next time
    }
  }

  private async listOf(owner: string, account: string): Promise<DriveCopy[]> {
    const query = new URLSearchParams({
      spaces: 'appDataFolder',
      // one Google account may hold the copies of several Madar accounts
      q: `appProperties has { key='owner' and value='${owner}' }`,
      orderBy: 'createdTime desc',
      fields: 'files(id,size,createdTime)',
      pageSize: '100',
    });
    return (await (await this.call(account, `${FILES}?${query}`)).json()).files ?? [];
  }

  private async call(account: string, url: string, init: RequestInit = {}, stale?: string): Promise<Response> {
    const { token } = await this.ask(() => this.google.getToken({ account, stale }));
    const cancel = new AbortController();
    const limit = setTimeout(() => cancel.abort(), 120_000);
    let response: Response;
    try {
      response = await fetch(url, {
        ...init,
        signal: cancel.signal,
        headers: { ...init.headers, Authorization: `Bearer ${token}` },
      });
    } catch {
      throw new DriveError('FAILED');
    } finally {
      clearTimeout(limit);
    }
    if (response.ok) return response;
    if (response.status === 401 && !stale) return this.call(account, url, init, token);
    const reason = (await response.json().catch(() => null))?.error?.errors?.[0]?.reason;
    console.error('Google Drive refused:', response.status, reason);
    if (reason === 'storageQuotaExceeded') throw new DriveError('FULL');
    throw new DriveError(response.status === 401 || reason === 'insufficientPermissions' ? 'RECONNECT' : 'FAILED');
  }

  private async ask<T>(question: () => Promise<T>): Promise<T> {
    try {
      return await question();
    } catch (error) {
      const code = (error as { code?: string })?.code;
      console.error('Google Drive access:', code);
      throw new DriveError(code === 'CANCELLED' ? 'CANCELLED' : code === 'NEEDS_CONSENT' ? 'RECONNECT' : 'FAILED');
    }
  }

  private async backupKey(): Promise<string> {
    const key = (await firstValueFrom(this.api.get<{ key: string }>('/user/backup-key')))?.key;
    // an empty key would lock the copy with the built-in one, which is no lock
    if (!key) throw new DriveError('FAILED');
    return key;
  }

  /** A person who trusts a backup that stopped long ago has none: say it, but once. */
  private tellOnce(owner: string): void {
    const state = this.read(owner);
    if (!state?.problem || state.told) return;
    const late = !state.lastAt || this.daysSince(state.lastAt) > state.everyDays + 2;
    if (state.problem === 'FAILED' && !late) return;
    this.patch(owner, { told: true });
    void this.toast.presentWarningToast('bottom', this.translate.instant(`BACKUP.DRIVE_PROBLEM_${state.problem}`));
  }

  /** By the calendar, so opening the app a little earlier than yesterday still counts as a new day. */
  private daysSince(at: string): number {
    return Math.abs(Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / DAY));
  }

  private owner(): string {
    const id = this.token.getUserId();
    if (!id) throw new Error('Authenticated user is required');
    return String(id);
  }

  private accountOf(owner: string): string {
    const account = this.read(owner)?.account;
    if (!account) throw new DriveError('RECONNECT');
    return account;
  }

  /** Holds the person's id, so deleting the account's data from the phone removes it too. */
  private key(owner: string): string {
    return `madarflow.drive-backup.v1.${owner}`;
  }

  private read(owner: string): DriveState | null {
    try {
      const state = JSON.parse(localStorage.getItem(this.key(owner)) ?? 'null');
      return typeof state?.account === 'string' ? state : null;
    } catch {
      return null;
    }
  }

  private patch(owner: string, change: Partial<DriveState>): void {
    const state = this.read(owner);
    if (state) this.write(owner, { ...state, ...change });
  }

  private write(owner: string, state: DriveState): void {
    localStorage.setItem(this.key(owner), JSON.stringify(state));
    if (String(this.token.getUserId()) === owner) this.state.set(state);
  }
}
