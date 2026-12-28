import { AppVersionService } from 'src/app/core/services/app-version.service';
import { Capacitor } from '@capacitor/core';
import { NativeBridge } from 'src/app/core/capture/capture-native.service';
import { Component, OnInit, inject } from '@angular/core';
import { BaseComponent } from 'src/app/shared/base/base.component';
import { BiometricService } from 'src/app/core/services/biometric.service';
import { TelemetryService } from 'src/app/core/services/telemetry.service';
import { ReceiptPrefsService } from 'src/app/core/receipts/receipt-prefs.service';
import { BiometricSignInService } from 'src/app/modules/auth/services/biometric-signin.service';
import { AlertController, IonicModule, IonSelect } from '@ionic/angular';
import { AuthService } from 'src/app/modules/auth/services/auth.service';
import { User } from 'src/app/modules/auth/models';
import { TranslateModule } from '@ngx-translate/core';
import { RouterModule } from '@angular/router';
import { PushNotificationService } from 'src/app/core/services/push-notification.service';
import { CacheService } from 'src/app/core/services/cache.service';
import { takeUntil } from 'rxjs/operators';
import { clearHttpCache } from 'src/app/core/interceptors/cache.interceptor';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { UserProfile } from 'src/app/modules/profile/models/profile.model';
import { BRAND } from 'src/app/config/brand.config';
import { PlanService } from 'src/app/core/services/plan.service';
import { DriveBackupService } from 'src/app/core/services/drive-backup.service';
import { OrbitLinesComponent } from 'src/app/shared/ui/orbit-lines/orbit-lines.component';

@Component({
  selector: 'app-settings-list',
  templateUrl: './settings-list.component.html',
  styleUrls: ['./settings-list.component.scss'],
  standalone: true,
  imports: [IonicModule, TranslateModule, RouterModule, OrbitLinesComponent],
})
export class SettingsListComponent extends BaseComponent implements OnInit {
  readonly brand = BRAND;
  readonly appVersion = inject(AppVersionService);
  /** The home-screen widget exists on Android only. */
  readonly widgetSupported = Capacitor.getPlatform() === 'android';
  /** Smart tracking is the phone's notifications and reminders, which only Android has so far: elsewhere its page would be empty. */
  /** On an iPhone the way in is a Shortcut of the person's own (see ShortcutsPage). */
  readonly shortcutsSupported = Capacitor.getPlatform() === 'ios';
  readonly smartTrackingSupported = Capacitor.getPlatform() === 'android';
  /** Asks the launcher to offer the quick-add widget; if it cannot, says how to add it by hand. */
  async addWidget(): Promise<void> {
    let requested = false;
    try {
      requested = (await NativeBridge.requestPinWidget()).requested;
    } catch {
      requested = false;
    }
    if (!requested) {
      await this.toastService.presentInfoToast('bottom', this.translateService.instant('WIDGET.MANUAL'));
    }
  }

  biometricAvailable = false;
  biometricSignInAvailable = false;
  biometricEnabled = false;
  biometricSignInEnabled = false;

  currentLanguage = 'en';
  selectedTheme = 'auto';
  lockTimeoutMs = 30_000;
  readonly lockTimeouts = [
    { value: 0, label: 'SETTINGS.LOCK_TIMEOUT_IMMEDIATELY' },
    { value: 30_000, label: 'SETTINGS.LOCK_TIMEOUT_30S' },
    { value: 60_000, label: 'SETTINGS.LOCK_TIMEOUT_1M' },
    { value: 300_000, label: 'SETTINGS.LOCK_TIMEOUT_5M' },
  ];
  notificationsEnabled = true;
  notificationStatus = 'SETTINGS.NOTIFICATIONS_UNAVAILABLE';

  currentUser: User | null = null;
  profile: UserProfile | null = null;

  get displayName(): string {
    return (
      this.profile?.username ||
      this.currentUser?.username ||
      this.currentUser?.fullName ||
      this.translateService.instant('MOBILE_UI.ACCOUNT')
    );
  }

