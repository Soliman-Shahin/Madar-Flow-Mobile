import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ApiService } from 'src/app/core/services/api.service';
import { ProfileService } from './profile.service';

describe('ProfileService.updateProfile', () => {
  it('sends only the changed fields, so an account without a name can choose a currency', () => {
    const put = jasmine.createSpy().and.returnValue(of({ currency: 'EGP' }));
    TestBed.configureTestingModule({
      providers: [{ provide: ApiService, useValue: { put } }],
    });
    const service = TestBed.inject(ProfileService);
    service.saveProfile({ username: '', email: 'a@b.test', phone: '', salary: [], currency: '' });

    service.updateProfile({ currency: 'EGP' }).subscribe();

    expect(put.calls.mostRecent().args[1]).toEqual({ currency: 'EGP' });
    expect(service.getProfile()?.currency).toBe('EGP');
  });
});
