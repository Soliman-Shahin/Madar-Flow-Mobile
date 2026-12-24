import {
  Component,
  ChangeDetectionStrategy,
  NgZone,
  OnInit,
  effect,
  inject,
} from '@angular/core';
import { App } from '@capacitor/app';
import { DeviceInfoService } from './core/services/device-info.service';
import { Capacitor } from '@capacitor/core';
import { StatusBar } from '@capacitor/status-bar';
import { BaseComponent } from './shared/base/base.component';
import { DirectionService } from './core/services/direction.service';
import { TranslateService, TranslateModule } from '@ngx-translate/core';
import { OnboardingService } from './core/services/onboarding.service';
import { AppSettingsService } from './core/services/app-settings.service';
import { BiometricService } from './core/services/biometric.service';
import { GoogleAuth } from '@codetrix-studio/capacitor-google-auth';
import { BackupService } from './core/services/backup.service';
import { environment } from '../environments/environment';
import { LayoutComponent } from './layout/pages/layout-component/layout.component';
import { OnboardingComponent } from './shared/components/onboarding/onboarding.component';
import { CaptureNativeService } from 'src/app/core/capture/capture-native.service';
import { AlertController, IonicModule, ModalController } from '@ionic/angular';
import { ledgerDetailSheet } from './shared/ui/sheet/sheet-options';
import { ConsentSheetComponent } from './shared/components/prompt-sheets/consent-sheet.component';
import { takeUntil } from 'rxjs/operators';
import { PushNotificationService } from './core/services/push-notification.service';
import { applyTextZoom } from './core/layout/text-zoom';
import { ShortcutCaptureService } from './core/capture/shortcut-capture.service';
import { DailySummaryService } from './core/summary/daily-summary.service';
import { MoneyService } from './core/money/money.service';
import { LaunchActionService } from './core/launch/launch-action.service';
import { RecurringService } from './core/recurring/recurring.service';
import { BudgetAlertService } from './core/budgets/budget-alert.service';
import { ConnectionService } from './core/services/connection.service';
import { DeviceLockService } from './core/services/device-lock.service';
import { NotificationService } from './core/services/notification.service';
import { NotificationPreferenceService } from './core/services/notification-preference.service';
import { debugLog } from 'src/app/shared/utils/debug-log.util';
import { TelemetryService } from './core/services/telemetry.service';
import { ReceiptUpgradeService } from './core/receipts/receipt-upgrade.service';
import { ReceiptSyncService } from './core/receipts/receipt-sync.service';

