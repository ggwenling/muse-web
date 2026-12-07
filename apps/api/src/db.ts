import pg, { type PoolClient } from 'pg'
import type { GoalInput, GoalRecord, LedgerCategory, LedgerEntry, Milestone, MilestoneInput, ReminderEvent, Subscription, Todo } from '@muse/shared'
import { subscriptionReminder } from './jobs/reminder-scan.js'

type SubscriptionChanges = Partial<Omit<Subscription, 'id'>>
type TodoChanges = Partial<Omit<Todo, 'id'>>
type LedgerCategoryChanges = Partial<Omit<LedgerCategory, 'id'>>
export type GoalWithMilestones = GoalRecord & { milestones: Milestone[] }

export interface Store {
  initialize(): Promise<void>
  close(): Promise<void>
  listSubscriptions(): Promise<Subscription[]>
  getSubscription(id: string): Promise<Subscription | undefined>
  createSubscription(record: Subscription): Promise<Subscription>
  updateSubscription(id: string, changes: SubscriptionChanges): Promise<Subscription | undefined>
  deleteSubscription(id: string): Promise<boolean>
  listTodos(): Promise<Todo[]>
  getTodo(id: string): Promise<Todo | undefined>
  createTodo(record: Todo): Promise<Todo>
  updateTodo(id: string, changes: TodoChanges): Promise<Todo | undefined>
  toggleTodo(id: string): Promise<Todo | undefined>
  deleteTodo(id: string): Promise<boolean>
  listReminders(): Promise<ReminderEvent[]>
  createManualReminder(record: ReminderEvent): Promise<ReminderEvent>
  deleteManualReminder(id: string): Promise<boolean>
  syncSubscriptionReminders(): Promise<void>
  listLedgerEntries(month?: string): Promise<LedgerEntry[]>
  getLedgerEntry(id: string): Promise<LedgerEntry | undefined>
  createLedgerEntry(entry: LedgerEntry): Promise<LedgerEntry>
  updateLedgerEntry(id: string, entry: LedgerEntry): Promise<LedgerEntry | undefined>
  deleteLedgerEntry(id: string): Promise<boolean>
  listLedgerCategories(): Promise<LedgerCategory[]>
  getLedgerCategory(id: string): Promise<LedgerCategory | undefined>
  createLedgerCategory(category: LedgerCategory): Promise<LedgerCategory>
  updateLedgerCategory(id: string, changes: LedgerCategoryChanges): Promise<LedgerCategory | undefined>
  getLatestLedgerExpense(): Promise<LedgerEntry | undefined>
  listGoals(): Promise<GoalWithMilestones[]>
  createGoal(goal: GoalRecord): Promise<GoalRecord>
  updateGoal(goalId: string, input: GoalInput): Promise<GoalRecord | undefined>
  deleteGoal(goalId: string): Promise<boolean>
  createMilestone(milestone: Milestone): Promise<Milestone | undefined>
  updateMilestone(goalId: string, milestoneId: string, input: MilestoneInput): Promise<Milestone | undefined>
  deleteMilestone(goalId: string, milestoneId: string): Promise<boolean>
}

function newestLedgerEntryFirst(a: LedgerEntry, b: LedgerEntry) {
  for (const field of ['date', 'createdAt', 'id'] as const) {
    if (a[field] !== b[field]) return a[field] < b[field] ? 1 : -1
  }
  return 0
}

function byDueDateThenId(a: GoalRecord, b: GoalRecord) {
  if (a.dueDate !== b.dueDate) {
    if (a.dueDate === null) return 1
    if (b.dueDate === null) return -1
    return a.dueDate < b.dueDate ? -1 : 1
  }
  if (a.id === b.id) return 0
  return a.id < b.id ? -1 : 1
}

