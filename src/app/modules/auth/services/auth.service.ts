import {
  HttpBackend,
  HttpClient,
  HttpErrorResponse,
} from '@angular/common/http';
import { Injectable, inject, NgZone, signal } from '@angular/core';
import { TrustedDeviceService } from './trusted-device.service';
import { DeviceInfoService } from '../../../core/services/device-info.service';
import { Capacitor } from '@capacitor/core';
import { Router } from '@angular/router';
import { NavController } from '@ionic/angular';
import { Observable, from, EMPTY, throwError, firstValueFrom } from 'rxjs';
import {
  catchError,
  map,
  switchMap,
  finalize,
  shareReplay,
  timeout,
} from 'rxjs/operators';
import { toObservable } from '@angular/core/rxjs-interop';
import { googleClientId } from '../helper/google-client';
import { environment } from 'src/environments/environment';
import { AuthResponse, User } from '../models';
import { TokenService } from './token.service';
import { StorageService } from './storage.service';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { EncryptionService } from 'src/app/core/services/encryption.service';
import { ApiService } from 'src/app/core/services/api.service';
import { clearHttpCache } from 'src/app/core/interceptors/cache.interceptor';
import { localizeApiError } from 'src/app/core/interceptors/localize-error.interceptor';
import { TranslateService } from '@ngx-translate/core';