  get displayEmail(): string {
    return this.profile?.email || this.currentUser?.email || '';
  }

  /** One or two letters for the avatar fallback. */
  get initials(): string {
    const source = (
      this.profile?.username ||
      this.currentUser?.username ||
      this.currentUser?.fullName ||
      this.displayEmail ||
      ''
    ).trim();
    if (!source) return '';
    const words = source.split(/[\s@._-]+/).filter(Boolean);
    const letters =
      words.length > 1 ? words[0][0] + words[1][0] : source.slice(0, 1);
    return letters.toUpperCase();
  }
  avatarFailed = false;

  languages = [
    { code: 'en', name: 'English', flag: '🇺🇸' },
    { code: 'ar', name: 'العربية', flag: '🇸🇦' },
  ];

  themes = [
    { value: 'light', label: 'SETTINGS.THEME_LIGHT' },
    { value: 'dark', label: 'SETTINGS.THEME_DARK' },
    { value: 'auto', label: 'SETTINGS.THEME_AUTO' },
  ];

  private biometricService = inject(BiometricService);
  private telemetry = inject(TelemetryService);
  telemetryEnabled = false;
  private receiptPrefs = inject(ReceiptPrefsService);
  receiptsOnline = this.receiptPrefs.onlineAllowed;
  private biometricSignInService = inject(BiometricSignInService);
  private pushNotificationService = inject(PushNotificationService);
  private profileService = inject(ProfileService);
  private alertController = inject(AlertController);

  private readonly planService = inject(PlanService);
  private readonly driveBackup = inject(DriveBackupService);
  planName = '';
  categoryCount: number | null = null;

  get languageName(): string {
    return this.languages.find((l) => l.code === this.currentLanguage)?.name ?? '';
  }

  get themeLabel(): string {
    return this.themes.find((t) => t.value === this.selectedTheme)?.label ?? 'SETTINGS.THEME_AUTO';
  }

  /** The day of the last Drive copy made from this phone; '' where there is none. */
  get lastCopy(): string {
    const at = this.driveBackup.state()?.lastAt;
    if (!at) return '';
    return new Intl.DateTimeFormat(this.currentLang || 'en', { day: 'numeric', month: 'long', numberingSystem: 'latn' }).format(new Date(at));
  }

