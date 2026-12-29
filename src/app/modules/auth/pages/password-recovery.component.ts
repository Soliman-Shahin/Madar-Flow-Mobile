import {
  Component,
  ChangeDetectionStrategy,
  inject,
  signal,
} from '@angular/core';
import {
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
  AbstractControl,
  ValidationErrors,
} from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { IonicModule } from '@ionic/angular';
import { TranslateModule } from '@ngx-translate/core';
import { finalize } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { BiometricSignInService } from '../services/biometric-signin.service';
import { BRAND } from 'src/app/config/brand.config';
import { passwordStrength } from 'src/app/shared/utils/password-strength';

const same = (control: AbstractControl): ValidationErrors | null =>
  control.get('password')?.value === control.get('confirm')?.value
    ? null
    : { mismatch: true };

@Component({
  selector: 'app-forgot-password',
  standalone: true,
  imports: [IonicModule, ReactiveFormsModule, RouterLink, TranslateModule],
  template: `<ion-content class="mf-auth-content">
    <div class="mf-auth mf-auth--display">
      <div class="mf-auth__top">
        <span class="mf-auth__brand">
          <a
            routerLink="/auth/login"
            class="mf-auth__back"
            [attr.aria-label]="'AUTH.BACK_TO_LOGIN' | translate"
            ><ion-icon name="chevron-back" aria-hidden="true"></ion-icon
          ></a>
          {{ 'APP_TITLE' | translate }}
        </span>
      </div>
      <header class="mf-auth__heading mf-auth__heading--line">
        <h1>{{ 'AUTH.FORGOT_TITLE' | translate }} <span>{{ 'AUTH.FORGOT_TITLE_END' | translate }}</span></h1>
        <p>{{ 'AUTH.RECOVERY_SUBTITLE' | translate }}</p>
      </header>
      @if (sent()) {
      <p class="mf-auth__notice" role="status">
        <ion-icon name="mail-unread-outline" aria-hidden="true"></ion-icon>
        <span>{{ 'AUTH.RECOVERY_GENERIC' | translate }}</span>
      </p>
      }
      @if (offline()) {
      <p class="mf-auth__error" role="alert">
        <ion-icon name="alert-circle-outline" aria-hidden="true"></ion-icon>
        <span>{{ 'AUTH.NETWORK_ERROR' | translate }}</span>
      </p>
      }
      <form [formGroup]="form" (ngSubmit)="submit()" class="mf-auth__form">
        <div class="mf-auth__group">
          <ion-item lines="none" class="form-input-item">
            <ion-icon
              slot="start"
              name="mail-outline"
              aria-hidden="true"
            ></ion-icon>
            <ion-input
              id="recovery-email"
              [attr.aria-label]="'AUTH.EMAIL' | translate"
              type="email"
              inputmode="email"
              autocomplete="email"
              formControlName="email"
              [placeholder]="'AUTH.EMAIL' | translate"
            ></ion-input>
          </ion-item>
        </div>
        <ion-button
          expand="block"
          type="submit"
          class="mf-auth__primary"
          [disabled]="form.invalid || loading()"
        >
          @if (loading()) {
          <ion-spinner name="crescent" aria-hidden="true"></ion-spinner>
          } @else {
          {{ 'AUTH.SEND_RESET' | translate }}
          }
        </ion-button>
      </form>
      <p class="mf-auth__switch">
        <a routerLink="/auth/login" class="mf-auth__link">{{
          'AUTH.BACK_TO_LOGIN' | translate
        }}</a>
      </p>
    </div>
  </ion-content>`,
  styles: [
    `
      ion-content.mf-auth-content {
        --background: var(--mf-bg);
        --color: var(--mf-ink);
      }
    `,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ForgotPasswordComponent {
  readonly brand = BRAND;
  private auth = inject(AuthService);
  form = new FormGroup({
    email: new FormControl('', [Validators.required, Validators.email]),
  });
  // Signals, not BehaviorSubjects read through plain functions: this component is OnPush, and
  // only signals mark the view for check when the HTTP response arrives. With the old approach
  // the spinner never went away and the "link sent" notice never appeared (found on a device).
  private loadingState = signal(false);
  private sentState = signal(false);
  private offlineState = signal(false);
  readonly loading = this.loadingState.asReadonly();
  readonly sent = this.sentState.asReadonly();
  readonly offline = this.offlineState.asReadonly();
  submit() {
    if (this.form.invalid) return;
    this.loadingState.set(true);
    this.offlineState.set(false);
    this.auth
      .requestPasswordReset(this.form.value.email!)
      .pipe(finalize(() => this.loadingState.set(false)))
      .subscribe({
        next: () => this.sentState.set(true),
        // the same notice for every answer, so it never tells who has an account; no connection is not an answer
        error: (e: { status?: number }) =>
          (e?.status === 0 ? this.offlineState : this.sentState).set(true),
      });
  }
}

@Component({
  selector: 'app-reset-password',
  standalone: true,
  imports: [IonicModule, ReactiveFormsModule, RouterLink, TranslateModule],
  template: `<ion-content class="mf-auth-content">
    <div class="mf-auth mf-auth--display">
      <div class="mf-auth__top">
        <span class="mf-auth__brand">
          <a
            routerLink="/auth/login"
            class="mf-auth__back"
            [attr.aria-label]="'AUTH.BACK_TO_LOGIN' | translate"
            ><ion-icon name="chevron-back" aria-hidden="true"></ion-icon
          ></a>
          {{ 'APP_TITLE' | translate }}
        </span>
      </div>
      <header class="mf-auth__heading mf-auth__heading--line">
        <h1>{{ 'AUTH.RESET_TITLE' | translate }} <span>{{ 'AUTH.RESET_TITLE_END' | translate }}</span></h1>
      </header>
      @if (!token) {
      <p class="mf-auth__error" role="alert">
        <ion-icon name="alert-circle-outline" aria-hidden="true"></ion-icon>
        <span>{{ 'AUTH.RESET_INVALID' | translate }}</span>
      </p>
      } @else if (done()) {
      <p class="mf-auth__notice" role="status">
        <ion-icon name="checkmark-circle-outline" aria-hidden="true"></ion-icon>
        <span>{{ 'AUTH.RESET_SUCCESS' | translate }}</span>
      </p>
      } @else if (error()) {
      <p class="mf-auth__error" role="alert">
        <ion-icon name="alert-circle-outline" aria-hidden="true"></ion-icon>
        <span>{{ 'AUTH.RESET_INVALID' | translate }}</span>
      </p>
      } @else {
      <form [formGroup]="form" (ngSubmit)="submit()" class="mf-auth__form">
        <div class="mf-auth__group">
          <ion-item lines="none" class="form-input-item">
            <ion-icon
              slot="start"
              name="lock-closed-outline"
              aria-hidden="true"
            ></ion-icon>
            <ion-input
              id="reset-password"
              [attr.aria-label]="'AUTH.NEW_PASSWORD' | translate"
              type="password"
              autocomplete="new-password"
              formControlName="password"
              [placeholder]="'AUTH.NEW_PASSWORD' | translate"
            ></ion-input>
          </ion-item>
          <ion-item lines="none" class="form-input-item">
            <ion-icon
              slot="start"
              name="shield-checkmark-outline"
              aria-hidden="true"
            ></ion-icon>
            <ion-input
              id="reset-confirm"
              [attr.aria-label]="'AUTH.CONFIRM_PASSWORD' | translate"
              type="password"
              autocomplete="new-password"
              formControlName="confirm"
              [placeholder]="'AUTH.CONFIRM_PASSWORD' | translate"
            ></ion-input>
          </ion-item>
        </div>
        <p class="mf-auth__label">{{ 'AUTH.PASSWORD_RULES' | translate }}</p>
        @if (offline()) {
        <p class="mf-auth__error" role="alert">
          <ion-icon name="alert-circle-outline" aria-hidden="true"></ion-icon>
          <span>{{ 'AUTH.NETWORK_ERROR' | translate }}</span>
        </p>
        }
        @if (form.hasError('mismatch')) {
        <p class="mf-auth__error" role="alert">
          <ion-icon name="alert-circle-outline" aria-hidden="true"></ion-icon>
          <span>{{ 'AUTH.PASSWORD_MISMATCH' | translate }}</span>
        </p>
        }
        <ion-button
          expand="block"
          type="submit"
          class="mf-auth__primary"
          [disabled]="form.invalid || loading()"
        >
          @if (loading()) {
          <ion-spinner name="crescent" aria-hidden="true"></ion-spinner>
          } @else {
          {{ 'AUTH.RESET_PASSWORD' | translate }}
          }
        </ion-button>
      </form>
      }
      <p class="mf-auth__switch">
        <a routerLink="/auth/login" class="mf-auth__link">{{
          'AUTH.BACK_TO_LOGIN' | translate
        }}</a>
      </p>
    </div>
  </ion-content>`,
  styles: [
    `
      ion-content.mf-auth-content {
        --background: var(--mf-bg);
        --color: var(--mf-ink);
      }
    `,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ResetPasswordComponent {
  readonly brand = BRAND;
  private auth = inject(AuthService);
  private biometricSignIn = inject(BiometricSignInService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  token = this.route.snapshot.queryParamMap.get('token');
  // Signals (see ForgotPasswordComponent): required for OnPush views to update after the request.
  private loadingState = signal(false);
  private doneState = signal(false);
  private errorState = signal(false);
  private offlineState = signal(false);
  readonly offline = this.offlineState.asReadonly();
  readonly loading = this.loadingState.asReadonly();
  readonly done = this.doneState.asReadonly();
  readonly error = this.errorState.asReadonly();
  form = new FormGroup(
    {
      password: new FormControl('', [
        Validators.required,
        Validators.minLength(8),
        Validators.maxLength(128),
        passwordStrength,
      ]),
      confirm: new FormControl('', Validators.required),
    },
    { validators: same }
  );
  submit() {
    if (!this.token || this.form.invalid) return;
    this.loadingState.set(true);
    this.offlineState.set(false);
    this.auth
      .resetPassword(this.token, this.form.value.password!)
      .pipe(finalize(() => this.loadingState.set(false)))
      .subscribe({
        next: () => {
          void this.biometricSignIn.clearLocalEnrollment();
          this.doneState.set(true);
          void this.router.navigateByUrl('/auth/login');
        },
        error: (e: { status?: number }) =>
          (e?.status === 0 ? this.offlineState : this.errorState).set(true),
      });
  }
}
