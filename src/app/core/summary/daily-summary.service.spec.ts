import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { stub } from 'src/testing/bare';
import { LaunchActionService } from 'src/app/core/launch/launch-action.service';
import { ExpenseService } from 'src/app/core/services/expense.service';
import { OfflineStorageService } from 'src/app/core/services/offline-storage.service';
import { TokenService } from 'src/app/modules/auth/services';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { DailySummaryService } from './daily-summary.service';

describe('DailySummaryService', () => {
  it('counts in the noun form the language needs', () => {
    const translate = { currentLang: 'ar', instant: (key: string) => key };
    TestBed.configureTestingModule({
      providers: [
        stub(TranslateService, translate),
        ...[Router, LaunchActionService, ExpenseService, OfflineStorageService, TokenService, ProfileService].map((s) => stub(s)),
      ],
    });
    const service = TestBed.inject(DailySummaryService) as any;
    const forms = [1, 2, 3, 11, 100].map((n) => service.countText(n).replace('SUMMARY.COUNT_', ''));
    expect(forms).toEqual(['ONE', 'TWO', 'FEW', 'MANY', 'OTHER']);
  });
});