  /** The tab stays alive, so the tiles are refreshed every time it is opened. */
  ionViewWillEnter(): void {
    if (this.driveBackup.supported) this.driveBackup.load();
    void this.planService.getMyPlan().catch(() => undefined); // offline keeps the last one
    this.categoryService
      .getCategories({ skip: 0, limit: 100, sort: 'createdAt' })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (response: any) => {
          const list = Array.isArray(response) ? response : response?.data?.data ?? response?.data;
          this.categoryCount = Array.isArray(list) ? list.length : null;
          this.cdr.markForCheck();
        },
        error: () => undefined,
      });
  }

  constructor() {
    super();
  }

  override async ngOnInit() {
    super.ngOnInit();

    // Subscribe to current user changes
    this.authService.user$.pipe(takeUntil(this.destroy$)).subscribe((user) => {
      this.currentUser = user;
      this.cdr.markForCheck();
    });
    this.profileService.profile$
      .pipe(takeUntil(this.destroy$))
      .subscribe((profile) => {
        this.profile = profile;
        this.avatarFailed = false;
        this.cdr.markForCheck();
      });

    this.planService.currentPlan$.pipe(takeUntil(this.destroy$)).subscribe((plan) => {
      this.planName = plan?.plan?.name ?? '';
      this.cdr.markForCheck();
    });

    await this.loadSettings();
  }

  onAvatarError(): void {
    this.avatarFailed = true;
  }

  onAvatarLoad(): void {
    this.avatarFailed = false;
  }

  async loadSettings() {
    this.biometricAvailable = await this.biometricService.isAvailable();
    this.biometricSignInAvailable =
      await this.biometricSignInService.isAvailable();
    this.biometricEnabled = this.biometricService.isEnabled;
    this.telemetryEnabled = this.telemetry.isEnabled;
    this.lockTimeoutMs = this.biometricService.lockTimeoutMs;
    this.biometricSignInEnabled = this.biometricSignInAvailable
      ? await this.biometricSignInService.hasEnrollment()
      : false;
    this.currentLanguage = this.currentLang;
    this.selectedTheme = this.themeService.getPreference();
    const notificationPermission =
      await this.pushNotificationService.getCurrentPermissionState();
    this.notificationsEnabled =
      localStorage.getItem('notifications') !== 'false' &&
      notificationPermission === 'granted';
    this.notificationStatus =
      notificationPermission === 'unavailable'
        ? 'SETTINGS.NOTIFICATIONS_UNAVAILABLE'
        : notificationPermission === 'denied'
        ? 'SETTINGS.NOTIFICATIONS_PERMISSION_DENIED_SHORT'
        : this.notificationsEnabled
        ? 'SETTINGS.NOTIFICATIONS_ENABLED'
        : 'SETTINGS.NOTIFICATIONS_DISABLED';
    this.cdr.markForCheck();
  }

  async toggleBiometric(event: any) {
    const isEnabled = event.detail.checked;

    if (isEnabled) {
      if (!this.authService.isLoggedIn) {
        event.target.checked = false;
        return;
      }
      const verified = await this.biometricService.verifyIdentity();
      if (verified) {
        await this.biometricService.setEnabled(true);
        this.biometricEnabled = true;
        this.telemetry.track('biometric_enabled');
      } else {
        event.target.checked = false;
        this.biometricEnabled = false;
        this.toastService.presentErrorToast(
          'bottom',
          this.translateService.instant('SETTINGS.BIOMETRIC_FAILED')
        );
      }
    } else {
      await this.biometricService.setEnabled(false);
      this.biometricEnabled = false;
    }
    this.cdr.markForCheck();
  }

  onLockTimeoutChange(event: any): void {
    const ms = Number(event.detail.value);
    this.biometricService.setLockTimeoutMs(ms);
    this.lockTimeoutMs = this.biometricService.lockTimeoutMs;
    this.cdr.markForCheck();
  }

  override changeLanguage(lang?: string): void {
    const newLang = lang || (this.currentLang === 'ar' ? 'en' : 'ar');
    super.changeLanguage(newLang);
    this.currentLanguage = newLang;
    this.cdr.markForCheck();
  }

  /** Language whose translations are loaded; re-keys the settings lists. */
  renderLang = '';

  protected override onLanguageChanged(lang: string): void {
    this.currentLanguage = lang;
    this.renderLang = lang;
    this.cdr.markForCheck();
  }

  /** Lets the whole row open its select, not just the value on the end. */
  openSelect(select: IonSelect, event: Event): void {
    if ((event.target as HTMLElement | null)?.closest('ion-select')) return;
    select.open(event as UIEvent);
  }

  onLanguageChange(event: any) {
    const lang = event.detail.value;
    this.changeLanguage(lang);
  }

  onThemeChange(event: any) {
    const theme = event.detail.value;
    this.selectedTheme = theme;

    this.themeService.setTheme(theme);
    this.cdr.markForCheck();
  }

  async toggleNotifications(event: any) {
    const requestedEnabled = !!event.detail.checked;
    try {
      if (requestedEnabled) {
        const permission = await this.pushNotificationService.enable();
        this.notificationsEnabled = permission === 'granted';
        if (!this.notificationsEnabled) throw new Error('permission');
      } else {
        await this.pushNotificationService.disable();
        this.notificationsEnabled = false;
      }
    } catch {
      this.notificationsEnabled = false;
      event.target.checked = false;
      this.toastService.presentErrorToast(
        'bottom',
        this.translateService.instant(
          'SETTINGS.NOTIFICATIONS_PERMISSION_DENIED'
        )
      );
    }
    this.cdr.markForCheck();
  }

  async toggleBiometricSignIn(event: any) {
    const enabled = !!event.detail.checked;
    if (enabled) {
      if (!this.authService.isLoggedIn || !this.biometricSignInAvailable) {
        event.target.checked = false;
        return;
      }
      this.biometricSignInEnabled = await this.enrollBiometricSignIn();
      event.target.checked = this.biometricSignInEnabled;
    } else {
      try {
        await this.biometricSignInService.revoke();
        this.biometricSignInEnabled = false;
      } catch {
        event.target.checked = true;
        this.toastService.presentErrorToast(
          'bottom',
          this.translateService.instant(
            'SETTINGS.BIOMETRIC_SIGNIN_REVOKE_FAILED'
          )
        );
      }
    }
    this.cdr.markForCheck();
  }

  /** An older session has to give the password before a fingerprint is saved. */
  private async enrollBiometricSignIn(password?: string): Promise<boolean> {
    try {
      await this.biometricSignInService.enroll(
        'This device',
        'android',
        this.authService.getCurrentUserId() || undefined,
        password
      );
      return true;
    } catch (error: any) {
      const code = error?.error?.error?.code;
      if (code === 'REAUTH_REQUIRED' || code === 'INVALID_PASSWORD') {
        const typed = await this.askPassword(code === 'INVALID_PASSWORD');
        return typed ? this.enrollBiometricSignIn(typed) : false;
      }
      this.toastService.presentErrorToast(
        'bottom',
        this.translateService.instant('SETTINGS.BIOMETRIC_SIGNIN_FAILED')
      );
      return false;
    }
  }

  private async askPassword(wrong: boolean): Promise<string | undefined> {
    const t = (key: string) => this.translateService.instant(key);
    const alert = await this.alertController.create({
      header: t('TWO_FACTOR.CONFIRM_IDENTITY'),
      message: t(
        wrong
          ? 'TWO_FACTOR.WRONG_PASSWORD'
          : 'TWO_FACTOR.PASSWORD_FOR_FINGERPRINT'
      ),
      inputs: [
        {
          name: 'password',
          type: 'password',
          placeholder: t('AUTH.PASSWORD'),
          attributes: { autocomplete: 'current-password' },
        },
      ],
      buttons: [
        { text: t('COMMON.CANCEL'), role: 'cancel' },
        { text: t('TWO_FACTOR.CONFIRM'), role: 'confirm' },
      ],
    });
    await alert.present();
    const { role, data } = await alert.onDidDismiss();
    return role === 'confirm' ? data?.values?.password || undefined : undefined;
  }

  toggleReceiptsOnline(event: any): void {
    const on = !!event?.detail?.checked;
    this.receiptPrefs.onlineReading = on ? 'on' : 'off';
    this.receiptsOnline = on;
  }

  async toggleTelemetry(event: any): Promise<void> {
    const enabled = !!event.detail.checked;
    if (enabled === this.telemetry.isEnabled) return;
    await this.telemetry.setConsent(enabled);
    this.telemetryEnabled = this.telemetry.isEnabled;
    this.cdr.markForCheck();
  }

  navigateToBackup() {
    this.router.navigate(['/settings/backup']);
  }

  navigateToExport() {
    this.router.navigate(['/settings/export']);
  }

  navigateToSync() {
    this.router.navigate(['/settings/sync']);
  }

  navigateToProfile() {
    this.router.navigate(['/profile']);
  }

  navigateToSubscription() {
    const params: any = {};
    params.from = 'settings';
    this.router.navigate(['/subscription'], { queryParams: params });
  }

  async clearCache() {
    const confirmed = await this.alertService.showConfirm({
      title: this.translateService.instant('SETTINGS.CLEAR_CACHE_TITLE'),
      message: this.translateService.instant('SETTINGS.CLEAR_CACHE_MESSAGE'),
    });

    if (confirmed) {
      this.cacheService.clear();
      clearHttpCache();

      this.toastService.presentSuccessToast(
        'bottom',
        this.translateService.instant('SETTINGS.CACHE_CLEARED')
      );
      this.cdr.markForCheck();
    }
  }

  private cacheService = inject(CacheService);
}
