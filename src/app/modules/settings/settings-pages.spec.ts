import { signal } from '@angular/core';
import { BehaviorSubject, NEVER, of, throwError } from 'rxjs';
import { AutoRecordService } from 'src/app/core/capture/auto-record.service';
import { CaptureNativeService } from 'src/app/core/capture/capture-native.service';
import { DailySummaryService } from 'src/app/core/summary/daily-summary.service';
import { ReceiptPrefsService } from 'src/app/core/receipts/receipt-prefs.service';
import { RecurringService } from 'src/app/core/recurring/recurring.service';
import { ApiService } from 'src/app/core/services/api.service';
import { AppVersionService } from 'src/app/core/services/app-version.service';
import { BiometricSignInService } from 'src/app/modules/auth/services/biometric-signin.service';
import { BiometricService } from 'src/app/core/services/biometric.service';
import { CacheService } from 'src/app/core/services/cache.service';
import { NotificationPreferenceService } from 'src/app/core/services/notification-preference.service';
import { PlanService } from 'src/app/core/services/plan.service';
import { PushNotificationService } from 'src/app/core/services/push-notification.service';
import { TelemetryService } from 'src/app/core/services/telemetry.service';
import { AuthService, TokenService } from 'src/app/modules/auth/services';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { ThemeService } from 'src/app/shared/services';
import { bare, settle, stub } from 'src/testing/bare';
import { AccountDeletionFailed, AccountDeletionService } from './delete-account/account-deletion.service';
import { DeleteAccountPage } from './delete-account/delete-account.page';
import { DataExportPage } from './export/data-export.page';
import { DataExportService, NothingToExportError } from './export/data-export.service';
import { SettingsListComponent } from './list/settings-list.component';
import { NotificationPreferencesPage } from './notification-preferences/notification-preferences.page';
import { SecurityPage } from './security/security.page';
import { SessionsPage } from './sessions/sessions.page';
import { SmartTrackingPage } from './smart-tracking/smart-tracking.page';

/** A switch the person just moved. */
const flip = (checked: boolean): any => ({ detail: { checked }, target: { checked } });

