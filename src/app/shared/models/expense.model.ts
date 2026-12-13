import { Category } from './category.model';

export interface Expense {
  _id: string;
  description: string;
  amount: number;
  category: Category | string; // Can be a populated object or just an ID
  date: Date;
  user: string; // User ID
  accountId?: string | null;
  source?: 'manual' | 'receipt' | 'notification' | 'sms' | 'voice' | 'recurring';
  captureRef?: string;
  createdAt?: Date;
  updatedAt?: Date;
}
