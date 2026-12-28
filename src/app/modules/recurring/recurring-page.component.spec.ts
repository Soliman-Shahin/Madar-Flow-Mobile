import { BehaviorSubject } from 'rxjs';
import { RecurringService } from 'src/app/core/recurring/recurring.service';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { bare, stub } from 'src/testing/bare';
import { RecurringPageComponent } from './recurring-page.component';

describe('RecurringPageComponent', () => {
  it('adds up what repeats in a month and picks the one due first', () => {
    const items$ = new BehaviorSubject([
      { key: 'a', amount: 200.1, next: new Date(Date.now() + 9 * 864e5) },
      { key: 'b', amount: 99.2, next: new Date(Date.now() + 2 * 864e5) },
    ]);
    const { c } = bare(RecurringPageComponent, [
      stub(RecurringService, { items$, refresh: async () => undefined }),
      stub(ProfileService, { getProfile: () => ({ currency: 'EGP' }) }),
    ]);
    c.ngOnInit();
    expect([c.total, c.nearest?.key]).toEqual([299.3, 'b']);
  });
});
