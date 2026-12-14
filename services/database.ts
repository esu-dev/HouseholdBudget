import * as FileSystem from 'expo-file-system/legacy';
import * as SQLite from 'expo-sqlite';
import { CATEGORIES, MajorCategory, MinorCategory } from '../constants/categories';
import { Account } from '../types/account';
import { Budget, CreateBudgetInput } from '../types/budget';
import { CreateTransactionInput, Transaction } from '../types/transaction';
import { CreateFixedExpenseInput, FixedExpense, UpdateFixedExpenseInput } from '../types/fixedExpense';
import { AddSavingInput, CreateWishlistInput, UpdateWishlistInput, WishlistItem, WishlistSaving } from '../types/wishlist';

const DATABASE_NAME = 'household_budget.db';

export const initDatabase = async () => {
  const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
  
  // Create tables
  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      card_type TEXT DEFAULT 'none',
      login_url TEXT,
      closing_day INTEGER,
      withdrawal_day INTEGER,
      withdrawal_account_id TEXT,
      display_order INTEGER DEFAULT 0,
      billing_start_date TEXT,
      exclude_from_net_worth INTEGER DEFAULT 0,
      is_hidden INTEGER DEFAULT 0,
      last_imported_at TEXT,
      last_email_imported_at TEXT,
      initial_balance INTEGER DEFAULT 0,
      FOREIGN KEY (withdrawal_account_id) REFERENCES accounts(id)
    );
    
    CREATE TABLE IF NOT EXISTS major_categories (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      icon TEXT NOT NULL,
      color TEXT NOT NULL,
      type TEXT NOT NULL,
      display_order INTEGER DEFAULT 0
    );
    
    CREATE TABLE IF NOT EXISTS minor_categories (
      id TEXT PRIMARY KEY,
      parent_id TEXT NOT NULL,
      label TEXT NOT NULL,
      display_order INTEGER DEFAULT 0,
      FOREIGN KEY (parent_id) REFERENCES major_categories(id) ON DELETE CASCADE
    );
    
    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      amount INTEGER NOT NULL,
      category_id TEXT NOT NULL,
      account_id TEXT NOT NULL,
      to_account_id TEXT,
      date TEXT NOT NULL,
      memo TEXT,
      payee TEXT,
      transfer_id INTEGER,
      fee INTEGER DEFAULT 0,
      import_hash TEXT UNIQUE,
      is_deferred INTEGER DEFAULT 0,
      exclude_from_balance INTEGER DEFAULT 0,
      exclude_from_budget INTEGER DEFAULT 0,
      budget_amount INTEGER DEFAULT NULL,
      tags TEXT,
      is_planned INTEGER DEFAULT 0,
      auto_delete_date TEXT,
      FOREIGN KEY (account_id) REFERENCES accounts(id)
    );

    CREATE TABLE IF NOT EXISTS csv_category_mappings (
      external_name TEXT PRIMARY KEY,
      internal_id TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS csv_account_mappings (
      external_name TEXT PRIMARY KEY,
      internal_id TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payee_category_mappings (
      payee TEXT PRIMARY KEY,
      category_id TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS budgets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      month TEXT NOT NULL,
      category_id TEXT NOT NULL,
      amount INTEGER NOT NULL,
      UNIQUE(month, category_id)
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ignored_payees (
      payee TEXT PRIMARY KEY
    );

    CREATE TABLE IF NOT EXISTS wishlists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      target_amount INTEGER NOT NULL,
      saved_amount INTEGER DEFAULT 0,
      memo TEXT,
      category_id TEXT,
      target_date TEXT,
      status TEXT DEFAULT 'saving',
      display_order INTEGER DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wishlist_savings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      wishlist_id INTEGER NOT NULL,
      account_id TEXT NOT NULL,
      amount INTEGER NOT NULL,
      date TEXT NOT NULL,
      memo TEXT,
      transaction_id INTEGER,
      created_at TEXT NOT NULL,
      FOREIGN KEY (wishlist_id) REFERENCES wishlists(id) ON DELETE CASCADE,
      FOREIGN KEY (account_id) REFERENCES accounts(id)
    );

    CREATE TABLE IF NOT EXISTS fixed_expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      amount INTEGER NOT NULL,
      category_id TEXT NOT NULL,
      account_id TEXT NOT NULL,
      payment_day INTEGER NOT NULL DEFAULT 1,
      payee TEXT,
      memo TEXT,
      is_active INTEGER DEFAULT 1,
      created_at TEXT NOT NULL,
      FOREIGN KEY (account_id) REFERENCES accounts(id)
    );
  `);

  // Migration: Create fixed_expenses table if it doesn't exist
  try {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS fixed_expenses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        amount INTEGER NOT NULL,
        category_id TEXT NOT NULL,
        account_id TEXT NOT NULL,
        payment_day INTEGER NOT NULL DEFAULT 1,
        payee TEXT,
        memo TEXT,
        is_active INTEGER DEFAULT 1,
        created_at TEXT NOT NULL,
        FOREIGN KEY (account_id) REFERENCES accounts(id)
      );
    `);
  } catch (e) {}

  // Migration: Add account_id to transactions if it doesn't exist
  try {
    await db.execAsync('ALTER TABLE transactions ADD COLUMN account_id TEXT DEFAULT "cash"');
  } catch (e) {}

  // Migration: Add payee to transactions if it doesn't exist
  try {
    await db.execAsync('ALTER TABLE transactions ADD COLUMN payee TEXT');
  } catch (e) {}

  // Migration: Add card_type to accounts if it doesn't exist
  try {
    await db.execAsync('ALTER TABLE accounts ADD COLUMN card_type TEXT DEFAULT "none"');
  } catch (e) {}

  // Migration: Add login_url to accounts if it doesn't exist
  try {
    await db.execAsync('ALTER TABLE accounts ADD COLUMN login_url TEXT');
  } catch (e) {}

  // Migration: Add closing_day to accounts if it doesn't exist
  try {
    await db.execAsync('ALTER TABLE accounts ADD COLUMN closing_day INTEGER');
  } catch (e) {}

  // Migration: Add withdrawal_day to accounts if it doesn't exist
  try {
    await db.execAsync('ALTER TABLE accounts ADD COLUMN withdrawal_day INTEGER');
  } catch (e) {}

  // Migration: Add withdrawal_account_id to accounts if it doesn't exist
  try {
    await db.execAsync('ALTER TABLE accounts ADD COLUMN withdrawal_account_id TEXT');
  } catch (e) {}

  // Migration: Add transfer_id to transactions if it doesn't exist
  try {
    await db.execAsync('ALTER TABLE transactions ADD COLUMN transfer_id INTEGER');
  } catch (e) {}

  // Migration: Add fee to transactions if it doesn't exist
  try {
    await db.execAsync('ALTER TABLE transactions ADD COLUMN fee INTEGER DEFAULT 0');
  } catch (e) {}

  // Migration: Add to_account_id to transactions if it doesn't exist
  try {
    await db.execAsync('ALTER TABLE transactions ADD COLUMN to_account_id TEXT');
  } catch (e) {}
  
  try {
    await db.execAsync('ALTER TABLE accounts ADD COLUMN display_order INTEGER DEFAULT 0');
  } catch (e) {}

  try {
    await db.execAsync('ALTER TABLE major_categories ADD COLUMN display_order INTEGER DEFAULT 0');
  } catch (e) {}

  try {
    await db.execAsync('ALTER TABLE minor_categories ADD COLUMN display_order INTEGER DEFAULT 0');
  } catch (e) {}

  // Migration: Add import_hash to transactions if it doesn't exist
  try {
    await db.execAsync('ALTER TABLE transactions ADD COLUMN import_hash TEXT');
    await db.execAsync('CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_import_hash ON transactions(import_hash)');
  } catch (e) {}

  // Migration: Add is_deferred to transactions if it doesn't exist
  try {
    await db.execAsync('ALTER TABLE transactions ADD COLUMN is_deferred INTEGER DEFAULT 0');
  } catch (e) {}

  // Migration: Add exclude_from_balance to transactions if it doesn't exist
  try {
    await db.execAsync('ALTER TABLE transactions ADD COLUMN exclude_from_balance INTEGER DEFAULT 0');
  } catch (e) {}

  // Migration: Add exclude_from_budget to transactions if it doesn't exist
  try {
    await db.execAsync('ALTER TABLE transactions ADD COLUMN exclude_from_budget INTEGER DEFAULT 0');
  } catch (e) {}

  // Migration: Add budget_amount to transactions if it doesn't exist
  try {
    await db.execAsync('ALTER TABLE transactions ADD COLUMN budget_amount INTEGER DEFAULT NULL');
  } catch (e) {}

  // Migration: Add tags to transactions if it doesn't exist
  try {
    await db.execAsync('ALTER TABLE transactions ADD COLUMN tags TEXT');
  } catch (e) {}

  // Migration: Add is_planned to transactions if it doesn't exist
  try {
    await db.execAsync('ALTER TABLE transactions ADD COLUMN is_planned INTEGER DEFAULT 0');
  } catch (e) {}

  // Migration: Add auto_delete_date to transactions if it doesn't exist
  try {
    await db.execAsync('ALTER TABLE transactions ADD COLUMN auto_delete_date TEXT');
  } catch (e) {}

  // Migration: Add billing_start_date to accounts if it doesn't exist
  try {
    await db.execAsync('ALTER TABLE accounts ADD COLUMN billing_start_date TEXT');
  } catch (e) {}

  // Migration: Add exclude_from_net_worth to accounts if it doesn't exist
  try {
    await db.execAsync('ALTER TABLE accounts ADD COLUMN exclude_from_net_worth INTEGER DEFAULT 0');
  } catch (e) {}

  try {
    await db.execAsync('ALTER TABLE accounts ADD COLUMN is_hidden INTEGER DEFAULT 0');
  } catch (e) {}

  try {
    await db.execAsync('ALTER TABLE accounts ADD COLUMN last_imported_at TEXT');
  } catch (e) {}

  // Migration: Add last_email_imported_at to accounts if it doesn't exist
  try {
    await db.execAsync('ALTER TABLE accounts ADD COLUMN last_email_imported_at TEXT');
  } catch (e) {}

  // Migration: Add initial_balance to accounts if it doesn't exist
  try {
    await db.execAsync('ALTER TABLE accounts ADD COLUMN initial_balance INTEGER DEFAULT 0');
  } catch (e) {}

  // Migration: Add credit_limit to accounts if it doesn't exist
  try {
    await db.execAsync('ALTER TABLE accounts ADD COLUMN credit_limit INTEGER');
  } catch (e) {}
  
  // Insert default accounts if empty
  const accountCount = await db.getFirstAsync<{count: number}>('SELECT COUNT(*) as count FROM accounts');
  if (!accountCount || accountCount.count === 0) {
    await db.execAsync(`
      INSERT INTO accounts (id, name, type, display_order) VALUES ('cash', '現金', 'cash', 0);
    `);
  }

  // Seed categories if empty
  const majorCount = await db.getFirstAsync<{count: number}>('SELECT COUNT(*) as count FROM major_categories');
  if (!majorCount || majorCount.count === 0) {
    for (const major of CATEGORIES) {
      await db.runAsync(
        'INSERT INTO major_categories (id, label, icon, color, type, display_order) VALUES (?, ?, ?, ?, ?, ?)',
        major.id, major.label, major.icon, major.color, major.type, major.displayOrder
      );
      for (const minor of major.subCategories) {
        await db.runAsync(
          'INSERT INTO minor_categories (id, parent_id, label, display_order) VALUES (?, ?, ?, ?)',
          minor.id, major.id, minor.label, minor.displayOrder
        );
      }
    }
  }

  // Ensure 'transfer' category exists for existing databases
  await db.runAsync(
    'INSERT OR IGNORE INTO minor_categories (id, parent_id, label) VALUES (?, ?, ?)',
    'transfer', 'others_group', '振替'
  );
  
  return db;
};

