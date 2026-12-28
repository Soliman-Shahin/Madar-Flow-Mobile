import { EMPTY, BehaviorSubject, of, throwError } from 'rxjs';
import { signal } from '@angular/core';
import { DriveBackupService, DriveError } from 'src/app/core/services/drive-backup.service';
import { BackupService } from 'src/app/core/services/backup.service';
import { ConnectionService } from 'src/app/core/services/connection.service';
import { OfflineStorageService } from 'src/app/core/services/offline-storage.service';
import { PlanService } from 'src/app/core/services/plan.service';
import { SyncService } from 'src/app/core/services/sync.service';
import { BackupRestoreComponent } from 'src/app/shared/components/backup-restore/backup-restore.component';
import { SyncStatusComponent } from 'src/app/shared/components/sync-status/sync-status.component';
import { bare, settle, stub } from 'src/testing/bare';
import { ConflictResolutionPage } from './sync/pages/conflict-resolution/conflict-resolution.page';
import { SyncSettingsPage } from './sync/pages/sync-settings/sync-settings.page';

describe('BackupRestoreComponent', () => {
  let backup: any; let drive: any;
  function open() {
    backup = {
      getBackupHistory: () => [], formatFileSize: (n: number) => `${n} B`, createFullBackup: jasmine.createSpy().and.returnValue(of({ id: 'b' })),
      exportBackup: jasmine.createSpy().and.resolveTo('shared'), importBackup: jasmine.createSpy().and.resolveTo({ id: 'b' }),
      assertRestoreOwnership: jasmine.createSpy(), restoreFromBackup: jasmine.createSpy().and.returnValue(of(true)),
    };
    const state = signal<any>({ account: 'a' });
    drive = { supported: true, state, load: jasmine.createSpy(), list: jasmine.createSpy().and.resolveTo([{ id: 'c1' }]), connect: jasmine.createSpy().and.resolveTo(), backupNow: jasmine.createSpy().and.resolveTo(), restore: jasmine.createSpy().and.resolveTo(), disconnect: jasmine.createSpy() };
    const x = bare(BackupRestoreComponent, [stub(BackupService, backup), stub(DriveBackupService, drive), stub(PlanService, { currentPlan$: of({}), hasPermission: () => false })]);
    x.c.ngOnInit();
    return x;
  }
  const pick = async (c: BackupRestoreComponent, text: string) => {
    const target = { files: [new File([text], 'b.json')], value: 'b.json' };
    await c.onFileSelected({ target });
    await new Promise((r) => setTimeout(r, 50));
    expect(target.value).toBe('');
  };

  it('makes a file with or without a password, and does not say saved when it was not kept', async () => {
    const { c, alert, toast, loading } = open();
    expect(c.driveAllowed).toBeFalse();
    const plain = [{ press: 'COMMON.CREATE', type: {} }, { press: 'BACKUP.PLAIN_ACTION' }];
    // a mistyped password: nothing is written
    alert.answers = [{ press: 'COMMON.CREATE', type: { password: 'pw', again: 'pq' } }];
    await c.createBackup();
    expect([backup.createFullBackup.calls.count(), toast.presentWarningToast.calls.count()]).toEqual([0, 1]);
    // an empty password, then no: nothing is written
    alert.answers = [{ press: 'COMMON.CREATE', type: {} }, { press: 'COMMON.CANCEL' }, { press: 'COMMON.CREATE', type: { password: 'pw', again: 'pw' } }, ...plain, ...plain, ...plain];
    await c.createBackup();
    await settle();
    expect(backup.createFullBackup).not.toHaveBeenCalled();
    await c.createBackup();
    expect(backup.createFullBackup).toHaveBeenCalledWith(true, 'pw');
    await settle();
    expect(toast.presentSuccessToast).toHaveBeenCalledTimes(1);
    backup.exportBackup.and.resolveTo('cancelled');
    await c.createBackup();
    await settle();
    expect(backup.createFullBackup.calls.mostRecent().args[0]).toBeFalse();
    await settle();
    expect(toast.presentSuccessToast).toHaveBeenCalledTimes(1);
    backup.exportBackup.and.rejectWith(new Error('disk full'));
    await c.createBackup();
    await settle();
    expect(toast.presentWarningToast).toHaveBeenCalledTimes(2);
    spyOn(console, 'error');
    backup.createFullBackup.and.returnValue(throwError(() => new Error('x')));
    await c.createBackup();
    expect([toast.presentErrorToast.calls.count(), loading(), c.formatSize(3)]).toEqual([1, false, '3 B']);
  });

  it('restores a file only after a yes, and never one that is not ours', async () => {
    const { c, alert, toast } = open();
    const said = () => toast.presentErrorToast.calls.mostRecent()?.args[1];
    await pick(c, 'not json');
    expect(said()).toBe('BACKUP.INVALID_FILE');
    await pick(c, 'null');
    expect(said()).toBe('BACKUP.INVALID_FILE');
    await pick(c, '{}'); // cancelled
    expect(backup.importBackup).not.toHaveBeenCalled();
    alert.answers = [{ press: 'BACKUP.RESTORE_ACTION' }];
    await pick(c, '{}');
    expect(backup.restoreFromBackup).toHaveBeenCalledTimes(1);
    expect(toast.presentSuccessToast).toHaveBeenCalledWith('bottom', 'BACKUP.SUCCESS_RESTORE');
    alert.answers = [{ press: 'BACKUP.RESTORE_ACTION', type: {} }, { press: 'BACKUP.RESTORE_ACTION', type: { password: 'pw' } }];
    await pick(c, '{"encrypted":true}');
    expect(toast.presentWarningToast).toHaveBeenCalledWith('bottom', 'BACKUP.PASSWORD_REQUIRED');
    await pick(c, '{"encrypted":true}');
    expect(backup.importBackup.calls.mostRecent().args[1]).toBe('pw');
    backup.restoreFromBackup.calls.reset();
    for (const [code, key] of [['BACKUP_OWNER_MISMATCH', 'BACKUP.OWNER_MISMATCH'], ['BACKUP_OWNER_UNKNOWN', 'BACKUP.OWNER_UNKNOWN'], ['BACKUP_INVALID', 'BACKUP.INVALID_FILE'], ['', 'BACKUP.WRONG_PASSWORD']]) {
      backup.assertRestoreOwnership.and.throwError(Object.assign(new Error(), { code }) as any);
      alert.answers = [{ press: 'BACKUP.RESTORE_ACTION' }];
      await pick(c, '{}');
      expect(said()).toBe(key);
    }
    expect(backup.restoreFromBackup).not.toHaveBeenCalled();
    backup.assertRestoreOwnership.and.stub();
    spyOn(console, 'error');
    for (const [answer, key] of [[of(false), 'BACKUP.FAILED_RESTORE'], [throwError(() => ({ code: 'BACKUP_NEEDS_CONNECTION' })), 'BACKUP.RESTORE_NEEDS_CONNECTION']] as const) {
      backup.restoreFromBackup.and.returnValue(answer);
      alert.answers = [{ press: 'BACKUP.RESTORE_ACTION' }];
      await pick(c, '{}');
      expect(said()).toBe(key);
    }
  });

  it('connects Google Drive, copies at once, restores after a yes, and disconnects', async () => {
    const { c, alert, toast } = open();
    await c.connectDrive('a@x.co');
    expect([drive.connect.calls.mostRecent().args[0], drive.backupNow.calls.count()]).toEqual(['a@x.co', 1]);
    await settle();
    expect(c.driveCopies.length).toBe(1);
    drive.backupNow.and.rejectWith(Object.assign(Object.create(DriveError.prototype), { code: 'OFFLINE' }));
    await c.backupToDrive();
    expect(toast.presentErrorToast.calls.mostRecent().args[1]).toBe('BACKUP.DRIVE_PROBLEM_OFFLINE');
    drive.backupNow.and.rejectWith({ code: 'CANCELLED' });
    await c.backupToDrive();
    expect(toast.presentErrorToast).toHaveBeenCalledTimes(1);
    await c.restoreFromDrive('c1');
    expect(drive.restore).not.toHaveBeenCalled();
    alert.answers = [{ press: 'BACKUP.RESTORE_ACTION' }, { press: 'BACKUP.DRIVE_DISCONNECT' }];
    await c.restoreFromDrive('c1');
    await settle();
    expect(drive.restore).toHaveBeenCalledOnceWith('c1');
    await c.disconnectDrive();
    expect([drive.disconnect.calls.count(), c.driveCopies]).toEqual([1, []]);
  });
});

