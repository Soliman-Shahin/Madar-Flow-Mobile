import { signal } from '@angular/core';
import { Platform } from '@ionic/angular';
import { NEVER, Subject, of, throwError } from 'rxjs';
import { AuthService } from 'src/app/modules/auth/services';
import { BiometricSignInService } from 'src/app/modules/auth/services/biometric-signin.service';
import { bare, settle, stub } from 'src/testing/bare';
import { LoginComponent } from './login/login.component';
import { SignupComponent } from './signup/signup.component';

const auth = () => ({ twoFactorChallenge: signal(null), verifyTwoFactor: jasmine.createSpy().and.returnValue(of({})), user$: of(null), isLoggedIn$: of(false), login: jasmine.createSpy().and.returnValue(of({})), loginWithGoogle: jasmine.createSpy().and.returnValue(of({})), signup: jasmine.createSpy().and.returnValue(of({})) });

describe('LoginComponent', () => {
  afterEach(() => localStorage.removeItem('savedEmail'));
  async function open() {
    const service = auth();
    const bio = { isAvailable: async () => true, hasEnrollment: async () => true, signIn: jasmine.createSpy().and.returnValue(NEVER) };
    const x = bare(LoginComponent, [stub(AuthService, service), stub(BiometricSignInService, bio), stub(Platform, { ready: async () => undefined })]);
    x.c.ngOnInit();
    await settle();
    let vm: any;
    x.c.vm$.subscribe((v) => (vm = v));
    return { ...x, service, bio, vm: () => vm };
  }

  it('signs in with what was typed and remembers the e-mail only when asked', async () => {
    const { c, service, toast } = await open();
    c.login();
    expect(service.login).not.toHaveBeenCalled();
    c.loginForm.setValue({ email: 'a@x.co', password: 'secret1', rememberMe: true });
    c.login();
    expect(service.login).toHaveBeenCalledOnceWith('a@x.co', 'secret1', true);
    expect(toast.presentSuccessToast).toHaveBeenCalled();
    c.ionViewWillEnter();
    expect([c.email!.value, c.password!.value]).toEqual(['a@x.co', '']);
    c.loginForm.setValue({ email: 'a@x.co', password: 'secret1', rememberMe: false });
    c.login();
    expect(localStorage.getItem('savedEmail')).toBeNull();
    c.togglePasswordVisibility();
    expect(c.hide).toBeFalse();
  });

  it('says why it did not work', async () => {
    const { c, service, vm } = await open();
    const why = (answer: any) => { service.loginWithGoogle.and.returnValue(answer); c.signInWithGoogle(); return vm(); };
    expect(why(of({ success: false }))).toEqual({ isLoading: false, errorMessage: 'AUTH.LOGIN_ERROR' });
    for (const [error, text] of [[{ status: 401 }, 'AUTH.INVALID_CREDENTIALS'], [{ status: 0 }, 'AUTH.NETWORK_ERROR'], [{ status: 503 }, 'AUTH.SERVER_ERROR'], [{ status: 400, error: { message: 'Blocked' } }, 'Blocked']] as const)
      expect(why(throwError(() => error)).errorMessage).toBe(text);
  });

  it('asks for the fingerprint once at a time', async () => {
    const { c, bio, vm } = await open();
    expect(c.biometricSignInAvailable).toBeTrue();
    const answer = new Subject<any>();
    bio.signIn.and.callFake((verified: () => void) => { verified(); return answer; });
    c.signInWithBiometrics();
    c.signInWithBiometrics();
    expect(bio.signIn).toHaveBeenCalledTimes(1);
    expect(vm().isLoading).toBeTrue();
    answer.next({}); answer.complete();
    expect([vm().isLoading, c.biometricSignInInProgress]).toEqual([false, false]);
  });
});

describe('SignupComponent', () => {
  function open() {
    const service = auth();
    const x = bare(SignupComponent, [stub(AuthService, service)]);
    x.c.ngOnInit();
    let vm: any;
    x.c.vm$.subscribe((v) => (vm = v));
    return { ...x, service, vm: () => vm };
  }
  const good = { name: ' Sara Ali ', email: 'a@x.co', password: 'Abcdef1!', confirmPassword: 'Abcdef1!', termsAccepted: true };

  it('creates the account with the name and the accepted terms', () => {
    const { c, service, router } = open();
    c.signup();
    expect(c.controlHasError('email', 'required')).toBeTrue();
    c.signupForm.setValue({ ...good, confirmPassword: 'other' });
    c.signup();
    expect(service.signup).not.toHaveBeenCalled();
    expect(c.signupForm.hasError('passwordMismatch')).toBeTrue();
    c.signupForm.setValue(good);
    c.signup();
    expect(service.signup).toHaveBeenCalledOnceWith('a@x.co', 'Abcdef1!', jasmine.objectContaining({ username: 'Sara Ali', termsAccepted: true, privacyAccepted: true }));
    expect(router.navigateByUrl).toHaveBeenCalledWith('/home', { replaceUrl: true });
    c.openTerms(); c.openPrivacyPolicy();
    expect(router.navigateByUrl.calls.mostRecent().args[0]).toBe('/legal/privacy');
  });

  it('grades the password while it is typed', () => {
    const { c } = open();
    const grade = (password: string) => { c.password!.setValue(password); return c.passwordStrengthMessage; };
    expect([grade('abc'), grade('abcdefgh'), grade('abcdefg1'), grade('Abcdef1!'), grade('')]).toEqual(['AUTH.PASSWORD_TOO_SHORT', 'AUTH.PASSWORD_WEAK', 'AUTH.PASSWORD_GOOD', 'AUTH.PASSWORD_STRONG', '']);
    c.password!.setValue('abcdefgh');
    expect(c.password!.errors).toEqual({ missingNumber: true, missingUpper: true, missingSpecial: true });
    c.togglePasswordVisibility('password'); c.togglePasswordVisibility('confirmPassword');
    expect([c.hidePassword, c.hideConfirmPassword]).toEqual([false, false]);
  });

  it('says why it did not work, and Google needs the terms too', () => {
    const { c, service, vm } = open();
    spyOn(console, 'error');
    c.signupForm.setValue(good);
    for (const [error, text] of [[{ status: 409 }, 'AUTH.EMAIL_ALREADY_EXISTS'], [{ status: 0 }, 'AUTH.NETWORK_ERROR'], [{ status: 500 }, 'AUTH.SERVER_ERROR'], [{ status: 400 }, 'AUTH.SIGNUP_ERROR']] as const) {
      service.signup.and.returnValue(throwError(() => error));
      c.signup();
      expect(vm()).toEqual({ isLoading: false, errorMessage: text });
    }
    c.termsAccepted!.setValue(false);
    c.signInWithGoogle();
    expect(service.loginWithGoogle).not.toHaveBeenCalled();
    c.termsAccepted!.setValue(true);
    c.signInWithGoogle();
    expect(service.loginWithGoogle).toHaveBeenCalledOnceWith(jasmine.objectContaining({ termsAccepted: true, privacyAccepted: true }));
  });
});
