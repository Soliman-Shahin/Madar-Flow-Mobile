import { TestBed } from '@angular/core/testing';
import {
  HttpClient,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { clearHttpCache, cacheInterceptor } from './cache.interceptor';

describe('cacheInterceptor', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  const URL = '/api/v1/expenses?page=1';

  beforeEach(() => {
    clearHttpCache();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([cacheInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    backend.verify();
    clearHttpCache();
  });

  function get(token: string | null, body: object, expectBackend = true) {
    let result: unknown;
    const headers = token ? { Authorization: `Bearer ${token}` } : undefined;
    http.get(URL, { headers }).subscribe((r) => (result = r));
    if (expectBackend) backend.expectOne(URL).flush(body);
    return () => result;
  }

  it('serves the same account from cache within the TTL', () => {
    get('token-A', { total: -10 });
    const second = get('token-A', { total: 'should not be used' }, false);
    expect(second()).toEqual({ total: -10 });
  });

  it('never serves one account the cached data of another account', () => {
    const first = get('token-A', { total: -10 });
    expect(first()).toEqual({ total: -10 });

    // Another account signs in on the same device and requests the same URL.
    const second = get('token-B', { total: 0 });
    expect(second()).toEqual({ total: 0 });
  });

  it('does not share entries between a signed-in and an anonymous request', () => {
    get('token-A', { secret: 'A' });
    const anonymous = get(null, { public: true });
    expect(anonymous()).toEqual({ public: true });
  });

  it('drops everything when the cache is cleared (logout)', () => {
    get('token-A', { total: -10 });
    expect(clearHttpCache()).toBe(1);
    const again = get('token-A', { total: 5 });
    expect(again()).toEqual({ total: 5 });
  });

  it('always reads the lists the phone syncs from fresh', () => {
    for (const path of ['sync/pull', 'sync/conflicts', 'accounts', 'accounts/usage', 'transfers', 'budgets', 'vault/assets', 'vault/usage', 'receipts/stored?since=1']) {
      const url = `/api/v1/${path}`;
      let last: unknown;
      http.get(url).subscribe((r) => (last = r));
      backend.expectOne(url).flush(['old']);
      http.get(url).subscribe((r) => (last = r));
      backend.expectOne(url).flush(['new']);
      expect(last).withContext(path).toEqual(['new']);
    }
  });

  it('reads fresh after a change, so an old answer is not written back', () => {
    get('token-A', { avatarUrl: 'old' });
    http.post('/api/v1/user/me/avatar', {}).subscribe();
    const during = get('token-A', { avatarUrl: 'old' });
    expect(during()).toEqual({ avatarUrl: 'old' });
    backend.expectOne('/api/v1/user/me/avatar').flush({});
    const after = get('token-A', { avatarUrl: 'new' });
    expect(after()).toEqual({ avatarUrl: 'new' });
  });

  it('does not cache mutations', () => {
    http.post(URL, {}).subscribe();
    backend.expectOne(URL).flush({});
    http.post(URL, {}).subscribe();
    backend.expectOne(URL).flush({});
  });
});