describe('SyncSettingsPage', () => {
  let sync: any; let offline: any;
  function open() {
    sync = {
      getPendingCount: () => of(0), syncMetadata$: EMPTY, getConfig: () => ({ autoSync: true, syncInterval: 60000, batchSize: 20 }), updateConfig: jasmine.createSpy(),
      isOnlineStatus: () => true, isSyncInProgress: () => false, forceSync: jasmine.createSpy().and.returnValue(of(true)),
    };
    offline = {
      getStorageSize: () => of(0), syncQueue$: of({ operations: [{ status: 'error', error: 'PLAN_LIMIT_EXCEEDED' }, { status: 'error', error: 'x' }] }), getUnsentOperations: jasmine.createSpy().and.returnValue(of([])),
      requeuePlanLimitedOperations: jasmine.createSpy().and.resolveTo(1), discardPlanLimitedOperations: jasmine.createSpy().and.resolveTo(1), clearOfflineData: jasmine.createSpy().and.returnValue(of(true)),
    };
    const x = bare(SyncSettingsPage, [stub(SyncService, sync), stub(OfflineStorageService, offline)]);
    x.c.ngOnInit();
    return x;
  }

  it('saves the choices, and knows when nothing changed', () => {
    const { c, toast } = open();
    c.syncForm.patchValue({ batchSize: '20' });
    expect(c.hasUnsavedChanges).toBeFalse();
    c.syncForm.patchValue({ syncInterval: '300000', batchSize: 0 });
    c.saveSettings();
    c.syncForm.patchValue({ batchSize: 2.5 });
    c.saveSettings();
    expect(sync.updateConfig).not.toHaveBeenCalled();
    expect(toast.presentErrorToast.calls.allArgs()).toEqual([['bottom', 'SYNC.BATCH_SIZE_RANGE'], ['bottom', 'SYNC.BATCH_SIZE_RANGE']]);
    c.syncForm.patchValue({ batchSize: 30 });
    expect(c.hasUnsavedChanges).toBeTrue();
    c.saveSettings();
    expect(sync.updateConfig).toHaveBeenCalledOnceWith({ autoSync: true, syncInterval: 300000, batchSize: 30 });
    expect(c.hasUnsavedChanges).toBeFalse();
  });

  it('syncs now, and tries or drops what the plan refused', async () => {
    const { c, alert, toast } = open();
    let limited = 0;
    c.limitedCount.subscribe((n) => (limited = n));
    expect(limited).toBe(1);
    await c.forceSync();
    sync.forceSync.and.returnValue(of(false));
    await c.forceSync();
    sync.forceSync.and.returnValue(throwError(() => new Error()));
    await c.forceSync();
    expect([toast.presentSuccessToast.calls.count(), toast.presentErrorToast.calls.allArgs().map((a: any[]) => a[1])]).toEqual([1, ['SYNC.SYNC_FAILED', 'SYNC.SYNC_ERROR']]);
    sync.forceSync.calls.reset();
    await c.retryLimited();
    expect(sync.forceSync).toHaveBeenCalledTimes(1);
    offline.requeuePlanLimitedOperations.and.resolveTo(0);
    await c.retryLimited();
    sync.isOnlineStatus = () => false;
    await c.forceSync();
    expect(sync.forceSync).toHaveBeenCalledTimes(1);
    await c.discardLimited();
    expect(offline.discardPlanLimitedOperations).not.toHaveBeenCalled();
    alert.answers = [{ press: 'SYNC.LIMITED_DISCARD' }];
    await c.discardLimited();
    expect(offline.discardPlanLimitedOperations).toHaveBeenCalled();
  });

  it('never clears the phone while something is unsent', async () => {
    const { c, confirm, toast } = open();
    offline.getUnsentOperations.and.returnValue(of([{ status: 'error' }]));
    await c.clearOfflineData();
    expect([confirm.calls.count(), offline.clearOfflineData.calls.count()]).toEqual([0, 0]);
    offline.getUnsentOperations.and.returnValue(of([]));
    confirm.and.resolveTo(false);
    await c.clearOfflineData();
    expect(offline.clearOfflineData).not.toHaveBeenCalled();
    confirm.and.resolveTo(true);
    await c.clearOfflineData();
    offline.clearOfflineData.and.returnValue(of(false));
    await c.clearOfflineData();
    offline.clearOfflineData.and.returnValue(throwError(() => new Error()));
    await c.clearOfflineData();
    expect(toast.presentErrorToast.calls.allArgs().map((a: any[]) => a[1])).toEqual(['SYNC.CLEAR_DATA_BLOCKED', 'SYNC.CLEAR_FAILED', 'SYNC.CLEAR_ERROR']);
    expect(toast.presentSuccessToast).toHaveBeenCalledOnceWith('bottom', 'SYNC.DATA_CLEARED');
  });
});

