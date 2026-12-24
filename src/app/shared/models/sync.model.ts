export interface SyncEntity {
  _id: string;
  _syncStatus: SyncStatus;
  _lastModified: Date | string;
  _version?: number;
  _serverVersion?: number;
  _isDeleted?: boolean;
  _clientId?: string;
  _conflictData?: any;
  ownerUserId?: string;
}

export enum SyncStatus {
  SYNCED = 'synced',
  PENDING = 'pending',
  CONFLICT = 'conflict',
  ERROR = 'error',
  OFFLINE = 'offline',
}

export interface SyncMetadata {
  lastSyncTime: Date | null;
  totalEntities: number;
  pendingCount: number;
  conflictCount: number;
  errorCount: number;
  isOnline: boolean;
  isSyncing: boolean;
}

export interface SyncIndicatorState {
  pendingCount: number;
  errorCount: number;
  isSyncing: boolean;
  isOffline: boolean;
  hasPendingChanges: boolean;
  hasSyncErrors: boolean;
}

export interface SyncOperation {
  id: string;
  type: 'CREATE' | 'UPDATE' | 'DELETE';
  entityType: 'expense' | 'category' | 'user';
  entityId: string;
  data: any;
  timestamp: Date | string;
  retryCount: number;
  maxRetries: number;
  status: SyncStatus;
  error?: string;
  conflictId?: string;
  ownerUserId?: string;
  baseServerVersion?: number;
  receiptId?: string;
  /** An open conflict of the same item that this newer edit replaces. */
  supersedesConflictId?: string;
}

export interface ConflictResolution {
  conflictId?: string;
  entityId: string;
  entityType: string;
  localData: any;
  serverData: any;
  resolution: 'local' | 'server' | 'merge';
  mergedData?: any;
  timestamp: Date;
}

export interface SyncConfig {
  autoSync: boolean;
  syncInterval: number; // in milliseconds
  maxRetries: number;
  conflictResolution: 'local' | 'server' | 'prompt';
  batchSize: number;
  enableOfflineMode: boolean;
}

export interface SyncQueue {
  operations: SyncOperation[];
  isProcessing: boolean;
  lastProcessed: Date;
  totalProcessed: number;
  totalErrors: number;
}

export interface OfflineData {
  expenses: any[];
  categories: any[];
  user: any;
  lastBackup: Date;
  version: string;
}

export interface SyncProgress {
  current: number;
  total: number;
  percentage: number;
  currentOperation: string;
  isComplete: boolean;
  errors: string[];
}
