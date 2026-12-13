import { TestBed } from '@angular/core/testing';
import { TokenService } from 'src/app/modules/auth/services';
import { AccountService } from '../accounts/account.service';
import { CaptureInboxService } from '../capture/capture-inbox.service';
import { CaptureNativeService } from '../capture/capture-native.service';
import { MerchantCategoryService } from '../capture/merchant-category.service';
import { TransferService } from '../transfers/transfer.service';
import { VaultService } from '../vault/vault.service';
import { DatabaseService } from './database.service';
import { LocalDataRegistry } from './local-data-registry.service';

const A = '6b05a80f7f9d189b5d32c248';
const B = '7c16b91a8e0e29ac6e43d359';

describe('LocalDataRegistry', () => {
  let registry: LocalDataRegistry;
  let db: DatabaseService;

  beforeEach(() => {
    // the services that hold data in memory are stubbed: this spec is about the sweeps
    const owned = { clearOwner: async () => undefined };
    TestBed.configureTestingModule({
      providers: [
        { provide: TokenService, useValue: { getUserId: () => A } },
        { provide: AccountService, useValue: owned },
        { provide: TransferService, useValue: owned },
        { provide: CaptureInboxService, useValue: owned },
        { provide: MerchantCategoryService, useValue: owned },
        { provide: VaultService, useValue: owned },
        { provide: CaptureNativeService, useValue: { clearAll: async () => undefined } },
      ],
    });
    registry = TestBed.inject(LocalDataRegistry);
    db = TestBed.inject(DatabaseService);
  });

  const ownedTables = () => db.tables.filter((t) => t.schema.idxByName['ownerUserId']);

  async function seed(owner: string): Promise<void> {
    for (const t of ownedTables()) {
      await t.put({ [t.schema.primKey.name]: `${t.name}-${owner}`, ownerUserId: owner } as never);
    }
  }

  it('erases one person from every table kept per person, and leaves others alone', async () => {
    expect(ownedTables().length).toBeGreaterThan(5);
    await seed(A);
    await seed(B);
    const failed = await registry.clearOwner(A);
    expect(failed).toEqual([]);
    for (const t of ownedTables()) {
      expect(await t.where('ownerUserId').equals(A).count()).withContext(t.name).toBe(0);
      expect(await t.where('ownerUserId').equals(B).count()).withContext(t.name).toBe(1);
    }
    for (const t of ownedTables()) await t.where('ownerUserId').equals(B).delete();
  });

  it('removes browser-storage keys that carry the person id, and only those', async () => {
    const mine = [`madarflow.transaction-draft.v1.${A}`, `mf_plan_limits_${A}`, `madarflow.receipt-sync.v1.${A}`, `anything.new.${A}`];
    const others = [`madarflow.transaction-draft.v1.${B}`, 'madarflow_vault_prices', 'theme'];
    [...mine, ...others].forEach((k) => localStorage.setItem(k, '1'));
    await registry.clearOwner(A);
    mine.forEach((k) => expect(localStorage.getItem(k)).withContext(k).toBeNull());
    others.forEach((k) => expect(localStorage.getItem(k)).withContext(k).toBe('1'));
    others.forEach((k) => localStorage.removeItem(k));
  });

  it('does nothing without an id', async () => {
    localStorage.setItem('keep-me', '1');
    expect(await registry.clearOwner('')).toEqual([]);
    expect(localStorage.getItem('keep-me')).toBe('1');
    localStorage.removeItem('keep-me');
  });
});