describe('ConflictResolutionPage', () => {
  const conflict = (id: string): any => ({ entityId: id, conflictId: `k-${id}`, entityType: 'expense', localData: { amount: 1, description: 'mine' }, serverData: { _id: id, amount: 2, description: 'theirs', _version: 4 } });
  it('sends exactly what the person chose for each field, once', async () => {
    const resolve = jasmine.createSpy().and.returnValue(of(true));
    const list = jasmine.createSpy().and.callFake(() => of([conflict('a'), conflict('b')]));
    const { c, confirm, toast } = bare(ConflictResolutionPage, [stub(SyncService, { resolveConflict: resolve, getConflicts: list }), stub(OfflineStorageService, { getEntities: () => of([{ _id: 'x', title: 'X' }]) })]);
    c.ngOnInit();
    const [a, b] = c.conflicts;
    expect([c.canMerge(a), c.getEntityTitle(a), c.getEntityIcon('category'), c.getEntityTitle({ entityType: 'z' } as any)]).toEqual([true, 'SYNC.EXPENSE_CONFLICT', 'folder', 'SYNC.UNKNOWN_CONFLICT']);
    c.selectResolution(a, 'server');
    expect(a.resolution).toBe('server');
    c.applyMerge(); // nothing open
    c.showMergeDialog(a);
    c.selectMergeValue('description', 'current');
    c.selectMergeValue('amount', 'nonsense');
    c.applyMerge();
    expect(resolve.calls.mostRecent().args[0]).toEqual(jasmine.objectContaining({ resolution: 'merge', mergedData: { _id: 'a', amount: 1, description: 'theirs', _version: 4 } }));
    expect(c.conflicts.map((x) => x.entityId)).toEqual(['b']);
    resolve.and.returnValue(of(false)); // settled on another device meanwhile
    c.resolveConflict(b, 'local');
    expect([toast.presentErrorToast.calls.mostRecent().args[1], list.calls.count()]).toEqual(['SYNC.RESOLVE_FAILED', 2]);
    resolve.and.returnValue(EMPTY);
    resolve.calls.reset();
    c.resolveConflict(b, 'local');
    c.resolveConflict(b, 'local');
    expect(resolve).toHaveBeenCalledTimes(1);
    confirm.and.resolveTo(false);
    await c.resolveAllConflicts('server');
    expect(resolve).toHaveBeenCalledTimes(1);
    confirm.and.resolveTo(true);
    resolve.and.returnValue(throwError(() => new Error()));
    await c.resolveAllConflicts('server');
    expect(resolve).toHaveBeenCalledTimes(2); // the one still being sent is not sent again
    expect(c.conflicts.length).toBe(2);
  });
});