export function createMemoryStore(): Store {
  const subscriptions = new Map<string, Subscription>()
  const todos = new Map<string, Todo>()
  const reminders = new Map<string, ReminderEvent>()
  const ledgerEntries = new Map<string, LedgerEntry>()
  const ledgerCategories = new Map<string, LedgerCategory>()
  const goals = new Map<string, { record: GoalRecord; milestones: Map<string, Milestone> }>()

  function syncReminder(record: Subscription) {
    const reminder = subscriptionReminder(record)
    if (reminder) reminders.set(reminder.id, reminder)
    else reminders.delete(record.id)
  }

  return {
    async initialize() {},
    async close() {},
    async listSubscriptions() { return [...subscriptions.values()] },
    async getSubscription(id) { return subscriptions.get(id) },
    async createSubscription(record) {
      syncReminder(record)
      subscriptions.set(record.id, record)
      return record
    },
    async updateSubscription(id, changes) {
      const record = subscriptions.get(id)
      if (!record) return
      const updated = { ...record, ...changes }
      syncReminder(updated)
      subscriptions.set(id, updated)
      return updated
    },
    async deleteSubscription(id) {
      if (!subscriptions.delete(id)) return false
      reminders.delete(id)
      return true
    },
    async listTodos() { return [...todos.values()] },
    async getTodo(id) { return todos.get(id) },
    async createTodo(record) {
      todos.set(record.id, record)
      return record
    },
    async updateTodo(id, changes) {
      const record = todos.get(id)
      if (!record) return
      const updated = { ...record, ...changes }
      todos.set(id, updated)
      return updated
    },
    async toggleTodo(id) {
      const record = todos.get(id)
      if (!record) return
      const updated = { ...record, done: !record.done }
      todos.set(id, updated)
      return updated
    },
    async deleteTodo(id) { return todos.delete(id) },
    async listReminders() { return [...reminders.values()] },
    async createManualReminder(record) {
      reminders.set(record.id, record)
      return record
    },
    async deleteManualReminder(id) {
      return reminders.get(id)?.source === 'manual' && reminders.delete(id)
    },
    async syncSubscriptionReminders() {
      for (const record of subscriptions.values()) syncReminder(record)
    },
    async listLedgerEntries(month) {
      return [...ledgerEntries.values()]
        .filter(entry => !month || entry.date.slice(0, 7) === month)
        .sort(newestLedgerEntryFirst)
    },
    async getLedgerEntry(id) { return ledgerEntries.get(id) },
    async createLedgerEntry(entry) {
      if (!ledgerCategories.has(entry.categoryId)) throw new Error('Ledger category does not exist')
      ledgerEntries.set(entry.id, entry)
      return entry
    },
    async updateLedgerEntry(id, entry) {
      if (!ledgerEntries.has(id)) return
      if (!ledgerCategories.has(entry.categoryId)) throw new Error('Ledger category does not exist')
      const updated = { ...entry, id }
      ledgerEntries.set(id, updated)
      return updated
    },
    async deleteLedgerEntry(id) { return ledgerEntries.delete(id) },
    async listLedgerCategories() { return [...ledgerCategories.values()] },
    async getLedgerCategory(id) { return ledgerCategories.get(id) },
    async createLedgerCategory(category) {
      ledgerCategories.set(category.id, category)
      return category
    },
    async updateLedgerCategory(id, changes) {
      const category = ledgerCategories.get(id)
      if (!category) return
      const updated = { ...category, ...changes }
      ledgerCategories.set(id, updated)
      return updated
    },
    async getLatestLedgerExpense() {
      return [...ledgerEntries.values()].filter(entry => entry.type === 'expense').sort(newestLedgerEntryFirst)[0]
    },
    async listGoals() {
      return [...goals.values()]
        .map(({ record, milestones }) => ({ ...record, milestones: [...milestones.values()].sort(byDueDateThenId) }))
        .sort(byDueDateThenId)
    },
    async createGoal(record) {
      goals.set(record.id, { record, milestones: new Map() })
      return record
    },
    async updateGoal(goalId, input) {
      const goal = goals.get(goalId)
      if (!goal) return
      goal.record = { ...input, id: goalId }
      return goal.record
    },
    async deleteGoal(goalId) { return goals.delete(goalId) },
    async createMilestone(milestone) {
      const goal = goals.get(milestone.goalId)
      if (!goal) return
      goal.milestones.set(milestone.id, milestone)
      return milestone
    },
    async updateMilestone(goalId, milestoneId, input) {
      const milestones = goals.get(goalId)?.milestones
      if (!milestones?.has(milestoneId)) return
      const updated = { ...input, id: milestoneId, goalId }
      milestones.set(milestoneId, updated)
      return updated
    },
    async deleteMilestone(goalId, milestoneId) { return goals.get(goalId)?.milestones.delete(milestoneId) ?? false },
  }
}