@Component({
  selector: 'app-root',
  templateUrl: 'app.component.html',
  styleUrls: ['app.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: true,
  imports: [LayoutComponent, OnboardingComponent, IonicModule, TranslateModule],
})
export class AppComponent extends BaseComponent implements OnInit {
  private lockState = false;
  /** The lock screen is up. The widget's request waits for it to come down (see LaunchActionService). */
  get isLocked(): boolean {
    return this.lockState;
  }
  set isLocked(value: boolean) {
    this.lockState = value;
    this.launchAction.setLocked(value);
    this.shortcutCapture.setLocked(value);
  }
  private isAuthenticating = false;
  private deviceLockUnsubscribe?: () => Promise<void>;
  private backgroundedAt: number | null = null;
  private readonly appSettings = inject(AppSettingsService);
  private readonly telemetry = inject(TelemetryService);
  private readonly receiptUpgrade = inject(ReceiptUpgradeService);
  private readonly receiptSync = inject(ReceiptSyncService);
  private readonly alertController = inject(AlertController);
  private consentPromptScheduled = false;
  private readonly modalController = inject(ModalController);
  private consentAlert: HTMLIonModalElement | null = null;

  private readonly dailySummary = inject(DailySummaryService);
  private readonly budgetAlerts = inject(BudgetAlertService);
  private readonly recurring = inject(RecurringService);
  private readonly money = inject(MoneyService);
  private readonly launchAction = inject(LaunchActionService);
  private readonly captureNative = inject(CaptureNativeService);
  private readonly shortcutCapture = inject(ShortcutCaptureService);

  constructor(
    private zone: NgZone,
    private translate: TranslateService,
    private directionService: DirectionService,
    public onboardingService: OnboardingService,
    private biometricService: BiometricService,
    private backupService: BackupService,
    private pushNotificationService: PushNotificationService,
    private connectionService: ConnectionService,
    private deviceLockService: DeviceLockService,
    private notificationService: NotificationService,
    private notificationPreferenceService: NotificationPreferenceService
  ) {
    super();
    this.translate.setDefaultLang('en');
    void inject(DeviceInfoService).init();
    void this.captureNative.init();
    void this.launchAction.init();
    void this.shortcutCapture.init();
    // The branded splash (index.html) goes away when the saved session has been
    // looked for, so neither the signed-out welcome nor an empty frame shows.
    effect(() => {
      if (this.authService.sessionRestored()) {
        (
          window as unknown as { __mfSplash?: { release(): void } }
        ).__mfSplash?.release();
      }
    });
  }

  override ngOnInit(): void {
    super.ngOnInit();
    applyTextZoom();
    window.addEventListener('resize', () => applyTextZoom());
    this.connectionService.initialize();
    // Dashboard-managed content (support, legal, notices). Never blocks startup.
    void this.appSettings.refresh();
    this.authService.user$.pipe(takeUntil(this.destroy$)).subscribe((user) => {
      if (user) {
        this.telemetry.trackAppOpen();
        void this.telemetry.flush();
        this.scheduleTelemetryConsentPrompt();
        this.notificationService.startRealtime();
        this.dailySummary.start();
        this.budgetAlerts.start();
        this.recurring.start();
        this.money.start();
        // a widget tap that arrived before the sign-in finished opens the form now
        void this.launchAction.tryRun();
        void this.shortcutCapture.tryRun();
        void this.captureNative.drain();
        // device-read receipts get re-read by the online reader when possible
        this.receiptUpgrade.start();
        // receipts (items and pictures) follow the account to any device
        this.receiptSync.start();
        void this.notificationPreferenceService
          .load()
          .subscribe({ error: () => undefined });
      } else {
        this.notificationService.clearForOwner();
        this.dailySummary.stop();
        this.budgetAlerts.stop();
        this.recurring.stop();
        this.money.stop();
        this.launchAction.clear();
        this.shortcutCapture.clear();
        this.notificationPreferenceService.clearForOwner();
        // The consent question belongs to a signed-in session; don't leave it
        // blocking the sign-in screen after a logout.
        void this.consentAlert?.dismiss();
        this.consentAlert = null;
        this.consentPromptScheduled = false;
      }
    });
    if (Capacitor.isNativePlatform()) {
      StatusBar.setOverlaysWebView({ overlay: true }).catch(console.warn);
    }

    // Initialize GoogleAuth for web/development
    this.initializeGoogleAuth();

    // Initialize Google Drive for Backup
    this.initializeGoogleDrive();

    // Check biometric on startup
    this.checkBiometric();
    if (Capacitor.isNativePlatform()) {
      void this.deviceLockService
        .listen(() => {
          // Same rule as a cold start (TokenService only locks a restored session when the app
          // lock is enabled): lock on device lock only if the user turned the app lock on in
          // Settings. Without this, a user who never enabled it was asked for a biometric, and
          // on a device with no biometric available the app stayed on the lock screen.
          if (
            this.biometricService.isEnabled &&
            (this.tokenService.hasRestoredSession() ||
              this.authService.isLoggedIn)
          ) {
            this.isLocked = true;
            this.tokenService.requireBiometricUnlock();
            this.cdr.markForCheck();
          }
        })
        .then((unsubscribe) => {
          this.deviceLockUnsubscribe = unsubscribe;
        });
    }

    if (Capacitor.isNativePlatform()) {
      void this.pushNotificationService.initializeIfEnabled().then(() => {
        this.authService.user$
          .pipe(takeUntil(this.destroy$))
          .subscribe((user) => {
            if (user) {
              void this.pushNotificationService.initializeIfEnabled();
            }
          });
      });
    }

    // Record only genuine application backgrounding. Native biometric dialogs
    // can emit pause/resume; those must not start or reset the grace period.
    App.addListener('pause', () => {
      if (!this.isAuthenticating) this.backgroundedAt = Date.now();
      void this.telemetry.flush();
    });

    // Check on resume
    App.addListener('resume', () => {
      void this.appSettings.refresh();
      this.telemetry.trackAppOpen();
      if (this.isAuthenticating) return;
      // Ignore resume if it happened within 2 seconds of a biometric prompt finishing.
      // This prevents the infinite loop caused by the biometric dialog itself triggering a pause/resume cycle.
      if (Date.now() - this.biometricService.lastBiometricTime < 2000) {
        return;
      }
      if (
        this.backgroundedAt !== null &&
        Date.now() - this.backgroundedAt < this.biometricService.lockTimeoutMs
      ) {
        this.backgroundedAt = null;
        return;
      }
      this.backgroundedAt = null;
      void this.checkBiometric();
    });

    // Handle OAuth and the narrowly-scoped password-reset deep link.
    const handleNativeUrl = (event: { url: string }) => {
      try {
        const url = event?.url || '';
        const parsed = new URL(url);
        if (parsed.protocol === 'madarflow:' && parsed.hostname === 'auth') {
          const token =
            parsed.pathname === '/reset-password'
              ? parsed.searchParams.get('token')
              : null;
          if (token) {
            this.zone.run(
              () =>
                void this.router.navigate(['/auth/reset-password'], {
                  queryParams: { token },
                })
            );
          }
          return;
        }
      } catch (err) {
        this.handleError('Failed to parse deep link.', err, true);
      }
    };
    App.addListener('appUrlOpen', handleNativeUrl);
    void App.getLaunchUrl().then((event) => {
      if (event?.url) handleNativeUrl(event);
    });
  }

  override ngOnDestroy(): void {
    void this.deviceLockUnsubscribe?.();
    super.ngOnDestroy();
  }

  private initializeGoogleAuth() {
    try {
      // Initialize GoogleAuth for web platform
      GoogleAuth.initialize({
        clientId:
          '353235771010-hrhbu0k5v93qbjqpuirdh4pcatb1sdvg.apps.googleusercontent.com',
        scopes: ['profile', 'email'],
        grantOfflineAccess: true,
      });
      debugLog('✅ GoogleAuth initialized successfully');
    } catch (error) {
      console.warn(
        '⚠️ GoogleAuth initialization failed (normal on native):',
        error
      );
    }
  }

  private async initializeGoogleDrive() {
    try {
      if (
        environment.googleDriveClientId &&
        environment.googleDriveClientId !==
          'YOUR_CLIENT_ID_HERE.apps.googleusercontent.com'
      ) {
        await this.backupService.initializeGoogleDrive(
          environment.googleDriveClientId
        );
        debugLog('✅ Google Drive initialized successfully');
      } else {
        console.warn(
          '⚠️ Google Drive Client ID not configured. Please add it to environment files.'
        );
      }
    } catch (error) {
      console.error('❌ Failed to initialize Google Drive:', error);
    }
  }

  /**
   * Ask once, after sign-in, whether the user wants to share anonymous usage
   * data. Either answer is final until they change it in Settings.
   */
  private scheduleTelemetryConsentPrompt(): void {
    if (this.consentPromptScheduled || !this.telemetry.needsPrompt) return;
    this.consentPromptScheduled = true;
    setTimeout(async () => {
      if (!this.telemetry.needsPrompt || this.isLocked || !this.authService.isLoggedIn) {
        this.consentPromptScheduled = false;
        return;
      }
      // Never stack two dialogs (e.g. the first-run currency picker): wait
      // for the open one to close, then ask.
      if ((await this.modalController.getTop()) || (await this.alertController.getTop())) {
        this.consentPromptScheduled = false;
        this.scheduleTelemetryConsentPrompt();
        return;
      }
      const modal = await this.modalController.create({
        component: ConsentSheetComponent,
        backdropDismiss: false,
        ...ledgerDetailSheet(),
      });
      this.consentAlert = modal;
      await modal.present();
      const { data, role } = await modal.onDidDismiss<boolean>();
      this.consentAlert = null;
      // Only a real answer counts; a dismissal (e.g. on logout) asks again later.
      if (role === 'answer') void this.telemetry.setConsent(data === true);
    }, 4000);
  }

  async checkBiometric() {
    if (this.isAuthenticating) return;
    if (Date.now() - this.biometricService.lastBiometricTime < 2000) return;

    const requiresUnlock = this.tokenService.isBiometricUnlockRequired();
    const hasSession =
      this.tokenService.hasRestoredSession() || this.authService.isLoggedIn;
    if (
      !Capacitor.isNativePlatform() ||
      !hasSession ||
      (!this.biometricService.isEnabled && !requiresUnlock)
    )
      return true;
    this.isLocked = true;
    this.isAuthenticating = true;

    if (
      (this.biometricService.isEnabled || requiresUnlock) &&
      (await this.biometricService.isAvailable())
    ) {
      this.isLocked = true;
      this.cdr.markForCheck();

      // Small delay to ensure UI updates
      setTimeout(async () => {
        try {
          const authenticated = await this.biometricService.verifyIdentity();
          if (authenticated) {
            this.tokenService.unlockBiometricSession();
            this.isLocked = false;
            this.backgroundedAt = null;
            void this.authService.renewIfNeeded().catch(() => undefined);
          }
        } catch (e) {
          console.error('Biometric check failed', e);
        } finally {
          this.isAuthenticating = false;
          this.cdr.markForCheck();
        }
      }, 100);
    } else {
      this.isAuthenticating = false;
      this.cdr.markForCheck();
    }
    return false;
  }
}
