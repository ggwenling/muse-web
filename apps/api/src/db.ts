import pg, { type PoolClient } from 'pg'
import type { ReminderEvent, Subscription, Todo } from '@muse/shared'
import { subscriptionReminder } from './jobs/reminder-scan.js'

type SubscriptionChanges = Partial<Omit<Subscription, 'id'>>
type TodoChanges = Partial<Omit<Todo, 'id'>>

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
}

export function createMemoryStore(): Store {
  const subscriptions = new Map<string, Subscription>()
  const todos = new Map<string, Todo>()
  const reminders = new Map<string, ReminderEvent>()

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
  }
}

export function createStore(databaseUrl?: string): Store {
  return databaseUrl ? createPostgresStore(databaseUrl) : createMemoryStore()
}
