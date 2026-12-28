import { Injectable, inject, effect } from '@angular/core';
import {
  SyncEntity,
  SyncStatus,
  SyncOperation,
  SyncQueue,
} from 'src/app/shared/models/sync.model';
import { Observable, BehaviorSubject, from, of } from 'rxjs';
import { map, catchError, tap, take } from 'rxjs/operators';
import { DatabaseService } from './database.service';
import { TokenService } from 'src/app/modules/auth/services/token.service';
import { environment } from 'src/environments/environment';

/** Per account: a second account on this device must not skip its own older data. */
export const lastSyncKey = (ownerUserId: unknown): string =>
  `sync_lastSyncTime_${ownerUserId}`;

const RESTORED = 'offline_r_';

/** The id a record had before any restore: the same record, however many times it came back. */
const originOf = (row: any): string => {
  const id = [row._clientId, row._id].map(String).find((v) => v.startsWith(RESTORED));
  return id ? id.slice(RESTORED.length).replace(/_t\d+$/, '') : '';
};

const namesOf = (row: any): string[] =>
  [row._id, row._clientId, originOf(row)].filter(Boolean).map(String);

/** Finds the same record under any of the ids it has had. */
class SameRecords {
  private readonly names = new Map<string, any>();
  constructor(rows: any[]) {
    rows.forEach((row) => this.add(row));
  }
  add(row: any): void {
    namesOf(row).forEach((name) => this.names.set(name, row));
  }
  find(row: any): any {
    return namesOf(row).map((name) => this.names.get(name)).find(Boolean);
  }
  has(row: any): boolean {
    return !!this.find(row);
  }
}

const findSame = (rows: any[], row: any): any => new SameRecords(rows).find(row);

/**
 * The id of a restored record. It follows from the old one, so a second phone or a second restore
 * makes the same record and not a copy; one deleted after an earlier restore gets a new one.
 */
const restoredId = (row: any, current: any[]): string => {
  const id = RESTORED + (originOf(row) || row._clientId || row._id);
  const taken = current.some((r) => r._id === id || r._clientId === id);
  return taken ? `${id}_t${Date.now()}` : id;
};

@Injectable({
  providedIn: 'root',
})
export class OfflineStorageService {
  private db = inject(DatabaseService);
  private tokenService = inject(TokenService);

  private currentOwnerId(): string {
    const ownerId = this.tokenService.getUserId();
    if (!ownerId)
      throw new Error('Authenticated user is required for offline data');
    return String(ownerId);
  }

  private syncQueueSubject = new BehaviorSubject<SyncQueue>({
    operations: [],
    isProcessing: false,
    lastProcessed: new Date(),
    totalProcessed: 0,
    totalErrors: 0,
  });

  public syncQueue$ = this.syncQueueSubject.asObservable();

  constructor() {
    this.loadSyncQueue();
    effect(() => {
      this.tokenService.user();
      void this.loadSyncQueue();
    });
  }

  // ==================== ENTITY MANAGEMENT ====================

  saveEntity<T extends SyncEntity>(
    entityType: string,
    entity: T,
    operationType: 'CREATE' | 'UPDATE' = 'UPDATE'
  ): Observable<T> {
    return from(this.saveEntityAsync(entityType, entity, operationType));
  }

  /** Persist a server-confirmed entity without creating a new sync operation. */
  saveSyncedEntity<T extends SyncEntity>(
    entityType: string,
    entity: T
  ): Observable<T> {
    const ownerUserId = this.currentOwnerId();
    return from(
      (async () => {
        const table = this.db.getTable(entityType);
        const local = entity._clientId
          ? await table
              .where('[_clientId+ownerUserId]')
              .equals([entity._clientId, ownerUserId])
              .first()
          : null;
        await this.db.transaction(
          'rw',
          table,
          this.db.syncOperations,
          async () => {
            if (local && local._id !== entity._id)
              await table.delete(local._id);
            await this.dropWaitingEdits(ownerUserId, entityType, entity._id);
            await table.put({
              ...local,
              ...entity,
              ownerUserId,
              _syncStatus: SyncStatus.SYNCED,
              _lastModified: entity._lastModified || new Date(),
              _serverVersion: entity._version,
            });
          }
        );
        await this.loadSyncQueue();
        return entity;
      })()
    ).pipe(
      map(() => entity),
      catchError((error) => {
        console.error(`Error saving synced ${entityType}:`, error);
        return of(entity);
      })
    );
  }

