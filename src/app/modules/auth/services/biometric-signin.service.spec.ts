import { TestBed } from '@angular/core/testing';
import { firstValueFrom, throwError } from 'rxjs';
import { ApiService } from 'src/app/core/services/api.service';
import { BiometricService } from 'src/app/core/services/biometric.service';
import { AuthService } from './auth.service';
import { BiometricSignInService } from './biometric-signin.service';

describe('BiometricSignInService.signIn', () => {
  const run = async (code: string) => {
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiService, useValue: {} },
        {
          provide: BiometricService,
          useValue: {
            isAvailable: async () => true,
            verifyIdentity: async () => true,
          },
        },
        {
          provide: AuthService,
          useValue: {
            loginWithBiometric: () =>
              throwError(() => ({ error: { error: { code } } })),
          },
        },
      ],
    });
    const service = TestBed.inject(BiometricSignInService);
    spyOn(service, 'isNative').and.returnValue(true);
    spyOn(service, 'getEnrollment').and.resolveTo({
      deviceId: 'd',
      credential: 'c',
    });
    const clear = spyOn(service, 'clearLocalEnrollment').and.resolveTo();
    await expectAsync(firstValueFrom(service.signIn())).toBeRejected();
    return clear;
  };

  it('forgets a fingerprint the server refused', async () => {
    expect(await run('BIOMETRIC_AUTH_FAILED')).toHaveBeenCalled();
  });

  it('keeps it on any other error', async () => {
    expect(await run('RATE_LIMIT_EXCEEDED')).not.toHaveBeenCalled();
  });
});
