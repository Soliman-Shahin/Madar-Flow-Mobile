import { bare } from 'src/testing/bare';
import { SUPPORTED_CURRENCIES } from 'src/app/shared/utils';
import { CurrencySheetComponent } from './currency-sheet.component';

describe('CurrencySheetComponent', () => {
  it('lists the pre-selected currency first, so it is in sight before saving', () => {
    const { c } = bare(CurrencySheetComponent, [], { suggested: 'EGP' });
    c.ngOnInit();
    expect([c.selected(), c.currencies[0]]).toEqual(['EGP', 'EGP']);
    expect([...c.currencies].sort()).toEqual([...SUPPORTED_CURRENCIES].sort());
  });
});