import { DriveBackupService } from 'src/app/core/services/drive-backup.service';
import { CategoryService } from 'src/app/modules/categories/services/categories.service';
describe('SettingsListComponent', () => {
  let bio: any; let signIn: any; let push: any; let telemetry: any; let prefs: any; let cache: any; let theme: any; let auth: any;
  async function open() {
    localStorage.removeItem('notifications');
    bio = { isAvailable: async () => true, isEnabled: false, lockTimeoutMs: 30000, verifyIdentity: jasmine.createSpy().and.resolveTo(true), setEnabled: jasmine.createSpy().and.resolveTo(), setLockTimeoutMs: (v: number) => (bio.lockTimeoutMs = v) };
    signIn = { isAvailable: async () => true, hasEnrollment: async () => false, enroll: jasmine.createSpy().and.resolveTo(), revoke: jasmine.createSpy().and.resolveTo() };
    push = { getCurrentPermissionState: async () => 'granted', enable: jasmine.createSpy().and.resolveTo('granted'), disable: jasmine.createSpy().and.resolveTo() };
    telemetry = { isEnabled: false, track: jasmine.createSpy(), setConsent: async (v: boolean) => void (telemetry.isEnabled = v) };
    prefs = { onlineAllowed: false, onlineReading: null };
    cache = { clear: jasmine.createSpy() };
    theme = { getPreference: () => 'dark', setTheme: jasmine.createSpy() };
    auth = { user$: new BehaviorSubject({ username: 'sara ali', email: 's@x.co' }), isLoggedIn$: of(true), isLoggedIn: true, getCurrentUserId: () => 'u1' };
    const x = bare(SettingsListComponent, [
      stub(BiometricService, bio), stub(BiometricSignInService, signIn), stub(PushNotificationService, push), stub(TelemetryService, telemetry),
      stub(ReceiptPrefsService, prefs), stub(CacheService, cache), stub(ThemeService, theme), stub(AuthService, auth), stub(AppVersionService),
      stub(ProfileService, { profile$: new BehaviorSubject(null) }),
      stub(PlanService, { currentPlan$: of({ plan: { name: 'Pro' } }), getMyPlan: async () => ({}) }),
      stub(DriveBackupService, { supported: true, load: () => undefined, state: signal({ lastAt: '2026-12-27T10:00:00Z' }) }),
      stub(CategoryService, { getCategories: () => of({ data: [{}, {}] }) }),
    ]);
    await x.c.ngOnInit();
    return x;
  }

  it('shows the person and what is on', async () => {
    const { c } = await open();
    expect([c.displayName, c.displayEmail, c.initials, c.selectedTheme]).toEqual(['sara ali', 's@x.co', 'SA', 'dark']);
    expect([c.notificationsEnabled, c.notificationStatus]).toEqual([true, 'SETTINGS.NOTIFICATIONS_ENABLED']);
    push.getCurrentPermissionState = async () => 'denied';
    await c.loadSettings();
    expect([c.notificationsEnabled, c.notificationStatus]).toEqual([false, 'SETTINGS.NOTIFICATIONS_PERMISSION_DENIED_SHORT']);
    c.onAvatarError();
    expect(c.avatarFailed).toBeTrue();
    c.onAvatarLoad();
    expect(c.avatarFailed).toBeFalse();
  });

  it('fills the profile card and the tiles', async () => {
    const { c } = await open();
    c.ionViewWillEnter();
    expect([c.planName, c.categoryCount, c.themeLabel]).toEqual(['Pro', 2, 'SETTINGS.THEME_DARK']);
    expect(c.lastCopy).toContain('27');
  });

  it('turns the app lock on only for the owner of the phone', async () => {
    const { c, toast } = await open();
    await c.toggleBiometric(flip(true));
    expect(bio.setEnabled).toHaveBeenCalledOnceWith(true);
    bio.verifyIdentity.and.resolveTo(false);
    const refused = flip(true);
    await c.toggleBiometric(refused);
    expect([refused.target.checked, c.biometricEnabled]).toEqual([false, false]);
    expect(toast.presentErrorToast).toHaveBeenCalled();
    await c.toggleBiometric(flip(false));
    expect(bio.setEnabled.calls.mostRecent().args).toEqual([false]);
    auth.isLoggedIn = false;
    const guest = flip(true);
    await c.toggleBiometric(guest);
    expect(guest.target.checked).toBeFalse();
    c.onLockTimeoutChange({ detail: { value: '60000' } });
    expect(c.lockTimeoutMs).toBe(60000);
  });

  it('moves the switch back when sign-in by fingerprint or notifications are refused', async () => {
    const { c, toast } = await open();
    await c.toggleBiometricSignIn(flip(true));
    expect([signIn.enroll.calls.mostRecent().args[2], c.biometricSignInEnabled]).toEqual(['u1', true]);
    signIn.revoke.and.rejectWith(new Error('offline'));
    const off = flip(false);
    await c.toggleBiometricSignIn(off);
    expect([off.target.checked, c.biometricSignInEnabled]).toEqual([true, true]);
    signIn.revoke.and.resolveTo();
    await c.toggleBiometricSignIn(flip(false));
    expect(c.biometricSignInEnabled).toBeFalse();
    signIn.enroll.and.rejectWith(new Error('no'));
    const on = flip(true);
    await c.toggleBiometricSignIn(on);
    expect(on.target.checked).toBeFalse();
    push.enable.and.resolveTo('denied');
    const note = flip(true);
    await c.toggleNotifications(note);
    expect([note.target.checked, c.notificationsEnabled]).toEqual([false, false]);
    push.enable.and.resolveTo('granted');
    await c.toggleNotifications(flip(true));
    expect(c.notificationsEnabled).toBeTrue();
    await c.toggleNotifications(flip(false));
    expect(push.disable).toHaveBeenCalled();
    expect(toast.presentErrorToast).toHaveBeenCalledTimes(3);
  });

  it('keeps the other choices and opens each page', async () => {
    const { c, router, confirm, toast } = await open();
    c.toggleReceiptsOnline(flip(true));
    expect([prefs.onlineReading, c.receiptsOnline]).toEqual(['on', true]);
    await c.toggleTelemetry(flip(true));
    expect(c.telemetryEnabled).toBeTrue();
    c.onThemeChange({ detail: { value: 'light' } });
    expect(theme.setTheme).toHaveBeenCalledOnceWith('light');
    c.navigateToBackup(); c.navigateToExport(); c.navigateToSync(); c.navigateToProfile(); c.navigateToSubscription();
    expect(router.navigate.calls.allArgs().map((a: any[]) => a[0][0])).toEqual(['/settings/backup', '/settings/export', '/settings/sync', '/profile', '/subscription']);
    const select = jasmine.createSpyObj('select', ['open']);
    c.openSelect(select, { target: document.createElement('ion-select') } as any);
    expect(select.open).not.toHaveBeenCalled();
    c.openSelect(select, { target: document.createElement('div') } as any);
    expect(select.open).toHaveBeenCalled();
    confirm.and.resolveTo(false);
    await c.clearCache();
    expect(cache.clear).not.toHaveBeenCalled();
    confirm.and.resolveTo(true);
    await c.clearCache();
    expect(cache.clear).toHaveBeenCalled();
    await c.addWidget(); // no launcher here: it says how to add it by hand
    expect(toast.presentInfoToast).toHaveBeenCalledWith('bottom', 'WIDGET.MANUAL');
  });
});

