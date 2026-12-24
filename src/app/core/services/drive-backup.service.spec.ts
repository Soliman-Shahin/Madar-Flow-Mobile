import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { TokenService } from 'src/app/modules/auth/services';
import { ToastService } from 'src/app/shared/services/toast.service';
import { ApiService } from './api.service';
import { BackupService } from './backup.service';
import { ConnectionService } from './connection.service';
import { DriveBackupService } from './drive-backup.service';
import { PlanService } from './plan.service';

const DAY = 86_400_000;

/** The real service against a small Google Drive kept in memory. */
describe('Google Drive backup', () => {
  let service: DriveBackupService;
  let files: { id: string; createdTime: string; size: string; owner: string; body: string }[];
  let person: { id: string | null; pro: boolean; expenses: number };
  let google: { chooseAccount: jasmine.Spy; getToken: jasmine.Spy };
  let refuse: (url: string, token: string) => Response | null;
  let warned: jasmine.Spy;
  let restored: jasmine.Spy;
  let buildBackup: jasmine.Spy;
  const key = 'a'.repeat(64);
  const refusal = (status: number, reason: string) =>
    new Response(JSON.stringify({ error: { errors: [{ reason }] } }), { status });
  const daysAgo = (n: number) => new Date(Date.now() - n * DAY).toISOString();
  const add = (owner: string, createdTime: string) =>
    files.push({ id: `f${files.length}`, createdTime, size: '10', owner, body: '{}' });

  beforeEach(() => {
    localStorage.clear();
    files = [];
    person = { id: 'u1', pro: true, expenses: 3 };
    refuse = () => null;
    let tokens = 0;
    google = {
      chooseAccount: jasmine.createSpy().and.resolveTo({ account: 'me@gmail.com' }),
      getToken: jasmine.createSpy().and.callFake(async () => ({ token: `t${++tokens}` })),
    };
    warned = jasmine.createSpy();
    restored = jasmine.createSpy().and.returnValue(of(true));
    buildBackup = jasmine.createSpy().and.callFake(async (encrypt: boolean, password: string) => ({
      encrypted: encrypt,
      data: `locked with ${password}`,
      profileImage: 'face',
      metadata: { totalExpenses: person.expenses },
    }));
    let next = { owner: '' };
    spyOn(console, 'error');
    spyOn(window, 'fetch').and.callFake(async (input, init = {}) => {
      const url = String(input);
      const token = new Headers(init.headers).get('Authorization')!.replace('Bearer ', '');
      const no = refuse(url, token);
      if (no) return no;
      if (init.method === 'POST') {
        const meta = JSON.parse(init.body as string);
        expect(meta.parents).toEqual(['appDataFolder']);
        next = meta.appProperties;
        return new Response('', { headers: { Location: 'https://www.googleapis.com/upload/session' } });
      }
      if (init.method === 'PUT') {
        const file = { id: `n${files.length}`, createdTime: new Date().toISOString(), size: '20', owner: next.owner, body: init.body as string };
        files.push(file);
        return new Response(JSON.stringify(file));
      }
      const id = url.split('/files/')[1]?.split('?')[0];
      if (init.method === 'DELETE') {
        files = files.filter((f) => f.id !== id);
        return new Response(null, { status: 204 });
      }
      if (id) return new Response(files.find((f) => f.id === id)!.body);
      const owner = /value='(\w+)'/.exec(new URL(url).searchParams.get('q')!)![1];
      return new Response(
        JSON.stringify({
          files: files.filter((f) => f.owner === owner).sort((a, b) => b.createdTime.localeCompare(a.createdTime)),
        })
      );
    });
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiService, useValue: { get: () => of({ key }) } },
        { provide: TokenService, useValue: { getUserId: () => person.id } },
        { provide: ConnectionService, useValue: { isOnline: () => true } },
        { provide: PlanService, useValue: { hasPermission: () => person.pro, getMyPlan: async () => undefined } },
        { provide: ToastService, useValue: { presentWarningToast: warned } },
        { provide: TranslateService, useValue: { instant: (k: string) => k } },
        {
          provide: BackupService,
          useValue: {
            buildBackup,
            importBackup: async (text: string, password: string) => ({ text, password }),
            assertRestoreOwnership: () => undefined,
            restoreFromBackup: restored,
          },
        },
      ],
    });
    service = TestBed.inject(DriveBackupService);
    (service as unknown as { google: unknown }).google = google;
  });
  afterEach(() => localStorage.clear());

  const change = (state: object) => {
    const name = `madarflow.drive-backup.v1.${person.id}`;
    localStorage.setItem(name, JSON.stringify({ ...JSON.parse(localStorage.getItem(name)!), ...state }));
    service.load();
  };

  it('asks once, then backs up locked copies on its own each day', async () => {
    await service.connect();
    expect(service.state()).toEqual(jasmine.objectContaining({ account: 'me@gmail.com', everyDays: 1 }));
    await service.runIfDue();
    expect(files.length).toBe(1);
    expect(JSON.parse(files[0].body)).toEqual({ encrypted: true, data: `locked with ${key}`, metadata: { totalExpenses: 3 } });

    await service.runIfDue();
    expect(files.length).toBe(1);
    change({ lastAt: daysAgo(1) });
    await service.runIfDue();
    expect(files.length).toBe(2);
    expect(google.chooseAccount).toHaveBeenCalledTimes(1);
    expect(google.getToken.calls.allArgs().filter(([o]) => o.interactive).length).toBe(1);
  });

  it('keeps the newest five copies and never touches another account’s', async () => {
    for (let i = 1; i <= 6; i++) add('u1', daysAgo(i));
    add('u2', daysAgo(40));
    await service.connect();
    expect(service.state()!.lastAt).toBe(files[0].createdTime);
    await service.backupNow();
    expect((await service.list()).length).toBe(5);
    expect(files.filter((f) => f.owner === 'u2').length).toBe(1);
    expect(files.some((f) => f.createdTime === daysAgo(6))).toBeFalse();
  });

  it('gets a fresh access when Drive refuses an old one', async () => {
    await service.connect();
    let first = true;
    refuse = () => (first ? ((first = false), refusal(401, 'authError')) : null);
    await service.backupNow();
    expect(files.length).toBe(1);
    expect(google.getToken.calls.allArgs().some(([o]) => /^t\d+$/.test(o.stale))).toBeTrue();
  });

  it('says once that the backup stopped, waits before trying again, and recovers', async () => {
    await service.connect();
    google.getToken.and.rejectWith({ code: 'NEEDS_CONSENT' });
    await service.runIfDue();
    await service.runIfDue();
    expect(buildBackup).toHaveBeenCalledTimes(1);
    change({ failedAt: Date.now() - DAY });
    await service.runIfDue();
    expect(buildBackup).toHaveBeenCalledTimes(2);
    expect(warned.calls.allArgs()).toEqual([['bottom', 'BACKUP.DRIVE_PROBLEM_RECONNECT']]);
    expect(service.state()!.problem).toBe('RECONNECT');

    google.getToken.and.resolveTo({ token: 'ok' });
    await service.connect('me@gmail.com');
    await service.backupNow();
    expect(service.state()!.problem).toBeUndefined();
    expect(google.chooseAccount).toHaveBeenCalledTimes(1);
  });

  it('reports a full Drive and keeps what was there', async () => {
    add('u1', daysAgo(3));
    await service.connect();
    refuse = (url) => (url.includes('/upload/') ? refusal(403, 'storageQuotaExceeded') : null);
    await expectAsync(service.backupNow()).toBeRejectedWith(jasmine.objectContaining({ code: 'FULL' }));
    expect(files.length).toBe(1);
  });

  it('never saves an empty copy, and not for a plan without the feature', async () => {
    await service.connect();
    person.expenses = 0;
    await service.runIfDue();
    expect(service.state()!.problem).toBeUndefined();
    change({ failedAt: undefined });
    person.expenses = 3;
    person.pro = false;
    await service.runIfDue();
    expect(files).toEqual([]);
    expect(warned).not.toHaveBeenCalled();
  });

  it('never sends one person’s data to the Drive of another', async () => {
    await service.connect();
    buildBackup.and.callFake(async () => {
      person.id = 'u2';
      return { data: 'theirs', metadata: { totalExpenses: 1 } };
    });
    await expectAsync(service.backupNow()).toBeRejected();
    expect(files).toEqual([]);
    service.load();
    expect(service.state()).toBeNull();
  });

  it('restores the chosen copy with the account’s key', async () => {
    await service.connect();
    await service.backupNow();
    await service.restore(files[0].id);
    expect(restored).toHaveBeenCalledWith(jasmine.objectContaining({ password: key, text: files[0].body }) as never);
  });
});
