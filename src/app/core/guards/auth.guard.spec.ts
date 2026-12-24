import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree } from '@angular/router';
import { AuthService } from 'src/app/modules/auth/services/auth.service';
import { AuthGuardService } from './auth.guard';

describe('AuthGuardService', () => {
  const open = () =>
    TestBed.inject(AuthGuardService).canActivate(
      {} as ActivatedRouteSnapshot,
      { url: '/budgets' } as RouterStateSnapshot
    );

  function setup(renewed: boolean) {
    const auth = {
      isLoggedIn: false,
      redirectUrl: null as string | null,
      initializeSession: jasmine.createSpy().and.callFake(async () => {
        auth.isLoggedIn = renewed;
      }),
    };
    TestBed.configureTestingModule({
      providers: [{ provide: AuthService, useValue: auth }],
    });
    return auth;
  }

  it('waits for the browser session to be renewed before deciding', async () => {
    const auth = setup(true);
    expect(await open()).toBeTrue();
    expect(auth.redirectUrl).toBeNull();
  });

  it('sends a signed-out visitor to sign in and remembers the page', async () => {
    const auth = setup(false);
    const result = await open();
    expect(TestBed.inject(Router).serializeUrl(result as UrlTree)).toBe('/auth/login');
    expect(auth.redirectUrl).toBe('/budgets');
  });
});