/** A secret of this install: the server announces a sign-in only from one it does not know. */
function installId(): string {
  let id = localStorage.getItem('signin_install_id');
  if (!id) localStorage.setItem('signin_install_id', (id = crypto.randomUUID()));
  return id;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private router = inject(Router);
  private navController = inject(NavController);
  private zone = inject(NgZone);
  private tokenService = inject(TokenService);
  private deviceInfo = inject(DeviceInfoService);
  private storageService = inject(StorageService);
  private profileService = inject(ProfileService);
  private encryptionService = inject(EncryptionService);
  private apiService = inject(ApiService);
  private trustedDevice = inject(TrustedDeviceService);
  private httpBackend = inject(HttpBackend);
  private translate = inject(TranslateService);
  private refreshInFlight?: Observable<{
    accessToken: string;
    refreshToken: string;
  }>;
  private startup?: Promise<void>;
  private loggingOut = false;
  /** Set once the password (or Google) is accepted and a code is still owed. */
  readonly twoFactorChallenge = signal<{
    token: string;
    persistent: boolean;
  } | null>(null);
  public user = this.tokenService.user;
  public user$ = toObservable(this.user);
  /**
   * True once the saved session has been looked for on the device (not once the
   * network renewal is done). Until then "no user" only means "not known yet",
   * so a screen must not show the signed-out welcome page for it.
   */
  readonly sessionRestored = signal(false);
  private resolveRestored!: () => void;
  private readonly restored = new Promise<void>((resolve) => {
    this.resolveRestored = resolve;
  });
  /** Resolves when the saved session has been looked for (not the renewal). */
  whenRestored(): Promise<void> {
    return this.restored;
  }
  public isLoggedIn$ = this.user$.pipe(map((user) => !!user));
  public redirectUrl: string | null = null;
  get isLoggedIn(): boolean {
    return !!this.tokenService.getAccessToken() && !!this.user();
  }
  get currentUser(): User | null {
    return this.user();
  }
  get userChanges(): Observable<User | null> {
    return this.user$;
  }
  getCurrentUserId(): string | null {
    return this.user()?._id || null;
  }
  getUserId(): string | null {
    return this.getCurrentUserId();
  }
  getRefreshToken(): string | null {
    return this.tokenService.getRefreshToken();
  }

  initializeSession(): Promise<void> {
    return (this.startup ??= (async () => {
      try {
        try {
          // a stuck protected-storage read must not hold the splash forever
          await Promise.race([
            this.tokenService.initialize(),
            new Promise<void>((resolve) => setTimeout(resolve, 4000)),
          ]);
        } finally {
          this.sessionRestored.set(true);
          this.resolveRestored();
        }
        await this.renewIfNeeded();
        this.profileService.hydrateForSession();
      } catch {
        /* Offline or protected storage unavailable: retain recoverable credentials. */
      }
    })());
  }

  async renewIfNeeded(): Promise<void> {
    await this.tokenService.initialize();
    if (!Capacitor.isNativePlatform() && !this.loggingOut) {
      await firstValueFrom(this.refreshAccessToken());
      return;
    }
    if (
      !this.loggingOut &&
      this.tokenService.isAccessTokenExpired() &&
      this.getRefreshToken()
    ) {
      await firstValueFrom(this.refreshAccessToken());
    }
  }

  login(
    email: string,
    password: string,
    persistent = false
  ): Observable<AuthResponse> {
    const send = (trustedDevice?: string) =>
      this.authenticate(
        '/user/login',
        { email, password, ...(trustedDevice ? { trustedDevice } : {}) },
        persistent
      );
    if (!this.trustedDevice.isSupported()) return send();
    return from(this.trustedDevice.read(email)).pipe(switchMap(send));
  }
  loginWithBiometric(
    deviceId: string,
    credential: string,
    expectedUserId?: string
  ): Observable<AuthResponse> {
    return this.authenticate(
      '/user/biometric/signin',
      { deviceId, credential },
      true,
      false,
      expectedUserId
    );
  }
  signup(
    email: string,
    password: string,
    consent: Record<string, unknown>
  ): Observable<AuthResponse> {
    return this.authenticate(
      '/user/signup',
      { email, password, ...consent },
      false
    );
  }
  /** Finishes a sign-up that asked for the code sent to the e-mail. */
  verifySignup(signupToken: string, code: string): Observable<AuthResponse> {
    return this.authenticate('/user/signup/verify', { signupToken, code }, false);
  }
  resendSignupCode(signupToken: string): Observable<any> {
    return this.apiService.post('/user/signup/resend', { signupToken });
  }
  /** The second step, for an account with two-factor sign-in. */
  verifyTwoFactor(
    otp: string,
    rememberDevice = false
  ): Observable<AuthResponse> {
    const challenge = this.twoFactorChallenge();
    return this.authenticate(
      '/user/2fa/verify',
      {
        challengeToken: challenge?.token ?? '',
        otp,
        ...(rememberDevice ? { rememberDevice } : {}),
      },
      challenge?.persistent ?? false
    );
  }
  /** No session yet: the sign-in page asks for the code. */
  private askForCode(token: string, persistent: boolean): void {
    this.twoFactorChallenge.set({ token, persistent });
    this.zone.run(() => void this.router.navigateByUrl('/auth/login'));
  }
  requestPasswordReset(email: string): Observable<any> {
    return this.apiService.post('/user/password/forgot', { email });
  }
  resetPassword(token: string, password: string): Observable<any> {
    return this.apiService.post('/user/password/reset', { token, password });
  }

  loginWithGoogle(consent?: Record<string, unknown>): Observable<void> {
    const platform = Capacitor.getPlatform?.() || 'web';
    const hasGoogleAuthPlugin = !!(
      (window as any)?.Capacitor?.Plugins?.GoogleAuth ||
      (window as any)?.GoogleAuth
    );

    const isNative =
      (platform === 'android' || platform === 'ios') && hasGoogleAuthPlugin;

    if (isNative) {
      const clientId = googleClientId();
      if (!clientId)
        return throwError(
          () => new Error('Google Sign-In is not configured on this platform')
        );
      return from(
        (async () => {
          const GA =
            (window as any)?.Capacitor?.Plugins?.GoogleAuth ||
            (window as any)?.GoogleAuth;

          if (!GA) {
            throw new Error('GoogleAuth plugin not available');
          }

          try {
            // Initialize if needed
            if (typeof GA.initialize === 'function') {
              try {
                await GA.initialize({
                  clientId,
                  scopes: ['profile', 'email'],
                  grantOfflineAccess: true,
                });
              } catch (initError) {
                console.warn('Google authentication initialization failed');
              }
            }

            const res = await GA.signIn();
            const idToken: string =
              res?.authentication?.idToken || res?.idToken || '';

            if (!idToken) {
              throw new Error('Failed to obtain Google idToken');
            }

            const trustedDevice = this.trustedDevice.isSupported()
              ? await this.trustedDevice.read()
              : undefined;
            await this.authenticate(
              `/user/auth/google/native`,
              {
                idToken,
                ...(consent || {}),
                ...(trustedDevice ? { trustedDevice } : {}),
              },
              true
            ).toPromise();
            return;
          } catch (err) {
            const errorMessage =
              err instanceof Error ? err.message : 'Unknown error occurred';
            throw new Error(`Google Sign-In failed: ${errorMessage}`);
          }
        })()
      ).pipe(
        map(() => undefined),
        catchError((error) => {
          let errorMessage = 'Network error occurred during Google Sign-In';
          if (error?.status) errorMessage += ` (HTTP ${error.status})`;
          if (error?.message) errorMessage += `: ${error.message}`;
          return throwError(() => new Error(errorMessage));
        })
      );
    }

    // Web: Redirect to backend OAuth (will redirect back to /auth/callback)
    const authUrl = `${environment.browserApiUrl}/user/google${
      consent ? '?consent=1' : ''
    }`;
    window.location.href = authUrl;
    return EMPTY;
  }

  /**
   * What a native sign-in or renewal says about the phone: its platform and its
   * own name. These requests bypass the interceptors, so the headers are set
   * here; the server uses them to label the session ("Galaxy S25 Ultra").
   */
  private nativeClientHeaders(): Record<string, string> {
    return {
      'X-Client-Platform': Capacitor.getPlatform(),
      ...(this.deviceInfo.header
        ? { 'X-Client-Device': this.deviceInfo.header }
        : {}),
    };
  }
  private payload(credentials: Record<string, unknown>): any {
    return environment.enableEncryption
      ? { data: this.encryptionService.encrypt(credentials) }
      : credentials;
  }
  private unwrap(response: any): any {
    if (typeof response?.data === 'string')
      return this.encryptionService.decrypt(response.data);
    return response;
  }
  private authenticate(
    path: string,
    credentials: Record<string, any>,
    persistent = false,
    encrypt = true,
    expectedUserId?: string
  ): Observable<AuthResponse> {
    const baseUrl = Capacitor.isNativePlatform()
      ? environment.nativeApiUrl
      : environment.browserApiUrl;
    const fullUrl = baseUrl + path;
    const body = { ...credentials, installId: installId() };
    const payload = encrypt ? this.payload(body) : body;
    const nativeHttp = Capacitor.isNativePlatform()
      ? (window as any)?.Capacitor?.Plugins?.Http
      : null;
    const request: Observable<any> = nativeHttp?.post
      ? from(
          nativeHttp.post({
            url: fullUrl,
            headers: {
              'Content-Type': 'application/json',
              'X-Client-Platform': Capacitor.getPlatform(),
              ...(this.deviceInfo.header
                ? { 'X-Client-Device': this.deviceInfo.header }
                : {}),
            },
            data: payload,
          })
        ).pipe(
          map((res: any) => {
            if (res.status >= 400)
              throw new HttpErrorResponse({
                status: res.status,
                error: res.data,
              });
            return res.data;
          })
        )
      : new HttpClient(this.httpBackend).post(fullUrl, payload, {
          withCredentials: true,
          // Native builds keep the refresh token in the response body (stored on device);
          // cookie transport is browser-only. Sending it from native makes the backend omit
          // refreshToken and sign-in fails with "Invalid authentication response".
          headers: Capacitor.isNativePlatform()
            ? this.nativeClientHeaders()
            : {
                'X-Auth-Transport': 'cookie',
                'X-Auth-Cookie-Path': this.browserAuthCookiePath(),
                'X-Auth-Persistence': persistent ? 'persistent' : 'session',
              },
        });
    return request.pipe(
      timeout(15000),
      // sign-in goes around the interceptors, so its errors are translated here
      catchError((error) => {
        if (error instanceof HttpErrorResponse) localizeApiError(error, this.translate);
        return throwError(() => error);
      }),
      switchMap((raw) =>
        from(
          (async () => {
            const response = this.unwrap(raw);
            const data = response?.data;
            if (data?.twoFactorRequired && data.challengeToken) {
              this.askForCode(data.challengeToken, persistent);
              return response as AuthResponse;
            }
            // no session yet: the sign-up page asks for the code
            if (data?.emailCodeRequired && data.signupToken)
              return response as AuthResponse;
            const accessToken = data?.tokens?.accessToken ?? data?.accessToken;
            const refreshToken =
              data?.tokens?.refreshToken ?? data?.refreshToken;
            const cookieAuth = !Capacitor.isNativePlatform();
            if (!data?.user || !accessToken || (!cookieAuth && !refreshToken))
              throw new Error('Invalid authentication response');
            if (expectedUserId && data.user._id !== expectedUserId)
              throw new Error(
                'Biometric enrollment belongs to another account'
              );
            this.loggingOut = false;
            this.twoFactorChallenge.set(null);
            if (data.trustToken)
              await this.trustedDevice.save(data.user.email, data.trustToken);
            try {
              await this.tokenService.saveSession(
                data.user,
                accessToken,
                refreshToken || '',
                persistent
              );
            } catch {
              this.tokenService.removeSession();
              throw new Error('Unable to save session on this device');
            }
            const redirect = this.redirectUrl || '/home';
            this.redirectUrl = null;
            this.zone.run(() => void this.router.navigateByUrl(redirect));
            return response as AuthResponse;
          })()
        )
      )
    );
  }

  refreshAccessToken(): Observable<{
    accessToken: string;
    refreshToken: string;
  }> {
    if (this.refreshInFlight) return this.refreshInFlight;
    const cookieAuth = !Capacitor.isNativePlatform();
    const credential = this.getRefreshToken();
    const revision = this.tokenService.revision;
    if ((!cookieAuth && !credential) || this.loggingOut)
      return throwError(() => new HttpErrorResponse({ status: 401 }));
    const http = new HttpClient(this.httpBackend);
    const baseUrl = Capacitor.isNativePlatform()
      ? environment.nativeApiUrl
      : environment.browserApiUrl;
    const cookiePath = this.browserAuthCookiePath();
    const request = cookieAuth
      ? http
          .get<{ csrfToken: string }>(baseUrl + '/user/csrf-token', {
            withCredentials: true,
            headers: { 'X-Auth-Cookie-Path': cookiePath },
          })
          .pipe(
            switchMap(({ csrfToken }) =>
              http.post<any>(
                baseUrl + '/user/refresh-token',
                this.payload(credential ? { refreshToken: credential } : {}),
                {
                  withCredentials: true,
                  headers: {
                    'X-Auth-Transport': 'cookie',
                    'X-Auth-Cookie-Path': cookiePath,
                    'X-CSRF-Token': csrfToken,
                  },
                }
              )
            )
          )
      : http.post<any>(
          baseUrl + '/user/refresh-token',
          this.payload({ refreshToken: credential }),
          { headers: this.nativeClientHeaders() }
        );
    this.refreshInFlight = request
      .pipe(
        timeout(15000),
        switchMap((raw) =>
          from(
            (async () => {
              const data = this.unwrap(raw)?.data;
              if (!data?.accessToken || (!cookieAuth && !data?.refreshToken))
                throw new Error('Invalid renewal response');
              if (revision !== this.tokenService.revision)
                throw new Error('Session changed');
              await this.tokenService.updateTokens(
                data.accessToken,
                data.refreshToken || ''
              );
              if (data.user) this.tokenService.setUser(data.user);
              return {
                accessToken: data.accessToken as string,
                refreshToken: (data.refreshToken || '') as string,
              };
            })()
          )
        ),
        catchError((error) => {
          if (
            (error.status === 401 || error.status === 403) &&
            revision === this.tokenService.revision
          )
            this.expireSession();
          return throwError(() => error);
        }),
        finalize(() => (this.refreshInFlight = undefined)),
        shareReplay({ bufferSize: 1, refCount: false })
      );
    return this.refreshInFlight;
  }

  expireSession(): void {
    if (!this.tokenService.getAccessToken() && !this.getRefreshToken()) return;
    this.tokenService.removeSession();
    clearHttpCache();
    if (!this.router.url.startsWith('/auth/')) {
      this.redirectUrl = this.router.url;
      void this.router.navigate(['/auth/login']);
    }
  }

  logout(): Observable<void> {
    // Execute even for legacy callers that do not subscribe. Wait only a bounded
    // time for in-flight rotation, then revoke its latest credential if available.
    this.loggingOut = true;
    const task = (async () => {
      try {
        if (this.refreshInFlight)
          await firstValueFrom(this.refreshInFlight.pipe(timeout(3000)));
        const http = new HttpClient(this.httpBackend);
        const baseUrl = Capacitor.isNativePlatform()
          ? environment.nativeApiUrl
          : environment.browserApiUrl;
        const cookiePath = this.browserAuthCookiePath();
        const refreshToken = this.getRefreshToken();
        if (Capacitor.isNativePlatform() && refreshToken) {
          await firstValueFrom(
            http
              .post(
                baseUrl + '/user/logout',
                this.payload({ refreshToken })
              )
              .pipe(timeout(3000))
          );
        } else if (!Capacitor.isNativePlatform()) {
          const { csrfToken } = await firstValueFrom(
            http
              .get<{ csrfToken: string }>(baseUrl + '/user/csrf-token', {
                withCredentials: true,
                headers: { 'X-Auth-Cookie-Path': cookiePath },
              })
              .pipe(timeout(3000))
          );
          await firstValueFrom(
            http
              .post(
                baseUrl + '/user/logout',
                this.payload(refreshToken ? { refreshToken } : {}),
                {
                  withCredentials: true,
                  headers: {
                    'X-Auth-Transport': 'cookie',
                    'X-Auth-Cookie-Path': cookiePath,
                    'X-CSRF-Token': csrfToken,
                  },
                }
              )
              .pipe(timeout(3000))
          );
        }
      } catch {
        /* Local logout must work offline. */
      } finally {
        this.tokenService.removeSession();
        // Cached API responses belong to the account that is leaving.
        clearHttpCache();
        this.storageService.clear();
        // clear() removes the policy marker: restore it before any native reload.
        localStorage.setItem('madarflow_auth_persistent', 'false');
        this.profileService.clearProfile();
        this.redirectUrl = null;
        void this.tokenService.flush().catch(() => undefined);
        await this.navController.navigateRoot('/auth/login', {
          replaceUrl: true,
        });
      }
    })();
    return from(task);
  }

  exchangeGoogleCode(code: string): Observable<void> {
    if (!/^[a-f0-9]{64}$/.test(code)) {
      return throwError(() => new Error('Invalid OAuth exchange code'));
    }
    return new HttpClient(this.httpBackend)
      .post<any>(
        environment.browserApiUrl + '/user/auth/google/exchange',
        { code },
        {
          withCredentials: true,
          headers: {
            'X-Auth-Transport': 'cookie',
            'X-Auth-Cookie-Path': this.browserAuthCookiePath(),
            'X-Auth-Persistence': 'persistent',
          },
        }
      )
      .pipe(
        timeout(15000),
        switchMap((raw) =>
          from(
            (async () => {
              const data = this.unwrap(raw)?.data;
              if (data?.twoFactorRequired && data.challengeToken) {
                this.twoFactorChallenge.set({
                  token: data.challengeToken,
                  persistent: true,
                });
                return;
              }
              const accessToken = data?.tokens?.accessToken;
              const refreshToken = data?.tokens?.refreshToken;
              if (!data?.user || !accessToken)
                throw new Error('Invalid OAuth exchange response');
              this.loggingOut = false;
              await this.tokenService.saveSession(
                data.user,
                accessToken,
                refreshToken || '',
                true
              );
            })()
          )
        )
      );
  }

  private browserAuthCookiePath(): string {
    const basePath = new URL(
      environment.browserApiUrl,
      typeof window === 'undefined' ? 'https://madar-flow.invalid' : window.location.origin
    ).pathname.replace(/\/$/, '');
    return `${basePath}/user`;
  }
}
