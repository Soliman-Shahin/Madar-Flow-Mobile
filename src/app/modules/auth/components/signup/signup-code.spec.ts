import { signal } from '@angular/core';
import { BehaviorSubject, of, Subject, throwError } from 'rxjs';
import { SignupComponent } from './signup.component';

describe('SignupComponent e-mail code', () => {
  function waiting(verify: unknown): any {
    const component = Object.create(SignupComponent.prototype) as any;
    Object.assign(component, {
      pending: signal({ token: 'signup-token', email: 'a@example.test' }),
      resendIn: signal(0),
      code: '',
      loading: new BehaviorSubject(false),
      errorMessage: new BehaviorSubject(''),
      destroy$: new Subject<void>(),
      translateService: { instant: (key: string) => key },
      authService: { verifySignup: jasmine.createSpy().and.returnValue(verify) },
      finishSignup: jasmine.createSpy('finishSignup'),
    });
    return component;
  }

  it('sends the code once six digits are typed, then finishes', () => {
    const component = waiting(of({}));

    component.onCode('12 34');
    expect(component.authService.verifySignup).not.toHaveBeenCalled();
    component.onCode('123456');

    expect(component.authService.verifySignup).toHaveBeenCalledOnceWith('signup-token', '123456');
    expect(component.finishSignup).toHaveBeenCalled();
    expect(component.pending()).toBeNull();
  });

  it('says why a code was refused and stays on the code step', () => {
    const component = waiting(throwError(() => ({ status: 400, error: { error: { code: 'EMAIL_CODE_INVALID' } } })));

    component.onCode('000000');

    expect(component.errorMessage.value).toBe('AUTH.EMAIL_CODE_INVALID');
    expect(component.code).toBe('');
    expect(component.pending()).not.toBeNull();
    expect(component.finishSignup).not.toHaveBeenCalled();
  });
});