  private async saveEntityAsync<T extends SyncEntity>(
    entityType: string,
    entity: T,
    operationType: 'CREATE' | 'UPDATE'
  ): Promise<T> {
    const ownerUserId = this.currentOwnerId();
    if (!entity._clientId && String(entity._id).startsWith('offline_'))
      entity = { ...entity, _clientId: entity._id };
    const table = this.db.getTable(entityType);
    const existing = await table.get(entity._id);
    if (existing?.ownerUserId && String(existing.ownerUserId) !== ownerUserId)
      throw new Error('Offline entity belongs to another user');

    let updatedEntity: T;
    if (existing) {
      updatedEntity = {
        ...existing,
        ...entity,
        ownerUserId,
        _lastModified: new Date(),
        _version: (existing._version || 0) + 1,
        _serverVersion: existing._serverVersion ?? existing._version,
        _syncStatus: SyncStatus.PENDING,
      };
    } else {
      updatedEntity = {
        ...entity,
        ownerUserId,
        _lastModified: new Date(),
        _version: 1,
        _serverVersion: undefined,
        _syncStatus: SyncStatus.PENDING,
      };
    }

    try {
      await this.db.transaction(
        'rw',
        table,
        this.db.syncOperations,
        async () => {
          await table.put(updatedEntity);
          await this.addToSyncQueueAsync(
            operationType,
            entityType,
            entity._id,
            updatedEntity
          );
        }
      );
    } catch (error) {
      throw error;
    }
    await this.loadSyncQueue();
    return updatedEntity;
  }

  getEntity<T extends SyncEntity>(
    entityType: string,
    id: string
  ): Observable<T | null> {
    const ownerUserId = this.tokenService.getUserId();
    if (!ownerUserId) return of(null);
    return from(this.db.getTable(entityType).get(id)).pipe(
      map((res) =>
        res && String(res.ownerUserId) === String(ownerUserId)
          ? (res as T)
          : null
      )
    );
  }