const schemaSql = `
  CREATE TABLE IF NOT EXISTS users (
    id smallint PRIMARY KEY CHECK (id = 1)
  );
  INSERT INTO users (id) VALUES (1) ON CONFLICT DO NOTHING;

  CREATE TABLE IF NOT EXISTS subscriptions (
    id text PRIMARY KEY,
    user_id smallint NOT NULL DEFAULT 1 REFERENCES users(id),
    name text NOT NULL,
    price numeric NOT NULL CHECK (price >= 0),
    currency text NOT NULL,
    cycle text NOT NULL CHECK (cycle IN ('月', '年')),
    renewal_date date NOT NULL,
    category text NOT NULL CHECK (category IN ('AI', '视频', '音乐', '云盘', '工具', '其他')),
    source text NOT NULL,
    status text NOT NULL CHECK (status IN ('active', 'cancelled'))
  );

  CREATE TABLE IF NOT EXISTS todos (
    id text PRIMARY KEY,
    user_id smallint NOT NULL DEFAULT 1 REFERENCES users(id),
    title text NOT NULL,
    priority text NOT NULL CHECK (priority IN ('高', '中', '低')),
    due_date date,
    done boolean NOT NULL
  );

  CREATE TABLE IF NOT EXISTS reminders (
    id text PRIMARY KEY,
    user_id smallint NOT NULL DEFAULT 1 REFERENCES users(id),
    title text NOT NULL,
    date date NOT NULL,
    days_before integer NOT NULL CHECK (days_before >= 0),
    subscription_id text UNIQUE REFERENCES subscriptions(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS ledger_categories (
    id text PRIMARY KEY,
    name text NOT NULL,
    archived boolean NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ledger_entries (
    id text PRIMARY KEY,
    type text NOT NULL CHECK (type IN ('income', 'expense')),
    amount numeric NOT NULL CHECK (amount > 0),
    currency text NOT NULL,
    category_id text NOT NULL REFERENCES ledger_categories(id),
    date date NOT NULL,
    note text NOT NULL,
    created_at timestamptz NOT NULL,
    cny_rate numeric CHECK (cny_rate > 0),
    rate_date date
  );

  CREATE INDEX IF NOT EXISTS ledger_entries_date_idx
    ON ledger_entries (date DESC, created_at DESC, id COLLATE "C" DESC);
  CREATE INDEX IF NOT EXISTS ledger_expenses_date_idx
    ON ledger_entries (date DESC, created_at DESC, id COLLATE "C" DESC) WHERE type = 'expense';

  CREATE TABLE IF NOT EXISTS goals (
    id text PRIMARY KEY,
    title text NOT NULL,
    due_date date
  );

  CREATE TABLE IF NOT EXISTS milestones (
    id text PRIMARY KEY,
    goal_id text NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
    title text NOT NULL,
    due_date date,
    progress integer NOT NULL CHECK (progress BETWEEN 0 AND 100)
  );

  CREATE INDEX IF NOT EXISTS milestones_goal_due_idx ON milestones (goal_id, due_date, id COLLATE "C");
`

const subscriptionFields = `
  id, name, price::float8 AS price, currency, cycle,
  to_char(renewal_date, 'YYYY-MM-DD') AS "renewalDate", category, source, status
`

const todoFields = `id, title, priority, to_char(due_date, 'YYYY-MM-DD') AS "dueDate", done`

