import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IonicModule } from '@ionic/angular';
import { TranslateModule } from '@ngx-translate/core';
import { Observable } from 'rxjs';
import { ApiService } from 'src/app/core/services/api.service';
import { invalidateHttpCache } from 'src/app/core/interceptors/cache.interceptor';
import { BaseComponent } from 'src/app/shared/base/base.component';

interface TwoFactorStatus {
  enabled: boolean;
  available: boolean;
  required: boolean;
  passwordRequired: boolean;
  recoveryCodesLeft: number;
}

@Component({
  selector: 'app-security-page',
  standalone: true,
  imports: [IonicModule, TranslateModule, RouterLink, FormsModule],
  templateUrl: './security.page.html',
  styleUrls: ['./security.page.scss'],
})
export class SecurityPage extends BaseComponent implements OnInit {
  private readonly api = inject(ApiService);

  status: TwoFactorStatus | null = null;
  loadFailed = false;
  busy = false;
  errorKey = '';
  password = '';
  otp = '';
  setupData: { secret: string; otpauthUrl: string } | null = null;
  recoveryCodes: string[] = [];
  copied = '';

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
      }),
      (data) => {
        this.password = '';
        this.setupData = data;
      },
      'TWO_FACTOR.WRONG_PASSWORD'
    );
  }

  enable(): void {
    this.run(
      this.api.post<{ recoveryCodes: string[] }>('/user/2fa/enable', {
        otp: this.otp.trim(),
      }),
      (data) => {
        this.setupData = null;
        this.recoveryCodes = data.recoveryCodes;
        this.load();
      }
    );
  }

  regenerate(): void {
    this.run(
      this.api.post<{ recoveryCodes: string[] }>('/user/2fa/recovery-codes', {
        otp: this.otp.trim(),
      }),
      (data) => {
        this.recoveryCodes = data.recoveryCodes;
        this.load();
      }
    );
  }

  disable(): void {
    this.run(
      this.api.post('/user/2fa/disable', { otp: this.otp.trim() }),
      () => {
        this.recoveryCodes = [];
        this.load();
      }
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

  private run<T>(
    request: Observable<T>,
    done: (data: T) => void,
    rejectedKey = 'TWO_FACTOR.ERROR_INVALID_CODE'
  ): void {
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
      error: (error: { status?: number }) => {
        this.busy = false;
        this.errorKey =
          error?.status === 422
            ? rejectedKey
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