export const databaseService = {
  // Payee - Category Mappings
  async upsertPayeeCategoryMapping(payee: string, categoryId: string): Promise<void> {
    if (!payee || !categoryId) return;
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.runAsync(
      'INSERT OR REPLACE INTO payee_category_mappings (payee, category_id) VALUES (?, ?)',
      payee,
      categoryId
    );
  },

  async getCategoryByPayee(payee: string): Promise<string | null> {
    if (!payee) return null;
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    const result = await db.getFirstAsync<{category_id: string}>(
      'SELECT category_id FROM payee_category_mappings WHERE payee = ?',
      payee
    );
    return result ? result.category_id : null;
  },

  async getAllPayeeCategoryMappings(): Promise<Record<string, string>> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    const rows = await db.getAllAsync<{payee: string, category_id: string}>(
      'SELECT * FROM payee_category_mappings'
    );
    const mapping: Record<string, string> = {};
    rows.forEach(row => {
      mapping[row.payee] = row.category_id;
    });
    return mapping;
  },

  async deletePayeeCategoryMapping(payee: string): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.runAsync('DELETE FROM payee_category_mappings WHERE payee = ?', payee);
  },

  async getIgnoredPayees(): Promise<string[]> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    const rows = await db.getAllAsync<{payee: string}>(
      'SELECT payee FROM ignored_payees'
    );
    return rows.map(row => row.payee);
  },

  async addIgnoredPayee(payee: string): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.runAsync(
      'INSERT OR IGNORE INTO ignored_payees (payee) VALUES (?)',
      payee
    );
    // 学習済みの対応関係があれば削除
    await db.runAsync(
      'DELETE FROM payee_category_mappings WHERE payee = ?',
      payee
    );
  },

  async removeIgnoredPayee(payee: string): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.runAsync(
      'DELETE FROM ignored_payees WHERE payee = ?',
      payee
    );
  },

  async isPayeeIgnored(payee: string): Promise<boolean> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    const result = await db.getFirstAsync<{payee: string}>(
      'SELECT payee FROM ignored_payees WHERE payee = ?',
      payee
    );
    return !!result;
  },

  async getDatabasePath(): Promise<string> {
    return `${FileSystem.documentDirectory}SQLite/${DATABASE_NAME}`;
  },

  // Transactions
  async addTransaction(transaction: CreateTransactionInput): Promise<number> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    const tagsJson = transaction.tags && transaction.tags.length > 0 ? JSON.stringify(transaction.tags) : null;
    const result = await db.runAsync(
      'INSERT INTO transactions (amount, category_id, account_id, to_account_id, date, memo, payee, transfer_id, fee, import_hash, is_deferred, exclude_from_balance, exclude_from_budget, budget_amount, tags, is_planned, auto_delete_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      transaction.amount,
      transaction.category_id,
      transaction.account_id,
      transaction.to_account_id ?? null,
      transaction.date,
      transaction.memo ?? null,
      transaction.payee ?? null,
      transaction.transfer_id ?? null,
      transaction.fee ?? 0,
      transaction.import_hash ?? null,
      transaction.is_deferred ? 1 : 0,
      transaction.exclude_from_balance ? 1 : 0,
      transaction.exclude_from_budget ? 1 : 0,
      transaction.budget_amount !== undefined ? transaction.budget_amount : null,
      tagsJson,
      transaction.is_planned ? 1 : 0,
      transaction.auto_delete_date ?? null
    );

    if (transaction.payee) {
      const isIgnored = await this.isPayeeIgnored(transaction.payee);
      if (!isIgnored) {
        await this.upsertPayeeCategoryMapping(transaction.payee, transaction.category_id);
      }
    }

    return result.lastInsertRowId;
  },

  async updateTransaction(transaction: Transaction): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    const tagsJson = transaction.tags && transaction.tags.length > 0 ? JSON.stringify(transaction.tags) : null;
    await db.runAsync(
      'UPDATE transactions SET amount = ?, category_id = ?, account_id = ?, to_account_id = ?, date = ?, memo = ?, payee = ?, transfer_id = ?, fee = ?, import_hash = ?, is_deferred = ?, exclude_from_balance = ?, exclude_from_budget = ?, budget_amount = ?, tags = ?, is_planned = ?, auto_delete_date = ? WHERE id = ?',
      transaction.amount,
      transaction.category_id,
      transaction.account_id,
      transaction.to_account_id ?? null,
      transaction.date,
      transaction.memo ?? null,
      transaction.payee ?? null,
      transaction.transfer_id ?? null,
      transaction.fee ?? 0,
      transaction.import_hash ?? null,
      transaction.is_deferred ? 1 : 0,
      transaction.exclude_from_balance ? 1 : 0,
      transaction.exclude_from_budget ? 1 : 0,
      transaction.budget_amount !== undefined ? transaction.budget_amount : null,
      tagsJson,
      transaction.is_planned ? 1 : 0,
      transaction.auto_delete_date ?? null,
      transaction.id
    );

    if (transaction.payee) {
      const isIgnored = await this.isPayeeIgnored(transaction.payee);
      if (!isIgnored) {
        await this.upsertPayeeCategoryMapping(transaction.payee, transaction.category_id);
      }
    }
  },

  async getAllTransactions(): Promise<Transaction[]> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    const rows = await db.getAllAsync<any>(
      'SELECT t.* FROM transactions t JOIN accounts a ON t.account_id = a.id ORDER BY t.date DESC'
    );
    return rows.map(row => {
      let parsedTags: string[] = [];
      if (row.tags) {
        try {
          parsedTags = JSON.parse(row.tags);
        } catch (e) {
          parsedTags = [];
        }
      }
      return {
        ...row,
        is_deferred: row.is_deferred === 1,
        exclude_from_balance: row.exclude_from_balance === 1,
        exclude_from_budget: row.exclude_from_budget === 1,
        budget_amount: row.budget_amount !== null && row.budget_amount !== undefined ? Number(row.budget_amount) : null,
        tags: parsedTags,
        is_planned: row.is_planned === 1,
        auto_delete_date: row.auto_delete_date || null
      };
    });
  },

  async searchTransactions(query: string): Promise<Transaction[]> {
    const trimmedQuery = query.trim();
    if (!trimmedQuery) {
      return this.getAllTransactions();
    }

    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    const likeQuery = `%${trimmedQuery}%`;
    const rows = await db.getAllAsync<any>(
      `SELECT t.*
       FROM transactions t
       LEFT JOIN accounts a ON t.account_id = a.id
       WHERE LOWER(COALESCE(t.memo, '')) LIKE LOWER(?)
          OR LOWER(COALESCE(t.payee, '')) LIKE LOWER(?)
          OR LOWER(COALESCE(a.name, '')) LIKE LOWER(?)
          OR LOWER(COALESCE(t.category_id, '')) LIKE LOWER(?)
          OR CAST(t.amount AS TEXT) LIKE ?
       ORDER BY t.date DESC`,
      likeQuery,
      likeQuery,
      likeQuery,
      likeQuery,
      likeQuery
    );

    return rows.map(row => {
      let parsedTags: string[] = [];
      if (row.tags) {
        try {
          parsedTags = JSON.parse(row.tags);
        } catch (e) {
          parsedTags = [];
        }
      }
      return {
        ...row,
        is_deferred: row.is_deferred === 1,
        exclude_from_balance: row.exclude_from_balance === 1,
        exclude_from_budget: row.exclude_from_budget === 1,
        budget_amount: row.budget_amount !== null && row.budget_amount !== undefined ? Number(row.budget_amount) : null,
        tags: parsedTags,
        is_planned: row.is_planned === 1,
        auto_delete_date: row.auto_delete_date || null
      };
    });
  },

  async deleteTransaction(id: number): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    
    // Check if it's a transfer
    const transaction = await db.getFirstAsync<{transfer_id: number | null}>(
      'SELECT transfer_id FROM transactions WHERE id = ?',
      id
    );

    if (transaction?.transfer_id) {
      // If it's a transfer, delete both linked transactions
      await db.runAsync('DELETE FROM transactions WHERE transfer_id = ?', transaction.transfer_id);
    } else {
      await db.runAsync('DELETE FROM transactions WHERE id = ?', id);
    }
  },

  async deletePlannedTransactions(ids: number[]): Promise<void> {
    if (ids.length === 0) return;
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    const placeholders = ids.map(() => '?').join(',');

    // 振替の関連取引も検索して一括削除
    const transfers = await db.getAllAsync<{transfer_id: number}>(
      `SELECT DISTINCT transfer_id FROM transactions WHERE id IN (${placeholders}) AND transfer_id IS NOT NULL`,
      ...ids
    );
    if (transfers.length > 0) {
      const transferIds = transfers.map(t => t.transfer_id);
      const tPlaceholders = transferIds.map(() => '?').join(',');
      await db.runAsync(`DELETE FROM transactions WHERE transfer_id IN (${tPlaceholders})`, ...transferIds);
    }
    await db.runAsync(`DELETE FROM transactions WHERE id IN (${placeholders})`, ...ids);
  },

  async getExpiredPlannedTransactions(currentDateStr?: string): Promise<Transaction[]> {
    const today = currentDateStr || (() => {
      const now = new Date();
      return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    })();
    const all = await this.getAllTransactions();
    return all.filter(t => t.is_planned && (t.auto_delete_date || t.date.slice(0, 10)) <= today);
  },

  // Accounts
  async getAllAccounts(): Promise<Account[]> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    const rows = await db.getAllAsync<any>('SELECT * FROM accounts ORDER BY display_order ASC');
    return rows.map(row => ({
      id: row.id,
      name: row.name,
      type: row.type,
      cardType: row.card_type,
      loginUrl: row.login_url,
      closingDay: row.closing_day,
      withdrawalDay: row.withdrawal_day,
      withdrawalAccountId: row.withdrawal_account_id,
      displayOrder: row.display_order,
      billingStartDate: row.billing_start_date,
      excludeFromNetWorth: row.exclude_from_net_worth === 1,
      isHidden: row.is_hidden === 1,
      lastImportedAt: row.last_imported_at,
      lastEmailImportedAt: row.last_email_imported_at,
      initialBalance: row.initial_balance || 0,
      creditLimit: row.credit_limit
    }));
  },

  async updateAccountsOrder(accounts: { id: string, displayOrder: number }[]): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.execAsync('BEGIN TRANSACTION;');
    try {
      for (const account of accounts) {
        await db.runAsync(
          'UPDATE accounts SET display_order = ? WHERE id = ?',
          account.displayOrder, account.id
        );
      }
      await db.execAsync('COMMIT;');
    } catch (e) {
      await db.execAsync('ROLLBACK;');
      throw e;
    }
  },

  async deleteAccount(id: string): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.execAsync('BEGIN TRANSACTION;');
    try {
      await db.runAsync('DELETE FROM transactions WHERE account_id = ? OR to_account_id = ?', id, id);
      await db.runAsync('DELETE FROM accounts WHERE id = ?', id);
      await db.execAsync('COMMIT;');
    } catch (e) {
      await db.execAsync('ROLLBACK;');
      throw e;
    }
  },

  async deleteAllTransactionsForAccount(accountId: string): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.runAsync('DELETE FROM transactions WHERE account_id = ? OR to_account_id = ?', accountId, accountId);
  },

  async addAccount(account: Omit<Account, 'balance'>): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.runAsync(
      'INSERT INTO accounts (id, name, type, card_type, login_url, closing_day, withdrawal_day, withdrawal_account_id, display_order, billing_start_date, exclude_from_net_worth, is_hidden, last_imported_at, last_email_imported_at, initial_balance, credit_limit) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      account.id,
      account.name,
      account.type,
      account.cardType ?? 'none',
      account.loginUrl ?? null,
      account.closingDay ?? null,
      account.withdrawalDay ?? null,
      account.withdrawalAccountId ?? null,
      account.displayOrder ?? 0,
      account.billingStartDate ?? null,
      account.excludeFromNetWorth ? 1 : 0,
      account.isHidden ? 1 : 0,
      account.lastImportedAt ?? null,
      account.lastEmailImportedAt ?? null,
      account.initialBalance ?? 0,
      account.creditLimit ?? null
    );
  },

  async updateAccount(account: Omit<Account, 'balance'>): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.runAsync(
      'UPDATE accounts SET name = ?, type = ?, card_type = ?, login_url = ?, closing_day = ?, withdrawal_day = ?, withdrawal_account_id = ?, display_order = ?, billing_start_date = ?, exclude_from_net_worth = ?, is_hidden = ?, last_imported_at = ?, last_email_imported_at = ?, initial_balance = ?, credit_limit = ? WHERE id = ?',
      account.name,
      account.type,
      account.cardType ?? 'none',
      account.loginUrl ?? null,
      account.closingDay ?? null,
      account.withdrawalDay ?? null,
      account.withdrawalAccountId ?? null,
      account.displayOrder ?? 0,
      account.billingStartDate ?? null,
      account.excludeFromNetWorth ? 1 : 0,
      account.isHidden ? 1 : 0,
      account.lastImportedAt ?? null,
      account.lastEmailImportedAt ?? null,
      account.initialBalance ?? 0,
      account.creditLimit ?? null,
      account.id
    );
  },

  async updateLastImportedAt(accountId: string, date: string): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.runAsync(
      'UPDATE accounts SET last_imported_at = ? WHERE id = ?',
      date,
      accountId
    );
  },

  async updateLastEmailImportedAt(accountId: string, date: string): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.runAsync(
      'UPDATE accounts SET last_email_imported_at = ? WHERE id = ?',
      date,
      accountId
    );
  },

  async getAccountBalances(): Promise<{account_id: string, balance: number}[]> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    // 取引の合計 + アカウントの初期残高 (残高計算から除外されているものを除外)
    return await db.getAllAsync<{account_id: string, balance: number}>(
      'SELECT a.id as account_id, (COALESCE(SUM(CASE WHEN t.exclude_from_balance = 1 THEN 0 ELSE t.amount END), 0) + a.initial_balance) as balance FROM accounts a LEFT JOIN transactions t ON a.id = t.account_id GROUP BY a.id'
    );
  },

  // Categories
  async getAllMajorCategories(): Promise<MajorCategory[]> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    const majors = await db.getAllAsync<any>('SELECT * FROM major_categories ORDER BY display_order ASC');
    const result: MajorCategory[] = [];
    
    for (const major of majors) {
      const minors = await db.getAllAsync<any>(
        'SELECT id, label, display_order FROM minor_categories WHERE parent_id = ? ORDER BY display_order ASC',
        major.id
      );
      result.push({
        id: major.id,
        label: major.label,
        icon: major.icon,
        color: major.color,
        type: major.type,
        displayOrder: major.display_order,
        subCategories: minors.map(m => ({
          id: m.id,
          label: m.label,
          displayOrder: m.display_order
        }))
      });
    }
    return result;
  },

  async addMajorCategory(major: Omit<MajorCategory, 'subCategories'>): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.runAsync(
      'INSERT INTO major_categories (id, label, icon, color, type, display_order) VALUES (?, ?, ?, ?, ?, ?)',
      major.id, major.label, major.icon, major.color, major.type, major.displayOrder
    );
  },

  async updateMajorCategory(major: Omit<MajorCategory, 'subCategories'>): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.runAsync(
      'UPDATE major_categories SET label = ?, icon = ?, color = ?, type = ?, display_order = ? WHERE id = ?',
      major.label, major.icon, major.color, major.type, major.displayOrder, major.id
    );
  },

  async deleteMajorCategory(id: string): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.runAsync('DELETE FROM major_categories WHERE id = ?', id);
  },

  async addMinorCategory(minor: MinorCategory & { parent_id: string }): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.runAsync(
      'INSERT INTO minor_categories (id, parent_id, label, display_order) VALUES (?, ?, ?, ?)',
      minor.id, minor.parent_id, minor.label, minor.displayOrder
    );
  },

  async updateMinorCategory(minor: MinorCategory): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.runAsync(
      'UPDATE minor_categories SET label = ?, display_order = ? WHERE id = ?',
      minor.label, minor.displayOrder, minor.id
    );
  },

  async updateMajorCategoriesOrder(majors: { id: string, display_order: number }[]): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.execAsync('BEGIN TRANSACTION;');
    try {
      for (const major of majors) {
        await db.runAsync(
          'UPDATE major_categories SET display_order = ? WHERE id = ?',
          major.display_order, major.id
        );
      }
      await db.execAsync('COMMIT;');
    } catch (e) {
      await db.execAsync('ROLLBACK;');
      throw e;
    }
  },

  async updateMinorCategoriesOrder(minors: { id: string, display_order: number }[]): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.execAsync('BEGIN TRANSACTION;');
    try {
      for (const minor of minors) {
        await db.runAsync(
          'UPDATE minor_categories SET display_order = ? WHERE id = ?',
          minor.display_order, minor.id
        );
      }
      await db.execAsync('COMMIT;');
    } catch (e) {
      await db.execAsync('ROLLBACK;');
      throw e;
    }
  },

  async deleteMinorCategory(id: string): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.runAsync('DELETE FROM minor_categories WHERE id = ?', id);
  },

  // CSV Mappings
  async getCsvCategoryMappings(): Promise<Record<string, string>> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    const rows = await db.getAllAsync<{external_name: string, internal_id: string}>(
      'SELECT * FROM csv_category_mappings'
    );
    const mapping: Record<string, string> = {};
    rows.forEach(row => {
      mapping[row.external_name] = row.internal_id;
    });
    return mapping;
  },

  async updateCsvCategoryMapping(externalName: string, internalId: string): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.runAsync(
      'INSERT OR REPLACE INTO csv_category_mappings (external_name, internal_id) VALUES (?, ?)',
      externalName, internalId
    );
  },

  async getCsvAccountMappings(): Promise<Record<string, string>> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    const rows = await db.getAllAsync<{external_name: string, internal_id: string}>(
      'SELECT * FROM csv_account_mappings'
    );
    const mapping: Record<string, string> = {};
    rows.forEach(row => {
      mapping[row.external_name] = row.internal_id;
    });
    return mapping;
  },

  async updateCsvAccountMapping(externalName: string, internalId: string): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.runAsync(
      'INSERT OR REPLACE INTO csv_account_mappings (external_name, internal_id) VALUES (?, ?)',
      externalName, internalId
    );
  },

  async deleteCsvCategoryMapping(externalName: string): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.runAsync('DELETE FROM csv_category_mappings WHERE external_name = ?', externalName);
  },

  async deleteCsvAccountMapping(externalName: string): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.runAsync('DELETE FROM csv_account_mappings WHERE external_name = ?', externalName);
  },

  async isImportHashExists(hash: string): Promise<boolean> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    const result = await db.getFirstAsync<{count: number}>(
      'SELECT COUNT(*) as count FROM transactions WHERE import_hash = ? OR import_hash = ?',
      [hash, `csv_replaced_${hash}`]
    );
    return (result?.count ?? 0) > 0;
  },

  async isMessageAlreadyImported(messageId: string): Promise<boolean> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    const result = await db.getFirstAsync<{count: number}>(
      `SELECT COUNT(*) as count FROM transactions 
       WHERE import_hash = ? 
          OR import_hash LIKE ? 
          OR import_hash = ? 
          OR import_hash LIKE ?`,
      [messageId, `${messageId}_%`, `csv_replaced_${messageId}`, `csv_replaced_${messageId}_%`]
    );
    return (result?.count ?? 0) > 0;
  },

  // Budgets
  async getBudgetsByMonth(month: string): Promise<Budget[]> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    return await db.getAllAsync<Budget>(
      'SELECT * FROM budgets WHERE month = ?',
      month
    );
  },

  async upsertBudget(budget: CreateBudgetInput): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.runAsync(
      'INSERT INTO budgets (month, category_id, amount) VALUES (?, ?, ?) ON CONFLICT(month, category_id) DO UPDATE SET amount = EXCLUDED.amount',
      budget.month,
      budget.category_id,
      budget.amount
    );
  },

  async deleteBudget(id: number): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.runAsync('DELETE FROM budgets WHERE id = ?', id);
  },

  // Settings
  async getSetting(key: string): Promise<string | null> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    const result = await db.getFirstAsync<{value: string}>(
      'SELECT value FROM settings WHERE key = ?',
      key
    );
    return result ? result.value : null;
  },

  async updateSetting(key: string, value: string): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.runAsync(
      'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)',
      key,
      value
    );
  },

  // Statistics
  async getAverageMonthlyIncome(monthsCount: number, categoryIds?: string[], baseDate?: string): Promise<number> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    
    const referenceDate = baseDate || 'now';

    let query = `
      SELECT 
        strftime('%Y-%m', t.date) as month,
        SUM(CASE WHEN t.budget_amount IS NOT NULL THEN t.budget_amount ELSE t.amount END) as total
      FROM transactions t
      JOIN minor_categories min ON t.category_id = min.id
      JOIN major_categories maj ON min.parent_id = maj.id
      WHERE maj.type = 'income'
        AND t.amount > 0 
        AND t.to_account_id IS NULL
        AND t.transfer_id IS NULL
        AND (t.exclude_from_balance IS NULL OR t.exclude_from_balance = 0)
        AND (t.exclude_from_budget IS NULL OR t.exclude_from_budget = 0)
        AND (t.budget_amount IS NULL OR t.budget_amount > 0)
        AND t.date >= date(?, 'start of month', '-' || ? || ' months')
        AND t.date < date(?, 'start of month')
    `;

    const params: any[] = [referenceDate, monthsCount, referenceDate];

    if (categoryIds && categoryIds.length > 0) {
      const placeholders = categoryIds.map(() => '?').join(',');
      query += ` AND maj.id IN (${placeholders})`;
      params.push(...categoryIds);
    }

    query += ` GROUP BY month`;

    const result = await db.getAllAsync<{month: string, total: number}>(query, ...params);

    if (result.length === 0) return 0;
    
    const totalSum = result.reduce((acc, row) => acc + row.total, 0);
    // データがある月数で割ることで、6ヶ月に満たない期間でも妥当な平均値を出す
    return Math.round(totalSum / result.length);
  },

  async getAverageMonthlyExpenseByCategory(monthsCount: number, baseDate?: string): Promise<Record<string, number>> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    
    const referenceDate = baseDate || 'now';

    const rows = await db.getAllAsync<{major_id: string, month: string, total: number}>(`
      SELECT 
        maj.id as major_id,
        strftime('%Y-%m', t.date) as month,
        SUM(CASE WHEN t.budget_amount IS NOT NULL THEN t.budget_amount ELSE ABS(t.amount) END) as total
      FROM transactions t
      JOIN minor_categories min ON t.category_id = min.id
      JOIN major_categories maj ON min.parent_id = maj.id
      WHERE maj.type = 'expense'
        AND t.amount < 0
        AND t.to_account_id IS NULL
        AND t.transfer_id IS NULL
        AND (t.exclude_from_balance IS NULL OR t.exclude_from_balance = 0)
        AND (t.exclude_from_budget IS NULL OR t.exclude_from_budget = 0)
        AND (t.budget_amount IS NULL OR t.budget_amount > 0)
        AND t.date >= date(?, 'start of month', '-' || ? || ' months')
        AND t.date < date(?, 'start of month')
      GROUP BY major_id, month
    `, referenceDate, monthsCount, referenceDate);

    const categoryMonthlyTotals: Record<string, number[]> = {};
    rows.forEach(row => {
      if (!categoryMonthlyTotals[row.major_id]) {
        categoryMonthlyTotals[row.major_id] = [];
      }
      categoryMonthlyTotals[row.major_id].push(row.total);
    });

    const averages: Record<string, number> = {};
    Object.entries(categoryMonthlyTotals).forEach(([id, totals]) => {
      const sum = totals.reduce((a, b) => a + b, 0);
      // データがある月数で割る（incomeと同様のロジック）
      averages[id] = Math.round(sum / totals.length);
    });

    return averages;
  },

  async getMaxMonthlyExpenseByCategory(monthsCount: number, baseDate?: string): Promise<Record<string, number>> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    
    const referenceDate = baseDate || 'now';

    const rows = await db.getAllAsync<{major_id: string, month: string, total: number}>(`
      SELECT 
        maj.id as major_id,
        strftime('%Y-%m', t.date) as month,
        SUM(CASE WHEN t.budget_amount IS NOT NULL THEN t.budget_amount ELSE ABS(t.amount) END) as total
      FROM transactions t
      JOIN minor_categories min ON t.category_id = min.id
      JOIN major_categories maj ON min.parent_id = maj.id
      WHERE maj.type = 'expense'
        AND t.amount < 0
        AND t.to_account_id IS NULL
        AND t.transfer_id IS NULL
        AND (t.exclude_from_balance IS NULL OR t.exclude_from_balance = 0)
        AND (t.exclude_from_budget IS NULL OR t.exclude_from_budget = 0)
        AND (t.budget_amount IS NULL OR t.budget_amount > 0)
        AND t.date >= date(?, 'start of month', '-' || ? || ' months')
        AND t.date < date(?, 'start of month')
      GROUP BY major_id, month
    `, referenceDate, monthsCount, referenceDate);

    const categoryMonthlyTotals: Record<string, number[]> = {};
    rows.forEach(row => {
      if (!categoryMonthlyTotals[row.major_id]) {
        categoryMonthlyTotals[row.major_id] = [];
      }
      categoryMonthlyTotals[row.major_id].push(row.total);
    });

    const maxes: Record<string, number> = {};
    Object.entries(categoryMonthlyTotals).forEach(([id, totals]) => {
      maxes[id] = Math.max(...totals);
    });

    return maxes;
  },

  async getAverageMonthlyExpense(monthsCount: number, baseDate?: string): Promise<number> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    
    const referenceDate = baseDate || 'now';

    const result = await db.getAllAsync<{month: string, total: number}>(`
      SELECT 
        strftime('%Y-%m', t.date) as month,
        SUM(CASE WHEN t.budget_amount IS NOT NULL THEN t.budget_amount ELSE ABS(t.amount) END) as total
      FROM transactions t
      JOIN minor_categories min ON t.category_id = min.id
      JOIN major_categories maj ON min.parent_id = maj.id
      WHERE maj.type = 'expense'
        AND t.amount < 0 
        AND t.to_account_id IS NULL
        AND t.transfer_id IS NULL
        AND (t.exclude_from_balance IS NULL OR t.exclude_from_balance = 0)
        AND (t.exclude_from_budget IS NULL OR t.exclude_from_budget = 0)
        AND (t.budget_amount IS NULL OR t.budget_amount > 0)
        AND t.date >= date(?, 'start of month', '-' || ? || ' months')
        AND t.date < date(?, 'start of month')
      GROUP BY month
    `, referenceDate, monthsCount, referenceDate);

    if (result.length === 0) return 0;
    
    const totalSum = result.reduce((acc, row) => acc + row.total, 0);
    return Math.round(totalSum / result.length);
  },

  async deleteAllData(): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    
    // トランザクション内で実行して整合性を保つ
    await db.execAsync('BEGIN TRANSACTION;');
    try {
      // 全テーブルのデータを削除
      await db.execAsync('DELETE FROM fixed_expenses;');
      await db.execAsync('DELETE FROM wishlist_savings;');
      await db.execAsync('DELETE FROM wishlists;');
      await db.execAsync('DELETE FROM transactions;');
      await db.execAsync('DELETE FROM budgets;');
      await db.execAsync('DELETE FROM settings;');
      await db.execAsync('DELETE FROM payee_category_mappings;');
      await db.execAsync('DELETE FROM csv_category_mappings;');
      await db.execAsync('DELETE FROM csv_account_mappings;');
      await db.execAsync('DELETE FROM accounts;');
      await db.execAsync('DELETE FROM minor_categories;');
      await db.execAsync('DELETE FROM major_categories;');
      
      // シーディング（初期データの再投入）
      // アカウント
      await db.execAsync(`
        INSERT INTO accounts (id, name, type, display_order) VALUES ('cash', '現金', 'cash', 0);
      `);

      // カテゴリ
      for (const major of CATEGORIES) {
        await db.runAsync(
          'INSERT INTO major_categories (id, label, icon, color, type, display_order) VALUES (?, ?, ?, ?, ?, ?)',
          major.id, major.label, major.icon, major.color, major.type, major.displayOrder
        );
        for (const minor of major.subCategories) {
          await db.runAsync(
            'INSERT INTO minor_categories (id, parent_id, label, display_order) VALUES (?, ?, ?, ?)',
            minor.id, major.id, minor.label, minor.displayOrder
          );
        }
      }

      // 振替カテゴリの保証
      await db.runAsync(
        'INSERT OR IGNORE INTO minor_categories (id, parent_id, label) VALUES (?, ?, ?)',
        'transfer', 'others_group', '振替'
      );

      await db.execAsync('COMMIT;');
    } catch (e) {
      await db.execAsync('ROLLBACK;');
      throw e;
    }
  },

  async getAllCsvAccountMappings(): Promise<Record<string, string>> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    const result = await db.getAllAsync<{external_name: string, internal_id: string}>('SELECT external_name, internal_id FROM csv_account_mappings');
    const mappings: Record<string, string> = {};
    result.forEach(r => {
      mappings[r.external_name] = r.internal_id;
    });
    return mappings;
  },

  async setCsvAccountMapping(externalName: string, internalId: string): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    if (!internalId) {
      await db.runAsync('DELETE FROM csv_account_mappings WHERE external_name = ?', externalName);
    } else {
      await db.runAsync(
        'INSERT OR REPLACE INTO csv_account_mappings (external_name, internal_id) VALUES (?, ?)',
        externalName, internalId
      );
    }
  },

  // Wishlist
  async getAllWishlistItems(): Promise<WishlistItem[]> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    return await db.getAllAsync<WishlistItem>(
      'SELECT * FROM wishlists ORDER BY CASE WHEN status = "saving" THEN 0 ELSE 1 END, display_order ASC, id DESC'
    );
  },

  async getWishlistItemById(id: number): Promise<WishlistItem | null> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    return await db.getFirstAsync<WishlistItem>(
      'SELECT * FROM wishlists WHERE id = ?',
      id
    );
  },

  async createWishlistItem(input: CreateWishlistInput): Promise<number> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    const now = new Date().toISOString();
    const result = await db.runAsync(
      'INSERT INTO wishlists (name, target_amount, saved_amount, memo, category_id, target_date, status, display_order, created_at) VALUES (?, ?, 0, ?, ?, ?, ?, 0, ?)',
      input.name,
      input.target_amount,
      input.memo ?? null,
      input.category_id ?? null,
      input.target_date ?? null,
      'saving',
      now
    );
    return result.lastInsertRowId;
  },

  async updateWishlistItem(input: UpdateWishlistInput): Promise<string[]> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.execAsync('BEGIN TRANSACTION;');
    try {
      const current = await db.getFirstAsync<WishlistItem>(
        'SELECT * FROM wishlists WHERE id = ?',
        input.id
      );
      if (!current) {
        await db.execAsync('COMMIT;');
        return [];
      }

      const completingItem = input.status === 'completed' && current.status !== 'completed';
      let affectedAccountIds: string[] = [];
      if (completingItem) {
        const savings = await db.getAllAsync<{ transaction_id: number | null; account_id: string }>(
          'SELECT transaction_id, account_id FROM wishlist_savings WHERE wishlist_id = ?',
          input.id
        );
        affectedAccountIds = Array.from(new Set(savings.map((saving) => saving.account_id)));
        const transactionIds = savings
          .map((saving) => saving.transaction_id)
          .filter((transactionId): transactionId is number => transactionId !== null);

        if (transactionIds.length > 0) {
          const placeholders = transactionIds.map(() => '?').join(',');
          await db.runAsync(`DELETE FROM transactions WHERE id IN (${placeholders})`, ...transactionIds);
        }
        await db.runAsync('DELETE FROM wishlist_savings WHERE wishlist_id = ?', input.id);
      }

      await db.runAsync(
        'UPDATE wishlists SET name = ?, target_amount = ?, saved_amount = ?, memo = ?, category_id = ?, target_date = ?, status = ?, display_order = ? WHERE id = ?',
        input.name ?? current.name,
        input.target_amount ?? current.target_amount,
        completingItem ? 0 : current.saved_amount,
        input.memo !== undefined ? input.memo : current.memo,
        input.category_id !== undefined ? input.category_id : current.category_id,
        input.target_date !== undefined ? input.target_date : current.target_date,
        input.status ?? current.status,
        input.display_order ?? current.display_order,
        input.id
      );

      await db.execAsync('COMMIT;');
      return affectedAccountIds;
    } catch (e) {
      await db.execAsync('ROLLBACK;');
      throw e;
    }
  },

  async deleteWishlistItem(id: number): Promise<{ affectedAccountIds: string[] }> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.execAsync('BEGIN TRANSACTION;');
    try {
      // 1. 紐づく積立履歴と取引IDを取得
      const savings = await db.getAllAsync<{ id: number, transaction_id: number | null, account_id: string }>(
        'SELECT id, transaction_id, account_id FROM wishlist_savings WHERE wishlist_id = ?',
        id
      );

      const affectedAccountIds = Array.from(new Set(savings.map(s => s.account_id)));
      const txIds = savings.map(s => s.transaction_id).filter((tid): tid is number => tid !== null);

      // 2. 紐づく取引を transactions テーブルから削除（口座残高が自動的に全額復元）
      if (txIds.length > 0) {
        const placeholders = txIds.map(() => '?').join(',');
        await db.runAsync(`DELETE FROM transactions WHERE id IN (${placeholders})`, ...txIds);
      }

      // 3. 積立履歴および欲しいもの本体を削除
      await db.runAsync('DELETE FROM wishlist_savings WHERE wishlist_id = ?', id);
      await db.runAsync('DELETE FROM wishlists WHERE id = ?', id);

      await db.execAsync('COMMIT;');
      return { affectedAccountIds };
    } catch (e) {
      await db.execAsync('ROLLBACK;');
      throw e;
    }
  },

  async addSavingToWishlist(input: AddSavingInput): Promise<{ affectedAccountId: string }> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.execAsync('BEGIN TRANSACTION;');
    try {
      const item = await this.getWishlistItemById(input.wishlist_id);
      if (!item) throw new Error('Wishlist item not found');

      const dateStr = input.date || new Date().toISOString();
      const now = new Date().toISOString();
      const memoText = `欲しいもの積立: ${item.name}${input.memo ? ` (${input.memo})` : ''}`;

      // 1. transactions テーブルに出金取引を追加 (exclude_from_budget = 1, exclude_from_balance = 0)
      const txResult = await db.runAsync(
        'INSERT INTO transactions (amount, category_id, account_id, to_account_id, date, memo, payee, transfer_id, fee, import_hash, is_deferred, exclude_from_balance, exclude_from_budget, budget_amount, tags, is_planned, auto_delete_date) VALUES (?, ?, ?, NULL, ?, ?, NULL, NULL, 0, NULL, 0, 0, 1, 0, NULL, 0, NULL)',
        -Math.abs(input.amount),
        item.category_id || 'others',
        input.account_id,
        dateStr,
        memoText
      );
      const transactionId = txResult.lastInsertRowId;

      // 2. wishlist_savings に記録
      await db.runAsync(
        'INSERT INTO wishlist_savings (wishlist_id, account_id, amount, date, memo, transaction_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        input.wishlist_id,
        input.account_id,
        Math.abs(input.amount),
        dateStr,
        input.memo ?? null,
        transactionId,
        now
      );

      // 3. wishlists の saved_amount を更新
      const newSavedAmount = item.saved_amount + Math.abs(input.amount);
      await db.runAsync(
        'UPDATE wishlists SET saved_amount = ? WHERE id = ?',
        newSavedAmount,
        input.wishlist_id
      );

      await db.execAsync('COMMIT;');
      return { affectedAccountId: input.account_id };
    } catch (e) {
      await db.execAsync('ROLLBACK;');
      throw e;
    }
  },

  async getSavingsByWishlistId(wishlistId: number): Promise<WishlistSaving[]> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    return await db.getAllAsync<WishlistSaving>(
      'SELECT * FROM wishlist_savings WHERE wishlist_id = ? ORDER BY date DESC, id DESC',
      wishlistId
    );
  },

  async removeSavingFromWishlist(savingId: number): Promise<{ affectedAccountId: string }> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.execAsync('BEGIN TRANSACTION;');
    try {
      const saving = await db.getFirstAsync<WishlistSaving>(
        'SELECT * FROM wishlist_savings WHERE id = ?',
        savingId
      );
      if (!saving) throw new Error('Saving record not found');

      // 1. transactions の出金取引を削除（口座残高が元に戻る）
      if (saving.transaction_id) {
        await db.runAsync('DELETE FROM transactions WHERE id = ?', saving.transaction_id);
      }

      // 2. wishlists の saved_amount を減算
      const item = await this.getWishlistItemById(saving.wishlist_id);
      if (item) {
        const newSavedAmount = Math.max(0, item.saved_amount - saving.amount);
        const newStatus = newSavedAmount < item.target_amount ? 'saving' : item.status;
        await db.runAsync(
          'UPDATE wishlists SET saved_amount = ?, status = ? WHERE id = ?',
          newSavedAmount,
          newStatus,
          item.id
        );
      }

      // 3. wishlist_savings を削除
      await db.runAsync('DELETE FROM wishlist_savings WHERE id = ?', savingId);

      await db.execAsync('COMMIT;');
      return { affectedAccountId: saving.account_id };
    } catch (e) {
      await db.execAsync('ROLLBACK;');
      throw e;
    }
  },

  // Fixed Expenses
  async getAllFixedExpenses(): Promise<FixedExpense[]> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    const rows = await db.getAllAsync<any>(
      'SELECT * FROM fixed_expenses ORDER BY payment_day ASC, id ASC'
    );
    return rows.map(r => ({
      ...r,
      is_active: r.is_active === 1 || r.is_active === true
    }));
  },

  async addFixedExpense(input: CreateFixedExpenseInput): Promise<number> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    const result = await db.runAsync(
      `INSERT INTO fixed_expenses (name, amount, category_id, account_id, payment_day, payee, memo, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      input.name,
      input.amount,
      input.category_id,
      input.account_id,
      input.payment_day,
      input.payee ?? null,
      input.memo ?? null,
      input.is_active === false ? 0 : 1,
      new Date().toISOString()
    );
    return result.lastInsertRowId;
  },

  async updateFixedExpense(input: UpdateFixedExpenseInput): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    const current = await db.getFirstAsync<any>('SELECT * FROM fixed_expenses WHERE id = ?', input.id);
    if (!current) throw new Error('Fixed expense not found');

    await db.runAsync(
      `UPDATE fixed_expenses SET 
        name = ?,
        amount = ?,
        category_id = ?,
        account_id = ?,
        payment_day = ?,
        payee = ?,
        memo = ?,
        is_active = ?
       WHERE id = ?`,
      input.name ?? current.name,
      input.amount ?? current.amount,
      input.category_id ?? current.category_id,
      input.account_id ?? current.account_id,
      input.payment_day ?? current.payment_day,
      input.payee !== undefined ? input.payee : current.payee,
      input.memo !== undefined ? input.memo : current.memo,
      input.is_active !== undefined ? (input.is_active ? 1 : 0) : current.is_active,
      input.id
    );
  },

  async deleteFixedExpense(id: number): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.runAsync('DELETE FROM fixed_expenses WHERE id = ?', id);
  },

  async toggleFixedExpenseActive(id: number, isActive: boolean): Promise<void> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await db.runAsync('UPDATE fixed_expenses SET is_active = ? WHERE id = ?', isActive ? 1 : 0, id);
  }
};