describe('NotificationPreferencesPage', () => {
  it('saves one switch at a time and moves it back when the server refuses', () => {
    const current: any = { budget: { push: true, inApp: true } };
    const service = { current, preferences$: of(current), loadState$: of('loaded'), update: jasmine.createSpy().and.returnValue(NEVER), load: jasmine.createSpy().and.returnValue(throwError(() => new Error())) };
    const { c, toast } = bare(NotificationPreferencesPage, [stub(NotificationPreferenceService, service)]);
    c.ngOnInit();
    const budget: any = { key: 'budget' };
    c.update({ key: 'security', mandatory: true } as any, 'push' as any, flip(false));
    expect(service.update).not.toHaveBeenCalled();
    c.update(budget, 'push' as any, flip(false));
    c.update(budget, 'push' as any, flip(true));
    expect(service.update).toHaveBeenCalledOnceWith({ budget: { push: false } });
    expect(c.isBusy('budget' as any, 'push' as any)).toBeTrue();
    service.update.and.returnValue(throwError(() => new Error('offline')));
    const event = flip(false);
    c.update(budget, 'inApp' as any, event);
    expect(event.target.checked).toBeTrue();
    expect(toast.presentErrorToast).toHaveBeenCalled();
    service.update.and.callFake(() => { service.current = { budget: { push: true, inApp: false } }; return of({}); });
    c.update(budget, 'inApp' as any, flip(false));
    expect(c.isEnabled('budget' as any, 'inApp' as any)).toBeFalse();
    c.retry();
    expect(service.load).toHaveBeenCalled();
  });
});