const reminderFields = `
  id, title, to_char(date, 'YYYY-MM-DD') AS date, days_before AS "daysBefore",
  CASE WHEN subscription_id IS NULL THEN 'manual' ELSE 'subscription' END AS source,
  subscription_id AS "sourceId"
`

const ledgerEntryFields = `
  id, type, amount::float8 AS amount, currency, category_id AS "categoryId", to_char(date, 'YYYY-MM-DD') AS date, note,
  to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt",
  cny_rate::float8 AS "cnyRate", to_char(rate_date, 'YYYY-MM-DD') AS "rateDate"
`
const ledgerEntryOrder = 'ledger_entries.date DESC, created_at DESC, id COLLATE "C" DESC'
const ledgerCategoryFields = 'id, name, archived'
const goalFields = `id, title, to_char(due_date, 'YYYY-MM-DD') AS "dueDate"`
const milestoneFields = `${goalFields}, goal_id AS "goalId", progress`

function ledgerEntryValues(entry: LedgerEntry) {
  return [entry.type, entry.amount, entry.currency, entry.categoryId, entry.date, entry.note, entry.createdAt, entry.cnyRate, entry.rateDate]
}

// Row locks keep a scan and API writes from applying an old renewal date or status.
const syncRemindersSql = `
  WITH locked AS (
    SELECT id, name, renewal_date, status FROM subscriptions
    WHERE $1::text IS NULL OR id = $1
    ORDER BY id FOR UPDATE
  ), upserted AS (
    INSERT INTO reminders (id, title, date, days_before, subscription_id)
    SELECT id, name || '续费', renewal_date - 3, 3, id FROM locked WHERE status = 'active'
    ON CONFLICT (subscription_id) DO UPDATE
    SET title = EXCLUDED.title, date = EXCLUDED.date, days_before = EXCLUDED.days_before
  )
  DELETE FROM reminders USING locked
  WHERE reminders.subscription_id = locked.id AND locked.status = 'cancelled'
`