describe('SyncStatusComponent', () => {
  it('shows the most urgent state', () => {
    const meta$ = new BehaviorSubject<any>(null);
    const force = jasmine.createSpy().and.returnValue(of(true));
    const { c, toast } = bare(SyncStatusComponent, [stub(SyncService, { syncMetadata$: meta$, syncProgress$: of(null), forceSync: force }), stub(ConnectionService, { getConnectionStatus: () => of(true) })]);
    c.ngOnInit();
    const ok = { isSyncing: false, isOnline: true, conflictCount: 0, errorCount: 0, pendingCount: 0, lastSyncTime: null };
    const seen = (m: any) => { meta$.next(m); return [c.getStatusKey(), c.getStatusClass(), c.getStatusIcon()]; };
    expect(seen(null)).toEqual(['SYNC.UNKNOWN', 'state-unknown', 'cloud-offline-outline']);
    expect(seen(ok)).toEqual(['SYNC.UP_TO_DATE', 'state-synced', 'checkmark-circle-outline']);
    expect(seen({ ...ok, pendingCount: 1 })[0]).toBe('SYNC.PENDING_CHANGES');
    expect(c.hasPending).toBeTrue();
    expect(seen({ ...ok, pendingCount: 1, errorCount: 1 })[0]).toBe('SYNC.HAS_ERRORS');
    expect(seen({ ...ok, errorCount: 1, conflictCount: 1 })[0]).toBe('SYNC.HAS_CONFLICTS');
    expect(c.hasConflicts).toBeTrue();
    expect(seen({ ...ok, isOnline: false, conflictCount: 1 })[0]).toBe('SYNC.OFFLINE');
    expect([c.isOffline, c.isSyncing]).toEqual([true, false]);
    expect(seen({ ...ok, isSyncing: true })[0]).toBe('SYNC.SYNCING');
    const ago = (min: number) => { meta$.next({ ...ok, lastSyncTime: new Date(Date.now() - min * 60000) }); return c.getLastSyncTime(); };
    expect([ago(0), ago(5), ago(180), ago(2900)]).toEqual(['SYNC.JUST_NOW', '5m', '3h', '2d']);
    c.toggleDetails();
    expect(c.showDetails).toBeTrue();
    c.forceSync(new Event('click'));
    force.and.returnValue(of(false));
    c.forceSync();
    force.and.returnValue(throwError(() => new Error()));
    c.forceSync();
    expect([toast.presentSuccessToast.calls.count(), toast.presentErrorToast.calls.count()]).toEqual([1, 2]);
  });
});
