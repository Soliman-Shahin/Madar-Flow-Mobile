import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TokenService } from 'src/app/modules/auth/services';
import { ApiService } from './api.service';
import { ConnectionService } from './connection.service';

describe('ApiService', () => {
  it('passes on the status and the code of a refusal, and nothing else of the answer', () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(), provideHttpClientTesting(),
        { provide: TokenService, useValue: { getAccessToken: () => 't' } },
        { provide: ConnectionService, useValue: { isBackendReachable: () => true } },
      ],
    });
    let seen: any;
    TestBed.inject(ApiService).post('/x', {}).subscribe({ error: (e) => (seen = e) });
    TestBed.inject(HttpTestingController).expectOne(() => true).flush({ error: { code: 'REAUTH_REQUIRED', message: 'm', details: ['secret'] } }, { status: 403, statusText: 'x' });
    expect([seen.status, seen.error]).toEqual([403, { error: { code: 'REAUTH_REQUIRED' } }]);
  });
});
