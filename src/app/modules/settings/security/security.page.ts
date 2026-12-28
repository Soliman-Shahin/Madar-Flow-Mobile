import { Component, OnInit, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { HttpHeaders } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { IonicModule } from '@ionic/angular';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Observable } from 'rxjs';
import { ApiService } from 'src/app/core/services/api.service';
import { invalidateHttpCache } from 'src/app/core/interceptors/cache.interceptor';
import { AuthService } from 'src/app/modules/auth/services/auth.service';
import { BiometricSignInService } from 'src/app/modules/auth/services/biometric-signin.service';
import { TokenService } from 'src/app/modules/auth/services/token.service';
import { BaseComponent } from 'src/app/shared/base/base.component';
import { digitsOnly } from 'src/app/shared/utils/typed-amount';

interface TwoFactorStatus {
  enabled: boolean;
  available: boolean;
  required: boolean;
  passwordRequired: boolean;
  recoveryCodesLeft: number;
  trustedDevices?: { label?: string; createdAt: string; expiresAt: string }[];
}

/** The page says what went wrong itself: no second message over it. */
const SILENT = { headers: new HttpHeaders({ 'X-Silent-Error': 'true' }) };

/** Changing an enabled factor: ask for proof first. */
type Action = 'codes' | 'off';