describe('SessionsPage', () => {
  const list = [{ id: 'me', current: true, platform: 'web', device: null }, { id: 'a/b', current: false, platform: 'android', device: 'Pixel' }];
  it('signs out one device or all the others, after a yes', async () => {
    const api = { get: jasmine.createSpy().and.callFake(() => of({ sessions: list })), delete: jasmine.createSpy().and.returnValue(of({})) };
    const { c, confirm, toast } = bare(SessionsPage, [stub(ApiService, api)]);
    c.ngOnInit();
    const other = c.others[0];
    expect([c.currentSession!.id, c.title(other), c.title(c.currentSession!), c.icon('web'), c.icon('android')]).toEqual(['me', 'Pixel', 'SETTINGS.SESSION_PLATFORM_WEB', 'globe-outline', 'phone-portrait-outline']);
    confirm.and.resolveTo(false);
    await c.revoke(other);
    await c.revokeOthers();
    expect(api.delete).not.toHaveBeenCalled();
    confirm.and.resolveTo(true);
    await c.revoke(other);
    expect(api.delete).toHaveBeenCalledOnceWith('/user/sessions/a%2Fb');
    await c.revokeOthers();
    expect(api.delete.calls.mostRecent().args).toEqual(['/user/sessions/others']);
    expect(api.get).toHaveBeenCalledTimes(3);
    api.delete.and.returnValue(throwError(() => new Error('x')));
    await c.revoke(other);
    await c.revokeOthers();
    expect([toast.presentErrorToast.calls.count(), c.busyId, c.revokingOthers]).toEqual([2, null, false]);
    api.get.and.returnValue(throwError(() => new Error('x')));
    const complete = jasmine.createSpy();
    c.refresh({ detail: { complete } } as any);
    expect([c.error, c.loading, complete.calls.count()]).toEqual([true, false, 1]);
  });

  it('tells the time in words', () => {
    const { c } = bare(SessionsPage, [stub(ApiService)]);
    const ago = (s: number) => c.relative(new Date(Date.now() - s * 1000).toISOString());
    expect([ago(5), ago(300), ago(7200), ago(172800), c.relative(null), c.date(null)]).toEqual(['now', '5 minutes ago', '2 hours ago', '2 days ago', '—', '—']);
    expect(c.date('2026-01-02T03:04:05Z')).toContain('2026');
  });
});

describe('SecurityPage', () => {
  const open = () => {
    const api = { get: jasmine.createSpy().and.returnValue(of({ enabled: false })), post: jasmine.createSpy().and.returnValue(of({ recoveryCodes: ['a', 'b'] })) };
    const x = bare(SecurityPage, [stub(ApiService, api), stub(BiometricSignInService, { hasEnrollment: async () => false }), stub(TokenService, { getAccessToken: () => 't' })]);
    x.c.ngOnInit();
    return { ...x, api };
  };

  it('tells a wrong password from a wrong code', () => {
    const { c, api } = open();
    api.post.and.returnValue(throwError(() => ({ status: 422, error: { error: { code: 'INVALID_PASSWORD' } } })));
    c.begin();
    expect(c.errorKey).toBe('TWO_FACTOR.WRONG_PASSWORD');
    api.post.and.returnValue(throwError(() => ({ status: 422 })));
    c.confirm();
    expect(c.errorKey).toBe('TWO_FACTOR.ERROR_INVALID_CODE');
  });

  it('takes Arabic digits, and asks before leaving with codes that were not saved', async () => {
    const { c, api, confirm } = open();
    expect(await c.confirmLeave()).toBeTrue();
    c.onSetupCode('١٢٣٤٥٦');
    await settle();
    expect(api.post.calls.mostRecent().args.slice(0, 2)).toEqual(['/user/2fa/enable', { otp: '123456' }]);
    expect(c.recoveryCodes).toEqual(['a', 'b']);
    confirm.and.resolveTo(false);
    expect(await c.confirmLeave()).toBeFalse();
    c.codesSaved = true;
    expect(await c.confirmLeave()).toBeTrue();
    expect(confirm).toHaveBeenCalledTimes(1);
  });
});

describe('DeleteAccountPage', () => {
  function open(signupType: string) {
    const service = { deleteAccount: jasmine.createSpy().and.resolveTo() };
    const x = bare(DeleteAccountPage, [stub(AccountDeletionService, service), stub(AuthService, { user$: of(null), isLoggedIn$: of(true), currentUser: { signupType } })]);
    x.c.ngOnInit();
    return { ...x, service };
  }
  it('needs the word, the password and a last yes', async () => {
    const { c, confirm, service, toast } = open('normal');
    c.confirmation = c.confirmationWord;
    await c.deleteAccount();
    expect(confirm).not.toHaveBeenCalled();
    c.password = 'typed';
    confirm.and.resolveTo(false);
    await c.deleteAccount();
    expect(service.deleteAccount).not.toHaveBeenCalled();
    confirm.and.resolveTo(true);
    service.deleteAccount.and.rejectWith(new AccountDeletionFailed('wrong-password'));
    await c.deleteAccount();
    expect(service.deleteAccount).toHaveBeenCalledOnceWith('typed');
    expect([c.password, c.deleting, toast.presentErrorToast.calls.count()]).toEqual(['', false, 1]);
    c.password = 'typed';
    service.deleteAccount.and.rejectWith(new AccountDeletionFailed('staff')); // already announced elsewhere
    await c.deleteAccount();
    expect(toast.presentErrorToast).toHaveBeenCalledTimes(1);
  });
  it('does not ask a Google account for a password', async () => {
    const { c, service, toast } = open('google');
    c.confirmation = ` ${c.confirmationWord} `;
    await c.deleteAccount();
    expect(service.deleteAccount).toHaveBeenCalledOnceWith(undefined);
    expect(toast.presentSuccessToast).toHaveBeenCalled();
  });
});