function createPostgresStore(connectionString: string): Store {
  const pool = new pg.Pool({ connectionString })
  pool.on('error', error => console.error('PostgreSQL idle connection failed:', error.message))

  async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      const result = await work(client)
      await client.query('COMMIT')
      return result
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  return {
    async initialize() {
      await transaction(async client => {
        await client.query('SELECT pg_advisory_xact_lock(215291415)')
        await client.query(schemaSql)
      })
    },
    close: () => pool.end(),
    async listSubscriptions() {
      const { rows } = await pool.query<Subscription>(`SELECT ${subscriptionFields} FROM subscriptions`)
      return rows
    },
    async getSubscription(id) {
      const { rows } = await pool.query<Subscription>(`SELECT ${subscriptionFields} FROM subscriptions WHERE id = $1`, [id])
      return rows[0]
    },
    async createSubscription(record) {
      return transaction(async client => {
        const { rows } = await client.query<Subscription>(`
          INSERT INTO subscriptions (id, name, price, currency, cycle, renewal_date, category, source, status)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
          RETURNING ${subscriptionFields}
        `, [record.id, record.name, record.price, record.currency, record.cycle, record.renewalDate, record.category, record.source, record.status])
        await client.query(syncRemindersSql, [record.id])
        return rows[0]
      })
    },
    async updateSubscription(id, changes) {
      return transaction(async client => {
        const { rows } = await client.query<Subscription>(`
          UPDATE subscriptions
          SET name = COALESCE($2, name), price = COALESCE($3, price), currency = COALESCE($4, currency),
              cycle = COALESCE($5, cycle), renewal_date = COALESCE($6, renewal_date),
              category = COALESCE($7, category), source = COALESCE($8, source), status = COALESCE($9, status)
          WHERE id = $1
          RETURNING ${subscriptionFields}
        `, [id, changes.name, changes.price, changes.currency, changes.cycle, changes.renewalDate, changes.category, changes.source, changes.status])
        if (rows[0]) await client.query(syncRemindersSql, [id])
        return rows[0]
      })
    },
    async deleteSubscription(id) {
      const { rowCount } = await pool.query('DELETE FROM subscriptions WHERE id = $1', [id])
      return rowCount === 1
    },
    async listTodos() {
      const { rows } = await pool.query<Todo>(`SELECT ${todoFields} FROM todos`)
      return rows
    },
    async getTodo(id) {
      const { rows } = await pool.query<Todo>(`SELECT ${todoFields} FROM todos WHERE id = $1`, [id])
      return rows[0]
    },
    async createTodo(record) {
      const { rows } = await pool.query<Todo>(`
        INSERT INTO todos (id, title, priority, due_date, done) VALUES ($1, $2, $3, $4, $5)
        RETURNING ${todoFields}
      `, [record.id, record.title, record.priority, record.dueDate, record.done])
      return rows[0]
    },
    async updateTodo(id, changes) {
      const { rows } = await pool.query<Todo>(`
        UPDATE todos
        SET title = COALESCE($2, title), priority = COALESCE($3, priority),
            due_date = CASE WHEN $4 THEN $5::date ELSE due_date END, done = COALESCE($6, done)
        WHERE id = $1
        RETURNING ${todoFields}
      `, [id, changes.title, changes.priority, changes.dueDate !== undefined, changes.dueDate, changes.done])
      return rows[0]
    },
    async toggleTodo(id) {
      const { rows } = await pool.query<Todo>(`UPDATE todos SET done = NOT done WHERE id = $1 RETURNING ${todoFields}`, [id])
      return rows[0]
    },
    async deleteTodo(id) {
      const { rowCount } = await pool.query('DELETE FROM todos WHERE id = $1', [id])
      return rowCount === 1
    },
    async listReminders() {
      const { rows } = await pool.query<ReminderEvent>(`SELECT ${reminderFields} FROM reminders`)
      return rows
    },
    async createManualReminder(record) {
      const { rows } = await pool.query<ReminderEvent>(`
        INSERT INTO reminders (id, title, date, days_before) VALUES ($1, $2, $3, $4)
        RETURNING ${reminderFields}
      `, [record.id, record.title, record.date, record.daysBefore])
      return rows[0]
    },
    async deleteManualReminder(id) {
      const { rowCount } = await pool.query('DELETE FROM reminders WHERE id = $1 AND subscription_id IS NULL', [id])
      return rowCount === 1
    },
    async syncSubscriptionReminders() {
      await pool.query(syncRemindersSql, [null])
    },
    async listLedgerEntries(month) {
      const filter = month ? "WHERE date >= $1::date AND date < $1::date + interval '1 month'" : ''
      const { rows } = await pool.query<LedgerEntry>(`
        SELECT ${ledgerEntryFields} FROM ledger_entries ${filter} ORDER BY ${ledgerEntryOrder}
      `, month ? [`${month}-01`] : [])
      return rows
    },
    async getLedgerEntry(id) {
      const { rows } = await pool.query<LedgerEntry>(`SELECT ${ledgerEntryFields} FROM ledger_entries WHERE id = $1`, [id])
      return rows[0]
    },
    async createLedgerEntry(entry) {
      const { rows } = await pool.query<LedgerEntry>(`
        INSERT INTO ledger_entries (id, type, amount, currency, category_id, date, note, created_at, cny_rate, rate_date)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        RETURNING ${ledgerEntryFields}
      `, [entry.id, ...ledgerEntryValues(entry)])
      return rows[0]
    },
    async updateLedgerEntry(id, entry) {
      const { rows } = await pool.query<LedgerEntry>(`
        UPDATE ledger_entries SET type = $2, amount = $3, currency = $4, category_id = $5, date = $6,
          note = $7, created_at = $8, cny_rate = $9, rate_date = $10
        WHERE id = $1
        RETURNING ${ledgerEntryFields}
      `, [id, ...ledgerEntryValues(entry)])
      return rows[0]
    },
    async deleteLedgerEntry(id) {
      const { rowCount } = await pool.query('DELETE FROM ledger_entries WHERE id = $1', [id])
      return rowCount === 1
    },
    async listLedgerCategories() {
      const { rows } = await pool.query<LedgerCategory>(`SELECT ${ledgerCategoryFields} FROM ledger_categories`)
      return rows
    },
    async getLedgerCategory(id) {
      const { rows } = await pool.query<LedgerCategory>(`SELECT ${ledgerCategoryFields} FROM ledger_categories WHERE id = $1`, [id])
      return rows[0]
    },
    async createLedgerCategory(category) {
      const { rows } = await pool.query<LedgerCategory>(`
        INSERT INTO ledger_categories (id, name, archived) VALUES ($1, $2, $3) RETURNING ${ledgerCategoryFields}
      `, [category.id, category.name, category.archived])
      return rows[0]
    },
    async updateLedgerCategory(id, changes) {
      const { rows } = await pool.query<LedgerCategory>(`
        UPDATE ledger_categories SET name = COALESCE($2, name), archived = COALESCE($3, archived)
        WHERE id = $1 RETURNING ${ledgerCategoryFields}
      `, [id, changes.name, changes.archived])
      return rows[0]
    },
    async getLatestLedgerExpense() {
      const { rows } = await pool.query<LedgerEntry>(`
        SELECT ${ledgerEntryFields} FROM ledger_entries WHERE type = 'expense' ORDER BY ${ledgerEntryOrder} LIMIT 1
      `)
      return rows[0]
    },
    async listGoals() {
      const { rows } = await pool.query<GoalWithMilestones>(`
        SELECT ${goalFields}, coalesce((
          SELECT jsonb_agg(jsonb_build_object(
            'id', milestone.id, 'goalId', milestone.goal_id, 'title', milestone.title,
            'dueDate', milestone.due_date, 'progress', milestone.progress
          ) ORDER BY milestone.due_date NULLS LAST, milestone.id COLLATE "C")
          FROM milestones AS milestone WHERE milestone.goal_id = goal.id
        ), '[]'::jsonb) AS milestones
        FROM goals AS goal ORDER BY goal.due_date NULLS LAST, goal.id COLLATE "C"
      `)
      return rows
    },
    async createGoal(goal) {
      const { rows } = await pool.query<GoalRecord>(`
        INSERT INTO goals (id, title, due_date) VALUES ($1, $2, $3) RETURNING ${goalFields}
      `, [goal.id, goal.title, goal.dueDate])
      return rows[0]
    },
    async updateGoal(goalId, input) {
      const { rows } = await pool.query<GoalRecord>(`
        UPDATE goals SET title = $2, due_date = $3 WHERE id = $1 RETURNING ${goalFields}
      `, [goalId, input.title, input.dueDate])
      return rows[0]
    },
    async deleteGoal(goalId) {
      const { rowCount } = await pool.query('DELETE FROM goals WHERE id = $1', [goalId])
      return rowCount === 1
    },
    async createMilestone(milestone) {
      const { rows } = await pool.query<Milestone>(`
        INSERT INTO milestones (id, goal_id, title, due_date, progress)
        SELECT $1, id, $3, $4::date, $5::integer FROM goals WHERE id = $2 FOR KEY SHARE
        RETURNING ${milestoneFields}
      `, [milestone.id, milestone.goalId, milestone.title, milestone.dueDate, milestone.progress])
      return rows[0]
    },
    async updateMilestone(goalId, milestoneId, input) {
      const { rows } = await pool.query<Milestone>(`
        UPDATE milestones SET title = $3, due_date = $4, progress = $5
        WHERE id = $2 AND goal_id = $1 RETURNING ${milestoneFields}
      `, [goalId, milestoneId, input.title, input.dueDate, input.progress])
      return rows[0]
    },
    async deleteMilestone(goalId, milestoneId) {
      const { rowCount } = await pool.query('DELETE FROM milestones WHERE id = $2 AND goal_id = $1', [goalId, milestoneId])
      return rowCount === 1
    },
  }
}

export function createStore(databaseUrl?: string): Store {
  return databaseUrl ? createPostgresStore(databaseUrl) : createMemoryStore()
}
