import { TestBed } from '@angular/core/testing';
import { TokenService } from 'src/app/modules/auth/services';
import { DatabaseService } from '../services/database.service';
import { MerchantCategoryService } from './merchant-category.service';

describe('MerchantCategoryService', () => {
  let service: MerchantCategoryService;
  let db: DatabaseService;
  let userId = 'u1';

  beforeEach(async () => {
    userId = 'u1';
    TestBed.configureTestingModule({ providers: [{ provide: TokenService, useValue: { getUserId: () => userId } }] });
    service = TestBed.inject(MerchantCategoryService);
    db = TestBed.inject(DatabaseService);
    await db.merchantCategories.clear();
    await db.categories.bulkPut([
      { _id: 'cat-groceries', title: 'Groceries' },
      { _id: 'cat-gone', title: 'Gone', _isDeleted: true },
    ]);
  });

  it('suggests the category chosen last time, whatever the branch or number', async () => {
    await service.learn('Carrefour Maadi 123', 'cat-groceries');
    expect(await service.suggest('CARREFOUR - MAADI #9')).toBe('cat-groceries');
    expect(await service.suggest('Spinneys')).toBeNull();
  });

  it('follows the latest choice', async () => {
    await service.learn('Talabat', 'cat-groceries');
    await db.categories.put({ _id: 'cat-food', title: 'Food' });
    await service.learn('Talabat', 'cat-food');
    expect(await service.suggest('Talabat')).toBe('cat-food');
  });

  it('forgets a category that no longer exists', async () => {
    await service.learn('Old Shop', 'cat-gone');
    expect(await service.suggest('Old Shop')).toBeNull();
    expect(await db.merchantCategories.count()).toBe(0);
  });

  it('ignores merchants without a usable name, and keeps people apart', async () => {
    await service.learn(undefined, 'cat-groceries');
    await service.learn('A1', 'cat-groceries');
    expect(await db.merchantCategories.count()).toBe(0);
    await service.learn('Carrefour', 'cat-groceries');
    userId = 'u2';
    expect(await service.suggest('Carrefour')).toBeNull();
  });

  it('trusts a merchant only after three confirmations and for amounts in line with them', async () => {
    await service.learn('Talabat', 'cat-groceries', 80);
    await service.learn('Talabat', 'cat-groceries', 100);
    expect(await service.trustedCategory('Talabat', 90)).toBeNull();
    await service.learn('Talabat', 'cat-groceries', 90);
    expect(await service.trustedCategory('Talabat', 90)).toBe('cat-groceries');
    expect(await service.trustedCategory('Talabat', 400)).toBeNull();
  });

  it('stops trusting after an automatic record is taken back, and when the category changes', async () => {
    for (let i = 0; i < 3; i++) await service.learn('Talabat', 'cat-groceries', 50);
    await service.distrust('Talabat');
    expect(await service.trustedCategory('Talabat', 50)).toBeNull();
    for (let i = 0; i < 3; i++) await service.learn('Talabat', 'cat-groceries', 50);
    await db.categories.put({ _id: 'cat-food', title: 'Food' });
    await service.learn('Talabat', 'cat-food', 50);
    expect(await service.trustedCategory('Talabat', 50)).toBeNull();
  });
});