@Component({
  selector: 'app-security-page',
  standalone: true,
  imports: [IonicModule, TranslateModule, RouterLink, FormsModule, DatePipe],
  templateUrl: './security.page.html',
  styleUrls: ['./security.page.scss'],
})
export class SecurityPage extends BaseComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly fingerprint = inject(BiometricSignInService);
  private readonly translate = inject(TranslateService);
  private readonly tokens = inject(TokenService);

  status: TwoFactorStatus | null = null;
  loadFailed = false;
  busy = false;
  errorKey = '';
  password = '';
  otp = '';
  setupData: { secret: string; otpauthUrl: string } | null = null;
  setupStep: 1 | 2 | 3 = 1;
  recoveryCodes: string[] = [];
  codesSaved = false;
  action: Action | null = null;
  copied = '';
  /** Turning two-factor on removed this phone's fingerprint: offer it back. */
  restoreFingerprint = false;
  private hadFingerprint = false;
  private setupPassword = '';

  override ngOnInit(): void {
    super.ngOnInit();
    this.load();
  }

  load(): void {
    // never from the response cache: what was just changed must show at once
    invalidateHttpCache('/user/2fa/status');
    this.loadFailed = false;
    this.api.get<TwoFactorStatus>('/user/2fa/status').subscribe({
      next: (status) => {
        this.status = status;
        this.cdr.markForCheck();
      },
      error: () => {
        this.loadFailed = true;
        this.cdr.markForCheck();
      },
    });
  }

  begin(): void {
    this.run(
      this.api.post<{ secret: string; otpauthUrl: string }>('/user/2fa/setup', {
        password: this.password,
      }, SILENT),
      (data) => {
        this.setupPassword = this.password;
        this.password = '';
        this.setupStep = 1;
        this.setupData = data;
      }
    );
  }

  goTo(step: 1 | 2 | 3): void {
    this.setupStep = step;
    this.otp = '';
    this.errorKey = '';
    this.copied = '';
  }

  cancelSetup(): void {
    this.setupData = null;
    this.setupPassword = '';
    this.otp = '';
    this.errorKey = '';
  }

  /** The sixth digit confirms by itself. */
  onSetupCode(value: string): void {
    this.otp = digitsOnly(value);
    if (/^\d{6}$/.test(this.otp)) void this.enable();
  }

  async enable(): Promise<void> {
    if (this.busy) return;
    // read before the server revokes it
    this.hadFingerprint = await this.fingerprint.hasEnrollment();
    this.run(
      this.api.post<{ recoveryCodes: string[] }>('/user/2fa/enable', {
        otp: this.otp.trim(),
      }, SILENT),
      (data) => {
        this.setupData = null;
        this.showCodes(data.recoveryCodes);
        if (this.hadFingerprint) void this.fingerprint.clearLocalEnrollment();
      }
    );
  }

  finishCodes(): void {
    if (!this.codesSaved) return;
    this.recoveryCodes = [];
    this.restoreFingerprint = this.hadFingerprint;
    this.hadFingerprint = false;
  }

  /** The codes are shown once: leaving without them can lock the person out later. */
  async confirmLeave(): Promise<boolean> {
    if (!this.recoveryCodes.length || this.codesSaved || !this.tokens.getAccessToken()) return true;
    return this.alertService.showConfirm({
      title: this.translate.instant('TWO_FACTOR.LEAVE_TITLE'),
      message: this.translate.instant('TWO_FACTOR.LEAVE_MESSAGE'),
      cancelText: this.translate.instant('TWO_FACTOR.LEAVE_STAY'),
      confirmText: this.translate.instant('TWO_FACTOR.LEAVE'),
      cssClass: 'alert-delete',
    });
  }

  async enableFingerprint(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.errorKey = '';
    try {
      await this.fingerprint.enroll(
        'This device',
        'android',
        this.auth.getCurrentUserId() || undefined,
        this.setupPassword || undefined
      );
      this.dismissFingerprint();
    } catch {
      this.errorKey = 'TWO_FACTOR.FINGERPRINT_FAILED';
    }
    this.busy = false;
    this.cdr.markForCheck();
  }

  dismissFingerprint(): void {
    this.restoreFingerprint = false;
    this.setupPassword = '';
    this.errorKey = '';
  }

  ask(action: Action | null): void {
    this.action = action;
    this.password = '';
    this.otp = '';
    this.errorKey = '';
  }

  confirm(): void {
    const body = { otp: digitsOnly(this.otp.trim()), password: this.password };
    if (this.action === 'off') {
      this.run(this.api.post('/user/2fa/disable', body, SILENT), () => {
        this.ask(null);
        this.load();
      });
      return;
    }
    this.run(
      this.api.post<{ recoveryCodes: string[] }>(
        '/user/2fa/recovery-codes',
        body,
        SILENT
      ),
      (data) => {
        this.ask(null);
        this.showCodes(data.recoveryCodes);
      }
    );
  }

  forgetDevices(): void {
    this.run(this.api.post('/user/2fa/trusted-devices/forget', {}, SILENT), () =>
      this.load()
    );
  }

  /** Android and iOS hand an otpauth: address to the authenticator app. */
  openAuthenticator(): void {
    const url = this.setupData?.otpauthUrl;
    if (url?.startsWith('otpauth://')) window.location.href = url;
  }

  copy(text: string): void {
    navigator.clipboard
      ?.writeText(text)
      .then(() => {
        this.copied = text;
        this.cdr.markForCheck();
      })
      .catch(() => undefined);
  }

  /** The share sheet on a phone (password manager, files), a text file elsewhere. */
  saveCodes(): void {
    const text = `${this.translate.instant('TWO_FACTOR.CODES_TITLE')}\n\n${this.recoveryCodes.join('\n')}`;
    if (Capacitor.isNativePlatform()) {
      void Share.share({ text }).catch(() => undefined);
      return;
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    link.download = 'madar-flow-recovery-codes.txt';
    link.click();
    URL.revokeObjectURL(link.href);
  }

  private showCodes(codes: string[]): void {
    this.recoveryCodes = codes;
    this.codesSaved = false;
    this.load();
  }

  private run<T>(request: Observable<T>, done: (data: T) => void): void {
    if (this.busy) return;
    this.busy = true;
    this.errorKey = '';
    this.copied = '';
    request.subscribe({
      next: (data) => {
        this.busy = false;
        this.otp = '';
        done(data);
        this.cdr.markForCheck();
      },
      error: (error: { status?: number; error?: any }) => {
        this.busy = false;
        this.otp = '';
        const code = error?.error?.error?.code;
        this.errorKey =
          code === 'INVALID_PASSWORD'
            ? 'TWO_FACTOR.WRONG_PASSWORD'
            : error?.status === 422
            ? 'TWO_FACTOR.ERROR_INVALID_CODE'
            : error?.status === 403
            ? 'TWO_FACTOR.REAUTH'
            : error?.status === 429
            ? 'TWO_FACTOR.ERROR_LOCKED'
            : 'TWO_FACTOR.FAILED';
        this.cdr.markForCheck();
      },
    });
  }
}