  getEntities<T extends SyncEntity>(entityType: string): Observable<T[]> {
    const ownerUserId = this.tokenService.getUserId();
    if (!ownerUserId) return of([]);
    const table = this.db.getTable(entityType);
    return from(
      table.where('ownerUserId').equals(String(ownerUserId)).toArray()
    ).pipe(
      tap((rows: any[]) => {
        if (entityType.toLowerCase().startsWith('categor')) {
        }
      }),
      map((res) => {
        const seen = new Set<string>();
        return (res as T[]).filter((entity: any) => {
          const key = entity._clientId || entity._id;
          if (!key || seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      })
    );
  }

  replaceEntities<T extends SyncEntity>(
    entityType: string,
    entities: T[]
  ): Observable<boolean> {
    const ownerUserId = this.currentOwnerId();
    return from(
      this.db
        .getTable(entityType)
        .bulkPut(entities.map((e) => ({ ...e, ownerUserId })))
    ).pipe(
      map(() => true),
      catchError((error) => {
        console.error(`Error replacing ${entityType} entities:`, error);
        return of(false);
      })
    );
  }

  /**
   * Brings back the transactions and categories of a backup that are not here now. What is here
   * stays as it is. They go to the account as new records: it either deleted the old ones or never
   * had them, so a copy under the old id would live on this phone only.
   *
   * Returns the id here of every category in the backup. Call `loadSyncQueue` once it is committed.
   */
  async restoreMissing(
    expenses: any[],
    categories: any[]
  ): Promise<Map<string, string>> {
    const ownerUserId = this.currentOwnerId();
    const categoryIds = new Map<string, string>();
    await this.db.transaction(
      'rw',
      this.db.expenses,
      this.db.categories,
      this.db.syncOperations,
      async () => {
        const mine = (table: any): Promise<any[]> =>
          table.where('ownerUserId').equals(ownerUserId).toArray();
        const currentExpenses = await mine(this.db.expenses);
        const currentCategories = await mine(this.db.categories);
        const deletedCategories = currentCategories.filter((c) => c._isDeleted);
        const liveCategories = currentCategories.filter((c) => !c._isDeleted);

        const add = async (
          type: 'category' | 'expense',
          backedUp: any,
          current: any[],
          fields: any,
          timestamp: Date
        ) => {
          const id = restoredId(backedUp, current);
          const row = {
            ...fields,
            _id: id,
            _clientId: id,
            _version: 1,
            ownerUserId,
            _isDeleted: false,
            _lastModified: new Date(),
            _syncStatus: SyncStatus.PENDING,
          };
          await this.db.getTable(type).put(row);
          await this.addToSyncQueueAsync('CREATE', type, row._id, row, timestamp);
          return row;
        };

        // Categories are sent first, whatever the size of a batch.
        const before = new Date(Date.now() - 1000);
        const bringCategory = async (c: any): Promise<string> => {
          let here =
            findSame(liveCategories, c) ??
            liveCategories.find(
              (row) =>
                row.title?.trim() === c.title.trim() &&
                (row.type ?? 'outcome') === (c.type ?? 'outcome')
            );
          if (!here) {
            here = await add(
              'category',
              c,
              currentCategories,
              {
                title: c.title.trim(),
                icon: c.icon || 'pricetag-outline',
                color: c.color || '#64748b',
                type: c.type === 'income' ? 'income' : 'outcome',
                order: Number.isFinite(c.order) ? c.order : 0,
                isActive: true,
              },
              before
            );
            liveCategories.push(here);
          }
          for (const id of [c._id, c._clientId])
            if (id) categoryIds.set(String(id), String(here._id));
          return String(here._id);
        };

        for (const c of categories) if (!c._isDeleted) await bringCategory(c);

        const liveExpenses = new SameRecords(
          currentExpenses.filter((e) => !e._isDeleted)
        );
        for (const e of expenses) {
          if (e._isDeleted || liveExpenses.has(e)) continue;
          const id = String(e.category?._id ?? e.category ?? '');
          let category = categoryIds.get(id);
          if (!category) {
            // Its category was deleted: it comes back with it, because it is what says whether
            // this was income or spending.
            const known =
              (e.category?.title && e.category) ||
              categories.find((c) => c._id === id || c._clientId === id) ||
              deletedCategories.find((c) => c._id === id || c._clientId === id);
            if (known?.title) {
              category = await bringCategory(known);
              categoryIds.set(id, category);
            } else {
              category = liveCategories.find((c) => c.isDefault)?._id;
            }
          }
          if (!category) throw new Error('RESTORE_CATEGORY_UNKNOWN');
          const row = await add(
            'expense',
            e,
            currentExpenses,
            {
              description: e.description,
              amount: e.amount,
              category,
              date: e.date,
              ...(e.accountId && { accountId: e.accountId }),
              ...(e.source && { source: e.source }),
              ...(e.captureRef && { captureRef: e.captureRef }),
            },
            new Date()
          );
          liveExpenses.add(row);
        }
      }
    );
    return categoryIds;
  }

  mergeEntities<T extends SyncEntity>(
    entityType: string,
    serverEntities: T[]
  ): Observable<boolean> {
    return from(this.mergeEntitiesAsync(entityType, serverEntities)).pipe(
      catchError((error) => {
        console.error(`Error merging ${entityType} entities:`, error);
        return of(false);
      })
    );
  }

  private async mergeEntitiesAsync<T extends SyncEntity>(
    entityType: string,
    serverEntities: T[]
  ): Promise<boolean> {
    const ownerUserId = this.currentOwnerId();
    const table = this.db.getTable(entityType);
    // One transaction: an edit saved while this runs must not be overwritten.
    return this.db.transaction(
      'rw',
      table,
      this.db.syncOperations,
      async () => {
        const [localEntities, operations] = await Promise.all([
          table.where('ownerUserId').equals(ownerUserId).toArray(),
          this.db.syncOperations
            .where('ownerUserId')
            .equals(ownerUserId)
            .toArray(),
        ]);
        const waitingIds = new Set(
          operations
            .filter((op) => op.entityType === entityType)
            .map((op) => op.entityId)
        );

        for (const serverEntity of serverEntities) {
          const matchingRows = localEntities.filter(
            (e: any) =>
              e._id === serverEntity._id ||
              (serverEntity._clientId &&
                (e._id === serverEntity._clientId ||
                  e._clientId === serverEntity._clientId))
          );
          const localEntity: any =
            matchingRows.find((e: any) => e._id === serverEntity._id) ??
            matchingRows[0];

          // A change made here is still waiting. Keep it: the push compares it with the
          // server and asks the user when another device changed the item too.
          if (matchingRows.some((e: any) => waitingIds.has(e._id))) continue;
          // An older answer (a cached or slow list) never replaces a newer revision.
          // Clocks are not compared: they differ between devices.
          if (
            localEntity?._id === serverEntity._id &&
            (serverEntity._version ?? 0) < (localEntity._serverVersion ?? 0)
          )
            continue;
          // Nothing to hide on this device.
          if (serverEntity._isDeleted && !localEntity) continue;

          for (const row of matchingRows) {
            if (row._id !== serverEntity._id) await table.delete(row._id);
          }
          // A deleted row stays as a tombstone so stale data cannot bring it back.
          await table.put({
            ...serverEntity,
            _serverVersion: serverEntity._version,
            ownerUserId,
            _syncStatus: SyncStatus.SYNCED,
          });
        }
        return true;
      }
    );
  }

  deleteEntity(entityType: string, id: string): Observable<boolean> {
    return from(this.deleteEntityAsync(entityType, id)).pipe(
      catchError((error) => {
        console.error(`Error deleting ${entityType}:`, error);
        return of(false);
      })
    );
  }

  private async deleteEntityAsync(
    entityType: string,
    id: string
  ): Promise<boolean> {
    const table = this.db.getTable(entityType);
    const deleted = await this.db.transaction(
      'rw',
      table,
      this.db.syncOperations,
      async () => {
        const entity = await table.get(id);
        if (!entity || String(entity.ownerUserId) !== this.currentOwnerId())
          return false;
        entity._isDeleted = true;
        entity._lastModified = new Date();
        entity._syncStatus = SyncStatus.PENDING;
        await table.put(entity);
        await this.addToSyncQueueAsync('DELETE', entityType, id, entity);
        return true;
      }
    );
    await this.loadSyncQueue();
    return deleted;
  }

  /** The server already deleted it: drop the row and any older change still waiting. */
  removeEntityHard(entityType: string, id: string): Promise<void> {
    const ownerUserId = this.currentOwnerId();
    const table = this.db.getTable(entityType);
    return this.db
      .transaction('rw', table, this.db.syncOperations, async () => {
        // Records of a deleted category stay, and it is what says they are income: without it
        // they would count as spending and move the balance by twice their amount.
        if (entityType === 'category')
          await table.update(id, {
            _isDeleted: true,
            _syncStatus: SyncStatus.SYNCED,
          });
        else await table.delete(id);
        await this.dropWaitingEdits(ownerUserId, entityType, id);
      })
      .then(() => this.loadSyncQueue())
      .catch(console.error);
  }

  private waitingOperations(
    ownerUserId: string,
    entityType: string,
    entityId: string
  ) {
    return this.db.syncOperations
      .where('ownerUserId')
      .equals(ownerUserId)
      .filter((op) => op.entityType === entityType && op.entityId === entityId);
  }

  /** An online save replaced these; pushing them later would conflict with it. */
  private dropWaitingEdits(
    ownerUserId: string,
    entityType: string,
    entityId: string
  ) {
    return this.waitingOperations(ownerUserId, entityType, entityId)
      .and((op) => op.status !== SyncStatus.CONFLICT)
      .delete();
  }

  // ==================== SYNC QUEUE MANAGEMENT ====================

  private generateId(): string {
    return Math.random().toString(36).substring(2, 9) + Date.now().toString(36);
  }

  addToSyncQueue(
    type: 'CREATE' | 'UPDATE' | 'DELETE',
    entityType: string,
    entityId: string,
    data: any
  ): void {
    this.addToSyncQueueAsync(type, entityType, entityId, data)
      .catch(console.error)
      .finally(() => this.loadSyncQueue());
  }

  private async addToSyncQueueAsync(
    type: 'CREATE' | 'UPDATE' | 'DELETE',
    entityType: string,
    entityId: string,
    data: any,
    timestamp = new Date()
  ): Promise<void> {
    const ownerUserId = this.currentOwnerId();
    // One waiting operation per item, always with a new id: the previous one may be on its
    // way to the server, and that answer must not remove this newer change from the queue.
    const waiting =
      type === 'CREATE'
        ? []
        : await this.waitingOperations(
            ownerUserId,
            entityType,
            entityId
          ).sortBy('timestamp');
    const first = waiting[0];
    const isCreate =
      type === 'CREATE' || waiting.some((op) => op.type === 'CREATE');
    const last = waiting[waiting.length - 1];
    const limited = type === 'UPDATE' && last?.error === 'PLAN_LIMIT_EXCEEDED';
    await this.db.syncOperations.bulkDelete(waiting.map((op) => op.id));
    if (type === 'DELETE' && isCreate) {
      // shortcut: assumes the server never got the create. If only its answer was lost, the
      // item returns with the next pull and has to be deleted again.
      await this.db.getTable(entityType).delete(entityId);
      return;
    }
    const operation: SyncOperation = {
      id: this.generateId(),
      type: isCreate ? 'CREATE' : type,
      entityType: entityType as any,
      entityId,
      data,
      timestamp,
      retryCount: limited ? last.retryCount : 0,
      maxRetries: 3,
      status: limited ? last.status : SyncStatus.PENDING,
      ...(limited && { error: last.error }),
      ownerUserId,
      baseServerVersion: isCreate
        ? undefined
        : first?.baseServerVersion ?? data._serverVersion,
      supersedesConflictId: last?.conflictId ?? last?.supersedesConflictId,
    };

    await this.db.syncOperations.put(operation);
  }

  async removeFromSyncQueue(operationId: string): Promise<void> {
    const ownerUserId = this.tokenService.getUserId();
    if (!ownerUserId) return;
    await this.db.syncOperations
      .where('[ownerUserId+status]')
      .anyOf([
        [String(ownerUserId), SyncStatus.PENDING],
        [String(ownerUserId), SyncStatus.ERROR],
      ])
      .filter((op) => op.id === operationId)
      .delete();
    await this.loadSyncQueue();
  }

  /** `localId` is the id the item had on this device before the server gave it `entityId`. */
  async markSynced(
    entityType: string,
    entityId: string,
    serverVersion: number,
    localId = entityId
  ): Promise<void> {
    const ownerUserId = this.currentOwnerId();
    const table = this.db.getTable(entityType);
    await this.db.transaction('rw', table, this.db.syncOperations, async () => {
      // Edited again while the push was running: that edit now builds on this revision.
      const editedAgain = await this.waitingOperations(
        ownerUserId,
        entityType,
        localId
      ).modify((op) => {
        op.entityId = entityId;
        op.baseServerVersion = serverVersion;
        if (op.type === 'CREATE') op.type = 'UPDATE';
      });
      await table.update(entityId, {
        _serverVersion: serverVersion,
        _version: serverVersion,
        _syncStatus: editedAgain ? SyncStatus.PENDING : SyncStatus.SYNCED,
        ownerUserId,
      });
    });
    await this.loadSyncQueue();
  }

  async markConflict(entityType: string, entityId: string): Promise<void> {
    const ownerUserId = this.currentOwnerId();
    await this.db.getTable(entityType).update(entityId, {
      _syncStatus: SyncStatus.CONFLICT,
      ownerUserId,
    });
  }

  async blockSyncOperation(
    operationId: string,
    conflictId: string,
    entityId?: string
  ): Promise<void> {
    const ownerUserId = this.tokenService.getUserId();
    if (!ownerUserId) return;
    const operations = () =>
      this.db.syncOperations.where('ownerUserId').equals(String(ownerUserId));
    const blocked = await operations()
      .filter((op) => op.id === operationId)
      .modify({ status: SyncStatus.CONFLICT, conflictId });
    // Edited again while the push was running: the newer edit takes over the review.
    if (!blocked && entityId) {
      await operations()
        .filter((op) => op.entityId === entityId)
        .modify({ supersedesConflictId: conflictId });
    }
    await this.loadSyncQueue();
  }

  /** Conflicts that were settled on another device no longer block this one. */
  async releaseResolvedConflicts(openConflictIds: string[]): Promise<void> {
    const open = new Set(openConflictIds.map(String));
    await this.db.syncOperations
      .where('ownerUserId')
      .equals(this.currentOwnerId())
      .filter(
        (op) =>
          op.status === SyncStatus.CONFLICT &&
          !!op.conflictId &&
          !open.has(op.conflictId)
      )
      .delete();
    await this.loadSyncQueue();
  }

  finalizeConflictResolution(
    entityType: string,
    entityId: string,
    conflictId: string,
    entity: any
  ): Observable<boolean> {
    const ownerUserId = this.currentOwnerId();
    const table = this.db.getTable(entityType);
    return from(
      (async () => {
        const finalized = await this.db.transaction(
          'rw',
          table,
          this.db.syncOperations,
          async () => {
            const local = await table.get(entityId);
            if (local && String(local.ownerUserId) !== ownerUserId)
              throw new Error('Offline entity belongs to another user');
            await table.put({
              ...local,
              ...entity,
              _id: entityId,
              ownerUserId,
              _syncStatus: SyncStatus.SYNCED,
              _serverVersion: entity._version,
            });
            await this.db.syncOperations
              .where('ownerUserId')
              .equals(ownerUserId)
              .filter(
                (op) => op.entityId === entityId && op.conflictId === conflictId
              )
              .delete();
            return true;
          }
        );
        await this.loadSyncQueue();
        return finalized;
      })()
    ).pipe(
      catchError((error) => {
        console.error('Error finalizing conflict resolution:', error);
        return of(false);
      })
    );
  }

  updateSyncOperation(
    operationId: string,
    updates: Partial<SyncOperation>
  ): void {
    const ownerUserId = this.tokenService.getUserId();
    if (!ownerUserId) return;
    this.db.syncOperations
      .where('ownerUserId')
      .equals(String(ownerUserId))
      .filter((op) => op.id === operationId)
      .modify(updates)
      .then(() => this.loadSyncQueue())
      .catch(console.error);
  }

  async recordSyncFailure(
    operationId: string,
    safeError = 'SYNC_OPERATION_FAILED'
  ): Promise<SyncOperation | null> {
    const ownerUserId = this.tokenService.getUserId();
    if (!ownerUserId) return null;
    const operation = await this.db.syncOperations
      .where('ownerUserId')
      .equals(String(ownerUserId))
      .filter((op) => op.id === operationId)
      .first();
    if (!operation) return null;
    if (operation.status !== SyncStatus.PENDING) return operation;

    // A plan-limit rejection never succeeds on retry, so it is terminal at once.
    const planLimit = safeError === 'PLAN_LIMIT_EXCEEDED';
    const maxRetries = Math.max(1, Number(operation.maxRetries || 3));
    const retryCount = planLimit
      ? maxRetries
      : Math.max(0, Number(operation.retryCount || 0)) + 1;
    const status =
      retryCount >= maxRetries ? SyncStatus.ERROR : SyncStatus.PENDING;
    const error = planLimit ? 'PLAN_LIMIT_EXCEEDED' : 'SYNC_OPERATION_FAILED';
    await this.db.syncOperations.update(operation.id, {
      retryCount,
      maxRetries,
      status,
      error,
    });
    await this.loadSyncQueue();
    return { ...operation, retryCount, maxRetries, status, error };
  }

  /**
   * A category the server refused because of the plan limit will never exist
   * there, so expenses that point at it can only fail with "Category not found".
   * Mark those pending expense operations with the same terminal limit error.
   * Returns how many operations were updated.
   */
  async failExpensesOfLimitedCategories(
    categoryIds: string[]
  ): Promise<number> {
    const ownerUserId = this.tokenService.getUserId();
    if (!ownerUserId || categoryIds.length === 0) return 0;
    const refused = new Set(categoryIds.map(String));
    const dependants = await this.db.syncOperations
      .where('ownerUserId')
      .equals(String(ownerUserId))
      .filter((op) => {
        if (op.entityType !== 'expense' || op.status !== SyncStatus.PENDING)
          return false;
        const category = op.data?.category;
        const ref = typeof category === 'object' ? category?._id : category;
        return ref != null && refused.has(String(ref));
      })
      .toArray();
    await Promise.all(
      dependants.map((op) =>
        this.db.syncOperations.update(op.id, {
          retryCount: Math.max(1, Number(op.maxRetries || 3)),
          status: SyncStatus.ERROR,
          error: 'PLAN_LIMIT_EXCEEDED',
        })
      )
    );
    if (dependants.length) await this.loadSyncQueue();
    return dependants.length;
  }

  /**
   * What this account has stored on the device, counted like the server does:
   * own (non-starter) categories, and this month's transactions. Deleted rows
   * never count.
   */
  async countPlanUsage(): Promise<{
    categories: number;
    transactionsThisMonth: number;
    autoCapturedThisMonth: number;
  }> {
    const ownerUserId = this.tokenService.getUserId();
    if (!ownerUserId) {
      return {
        categories: 0,
        transactionsThisMonth: 0,
        autoCapturedThisMonth: 0,
      };
    }
    const owner = String(ownerUserId);
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime();
    const [categories, expenses] = await Promise.all([
      this.db.categories.where('ownerUserId').equals(owner).toArray(),
      this.db.expenses.where('ownerUserId').equals(owner).toArray(),
    ]);
    const unique = <T extends { _id?: string; _clientId?: string }>(
      rows: T[]
    ) => {
      const seen = new Set<string>();
      return rows.filter((row) => {
        const key = row._clientId || row._id;
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    };
    const inMonth = unique(expenses as any[]).filter((e: any) => {
      if (e._isDeleted) return false;
      // The server counts when it recorded the row, not the transaction date.
      // A row it has not seen yet will be recorded now.
      if (String(e._id).startsWith('offline_')) return true;
      const time = new Date(e.createdAt ?? e.date).getTime();
      return Number.isFinite(time) && time >= start && time < end;
    });
    // Same rule as the server: captured items have their own allowance.
    const isAuto = (e: any) =>
      e.source === 'notification' || e.source === 'sms';
    return {
      autoCapturedThisMonth: inMonth.filter(isAuto).length,
      categories: unique(categories as any[]).filter(
        (c: any) => !c._isDeleted && !c.isStarter && !c.isDefault
      ).length,
      transactionsThisMonth: inMonth.filter((e: any) => !isAuto(e)).length,
    };
  }

  /** Operations the server refused because of the plan limit. */
  async getPlanLimitedOperations(): Promise<SyncOperation[]> {
    const ownerUserId = this.tokenService.getUserId();
    if (!ownerUserId) return [];
    return this.db.syncOperations
      .where('ownerUserId')
      .equals(String(ownerUserId))
      .filter(
        (op) =>
          op.status === SyncStatus.ERROR && op.error === 'PLAN_LIMIT_EXCEEDED'
      )
      .toArray();
  }

  /**
   * Expenses of a category that was already refused for the limit must not be
   * pushed: the category will never exist on the server.
   */
  async failDependentsOfLimitedCategories(): Promise<number> {
    const limited = await this.getPlanLimitedOperations();
    const categoryIds = limited
      .filter((op) => op.entityType === 'category')
      .map((op) => op.entityId);
    return this.failExpensesOfLimitedCategories(categoryIds);
  }

  /** Give refused operations a fresh set of attempts (limit raised or usage dropped). */
  async requeuePlanLimitedOperations(): Promise<number> {
    const limited = await this.getPlanLimitedOperations();
    await Promise.all(
      limited.map((op) =>
        this.db.syncOperations.update(op.id, {
          retryCount: 0,
          status: SyncStatus.PENDING,
          error: undefined,
        })
      )
    );
    if (limited.length) await this.loadSyncQueue();
    return limited.length;
  }

  /**
   * Remove refused records from this device for good: the local row and its
   * queued operation. Returns how many operations were discarded.
   */
  async discardPlanLimitedOperations(): Promise<number> {
    const limited = await this.getPlanLimitedOperations();
    await Promise.all(
      limited.map(async (op) => {
        // Only a refused create exists solely on this device. A refused edit
        // belongs to a record the server already has: drop the edit, keep the row.
        if (
          op.type === 'CREATE' &&
          (op.entityType === 'category' || op.entityType === 'expense')
        ) {
          await this.db.getTable(op.entityType).delete(op.entityId);
        }
        await this.db.syncOperations.delete(op.id);
      })
    );
    if (limited.length) await this.loadSyncQueue();
    return limited.length;
  }

  async persistSyncReceipt(
    operationId: string,
    receiptId: string
  ): Promise<void> {
    const ownerUserId = this.tokenService.getUserId();
    if (!ownerUserId || !receiptId) return;
    const operation = await this.db.syncOperations
      .where('ownerUserId')
      .equals(String(ownerUserId))
      .filter((op) => op.id === operationId)
      .first();
    if (operation)
      await this.db.syncOperations.update(operation.id, { receiptId });
  }

  /** Everything the server does not have yet: waiting, failed, refused by the plan or in conflict. */
  getUnsentOperations(): Observable<SyncOperation[]> {
    const ownerUserId = this.tokenService.getUserId();
    if (!ownerUserId) return of([]);
    return this.syncQueue$.pipe(
      take(1),
      map((queue) =>
        queue.operations.filter(
          (op) => op.ownerUserId === String(ownerUserId) && op.status !== SyncStatus.SYNCED
        )
      )
    );
  }

  getPendingOperations(): Observable<SyncOperation[]> {
    const ownerUserId = this.tokenService.getUserId();
    if (!ownerUserId) return of([]);
    return this.syncQueue$.pipe(
      take(1),
      map((queue) =>
        queue.operations.filter(
          (op) =>
            op.ownerUserId === String(ownerUserId) &&
            op.status === SyncStatus.PENDING
        )
      )
    );
  }

  reconcileServerId(
    entityType: string,
    localId: string,
    serverId: string
  ): Observable<boolean> {
    return from(
      (async () => {
        const ownerUserId = this.currentOwnerId();
        const table = this.db.getTable(entityType);
        const localRows = await table
          .where('ownerUserId')
          .equals(ownerUserId)
          .toArray();
        const local = localRows.find(
          (row: any) => row._id === localId || row._clientId === localId
        );
        const logicalId = local?._clientId || localId;
        const matchingRows = localRows.filter(
          (row: any) =>
            row._clientId === logicalId ||
            row._id === logicalId ||
            row._id === serverId
        );
        if (!local && matchingRows.length === 0) return false;
        await this.db.transaction('rw', table, async () => {
          for (const row of matchingRows) {
            if (row._id !== serverId) {
              await table.delete(row._id);
            }
          }
          const authoritative =
            matchingRows.find((row: any) => row._id === serverId) || local;
          await table.put({
            ...authoritative,
            _id: serverId,
            _clientId: logicalId,
            ownerUserId,
            _syncStatus: SyncStatus.SYNCED,
          });
        });
        const after = await table
          .where('ownerUserId')
          .equals(ownerUserId)
          .toArray();
        const rows = after.filter(
          (row: any) =>
            row._clientId === logicalId ||
            row._id === logicalId ||
            row._id === serverId
        );
        return true;
      })()
    );
  }

  async loadSyncQueue() {
    try {
      const ownerUserId = this.tokenService.getUserId();
      const ops = ownerUserId
        ? await this.db.syncOperations
            .where('ownerUserId')
            .equals(String(ownerUserId))
            .toArray()
        : [];
      const currentQueue = this.syncQueueSubject.value;
      this.syncQueueSubject.next({
        ...currentQueue,
        operations: ops,
      });
    } catch (error) {
      console.error('Error loading sync queue:', error);
    }
  }

  // ==================== CLEANUP ====================

  clearOfflineData(): Observable<boolean> {
    const ownerUserId = this.tokenService.getUserId();
    if (!ownerUserId) return of(false);
    return from(
      Promise.all([
        this.db.expenses
          .where('ownerUserId')
          .equals(String(ownerUserId))
          .delete(),
        this.db.categories
          .where('ownerUserId')
          .equals(String(ownerUserId))
          .delete(),
        this.db.syncOperations
          .where('ownerUserId')
          .equals(String(ownerUserId))
          .delete(),
      ])
    ).pipe(
      tap(() => this.loadSyncQueue()),
      map(() => {
        // The next sync has to fetch everything again, not only what is new.
        localStorage.removeItem(lastSyncKey(ownerUserId));
        this.syncQueueSubject.next({
          operations: [],
          isProcessing: false,
          lastProcessed: new Date(),
          totalProcessed: 0,
          totalErrors: 0,
        });
        return true;
      }),
      catchError((error) => {
        console.error('Error clearing offline data:', error);
        return of(false);
      })
    );
  }

  getStorageSize(): Observable<number> {
    const ownerUserId = this.tokenService.getUserId();
    if (!ownerUserId) return of(0);
    return from(
      Promise.all([
        this.db.expenses
          .where('ownerUserId')
          .equals(String(ownerUserId))
          .count(),
        this.db.categories
          .where('ownerUserId')
          .equals(String(ownerUserId))
          .count(),
        this.db.syncOperations
          .where('ownerUserId')
          .equals(String(ownerUserId))
          .count(),
      ])
    ).pipe(map(([expenses, categories, ops]) => expenses + categories + ops));
  }
}