describe('DataExportPage', () => {
  it('exports the period chosen, only when the plan allows it', async () => {
    let allowed = false;
    const run = jasmine.createSpy().and.resolveTo('shared');
    const { c, toast } = bare(DataExportPage, [stub(PlanService, { currentPlan$: of(null), hasKnownPermission: () => allowed, getMyPlan: async () => { throw new Error('offline'); } }), stub(DataExportService, { export: run })]);
    await c.ionViewWillEnter();
    await c.run('csv');
    expect(run).not.toHaveBeenCalled();
    allowed = true;
    await c.ionViewWillEnter();
    c.onPeriodChange({ detail: { value: 'all' } });
    await Promise.all([c.run('csv'), c.run('pdf')]);
    expect(run).toHaveBeenCalledOnceWith('csv', 'all');
    expect(toast.presentSuccessToast).toHaveBeenCalledWith('bottom', 'EXPORT.READY_SHARED');
    run.and.resolveTo('cancelled');
    await c.run('pdf');
    expect(toast.presentSuccessToast).toHaveBeenCalledTimes(1);
    for (const [error, key] of [[new NothingToExportError(), 'EXPORT.NOTHING'], [new Error('x'), 'EXPORT.FAILED']] as const) {
      run.and.rejectWith(error);
      await c.run('pdf');
      expect(toast.presentErrorToast.calls.mostRecent().args).toEqual(['bottom', key]);
    }
    expect(c.busy).toBeNull();
  });
});

describe('SmartTrackingPage', () => {
  it('keeps each switch, and moves it back when the phone refuses', async () => {
    const auto = { enabled: () => false, setEnabled: jasmine.createSpy() };
    const summary = { supported: true, settings: () => ({ enabled: false, hour: 20 }), configure: jasmine.createSpy().and.resolveTo(true) };
    const recurring = { remindersOn: () => false, setReminders: jasmine.createSpy().and.resolveTo(true) };
    const native = { refreshSetup: async () => undefined, openAccessSettings: jasmine.createSpy().and.resolveTo(), enableNotifications: jasmine.createSpy().and.resolveTo(), enabled: signal(false) };
    const { c, modal, toast } = bare(SmartTrackingPage, [stub(AutoRecordService, auto), stub(DailySummaryService, summary), stub(RecurringService, recurring), stub(CaptureNativeService, native)]);
    c.ngOnInit();
    c.setAuto(true);
    expect([c.autoOn, auto.setEnabled.calls.mostRecent().args[0]]).toEqual([true, true]);
    await c.setSummary(true, 21);
    expect([c.summaryOn, c.summaryHour, c.hourLabel(21)]).toEqual([true, 21, '9:00 PM']);
    await c.setSummary(false, 21);
    summary.configure.and.resolveTo(false);
    const refused = c.setSummary(true, 21);
    expect(c.summaryOn).toBeTrue(); // the binding sees the move, so it can undo it
    await refused;
    expect(c.summaryOn).toBeFalse();
    recurring.setReminders.and.resolveTo(false);
    const reminder = c.setRemind(true);
    expect(c.remindOn).toBeTrue();
    await reminder;
    expect([c.remindOn, toast.presentErrorToast.calls.count()]).toEqual([false, 2]);
    await c.enableNotifications();
    expect(native.enableNotifications).not.toHaveBeenCalled();
    modal.answers = [{ role: 'confirm' }];
    await c.enableNotifications();
    expect(native.enableNotifications).toHaveBeenCalled();
    await c.openAccess();
  });
});
