import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { TokenService } from 'src/app/modules/auth/services';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { IncomeLinksService } from './income-links.service';

describe('IncomeLinksService', () => {
  let service: IncomeLinksService;
  let salary: { label: string; amount: number; accountId?: string }[];
  let sent: any[];

  beforeEach(() => {
    localStorage.clear();
    sent = [];
    salary = [
      { label: 'Salary', amount: 9000, accountId: 'acct-bank-1' },
      { label: 'Freelance', amount: 2000 },
    ];
    TestBed.configureTestingModule({
      providers: [
        { provide: TokenService, useValue: { getUserId: () => 'u1' } },
        {
          provide: ProfileService,
          useValue: {
            getProfile: () => ({ salary }),
            updateProfile: (p: any) => {
              sent.push(p);
              salary = p.salary;
              return of({ salary });
            },
          },
        },
      ],
    });
    service = TestBed.inject(IncomeLinksService);
  });

  it('reads the account from the income in the profile', () => {
    expect(service.accountFor('Salary')).toBe('acct-bank-1');
    expect(service.accountFor('Freelance')).toBeNull();
    expect(service.accountFor('Nothing')).toBeNull();
  });

  it('falls back to a link kept only on this phone before', () => {
    localStorage.setItem('madarflow.income-links.v1.u1', JSON.stringify({ Freelance: 'acct-cash-2' }));
    expect(service.accountFor('Freelance')).toBe('acct-cash-2');
  });

  it('saves a link in the profile and keeps the others', async () => {
    await service.set('Freelance', 'acct-cash-2');
    expect(sent[0].salary).toEqual([
      { label: 'Salary', amount: 9000, accountId: 'acct-bank-1' },
      { label: 'Freelance', amount: 2000, accountId: 'acct-cash-2' },
    ]);
  });

  it('removes a link', async () => {
    await service.set('Salary', null);
    expect(sent[0].salary).toEqual([
      { label: 'Salary', amount: 9000 },
      { label: 'Freelance', amount: 2000 },
    ]);
  });

  it('moves the old phone-only links into the profile once, then drops them', async () => {
    localStorage.setItem('madarflow.income-links.v1.u1', JSON.stringify({ Freelance: 'acct-cash-2' }));
    await service.set('Salary', 'acct-bank-9');
    expect(sent[0].salary).toEqual([
      { label: 'Salary', amount: 9000, accountId: 'acct-bank-9' },
      { label: 'Freelance', amount: 2000, accountId: 'acct-cash-2' },
    ]);
    expect(localStorage.getItem('madarflow.income-links.v1.u1')).toBeNull();
  });
});
