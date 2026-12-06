import type { GoalRecord, LedgerCategory, LedgerEntry, Milestone, ReminderEvent, Subscription, Todo } from '@muse/shared'
import type { GoalWithMilestones, Store } from '../apps/api/src/db.js'
import { subscriptionReminder } from '../apps/api/src/jobs/reminder-scan.js'

export interface SupabaseEnv {
  SUPABASE_URL: string
  SUPABASE_PUBLISHABLE_KEY: string
  MUSE_DB_TOKEN: string
}

type Kind = 'subscription' | 'todo' | 'reminder' | 'ledger-entry' | 'ledger-category' | 'goal' | 'milestone'
type Operation = 'ping' | 'list' | 'get' | 'insert' | 'update' | 'toggle' | 'delete' | 'latest-expense'

export function createSupabaseStore(env: SupabaseEnv): Store {
  async function rpc<T>(operation: Operation, kind: Kind, id: string | null = null, data: object | null = null): Promise<T> {
    let rpcName = 'muse_web_records'
    if (kind === 'ledger-entry' || kind === 'ledger-category') rpcName = 'muse_web_ledger'
    if (kind === 'goal' || kind === 'milestone') rpcName = 'muse_web_goals'
    const response = await fetch(new URL(`/rest/v1/rpc/${rpcName}`, env.SUPABASE_URL), {
      method: 'POST',
      headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_token: env.MUSE_DB_TOKEN, p_operation: operation, p_kind: kind, p_id: id, p_data: data }),
      signal: AbortSignal.timeout(5000),
    })
    if (!response.ok) throw new Error(`Muse Web database request failed (${response.status})`)
    return await response.json() as T
  }

  async function optional<T>(operation: 'get' | 'insert' | 'update' | 'toggle' | 'latest-expense', kind: Kind, id: string | null = null, data?: object): Promise<T | undefined> {
    return await rpc<T | null>(operation, kind, id, data) ?? undefined
  }

  return {
    async initialize() { await rpc<boolean>('ping', 'todo') },
    async close() {},
    listSubscriptions: () => rpc<Subscription[]>('list', 'subscription'),
    getSubscription: id => optional<Subscription>('get', 'subscription', id),
    createSubscription: record => rpc<Subscription>('insert', 'subscription', record.id, record),
    updateSubscription: (id, changes) => optional<Subscription>('update', 'subscription', id, changes),
    deleteSubscription: id => rpc<boolean>('delete', 'subscription', id),
    listTodos: () => rpc<Todo[]>('list', 'todo'),
    getTodo: id => optional<Todo>('get', 'todo', id),
    createTodo: record => rpc<Todo>('insert', 'todo', record.id, record),
    updateTodo: (id, changes) => optional<Todo>('update', 'todo', id, changes),
    toggleTodo: id => optional<Todo>('toggle', 'todo', id),
    deleteTodo: id => rpc<boolean>('delete', 'todo', id),
    async listReminders() {
      const [manual, subscriptions] = await Promise.all([
        rpc<ReminderEvent[]>('list', 'reminder'),
        rpc<Subscription[]>('list', 'subscription'),
      ])
      return manual.concat(subscriptions.flatMap(subscription => subscriptionReminder(subscription) ?? []))
    },
    createManualReminder: record => rpc<ReminderEvent>('insert', 'reminder', record.id, record),
    deleteManualReminder: id => rpc<boolean>('delete', 'reminder', id),
    async syncSubscriptionReminders() {},
    listLedgerEntries: month => rpc<LedgerEntry[]>('list', 'ledger-entry', null, month ? { month } : null),
    getLedgerEntry: id => optional<LedgerEntry>('get', 'ledger-entry', id),
    createLedgerEntry: entry => rpc<LedgerEntry>('insert', 'ledger-entry', entry.id, entry),
    updateLedgerEntry: (id, entry) => optional<LedgerEntry>('update', 'ledger-entry', id, entry),
    deleteLedgerEntry: id => rpc<boolean>('delete', 'ledger-entry', id),
    listLedgerCategories: () => rpc<LedgerCategory[]>('list', 'ledger-category'),
    getLedgerCategory: id => optional<LedgerCategory>('get', 'ledger-category', id),
    createLedgerCategory: category => rpc<LedgerCategory>('insert', 'ledger-category', category.id, category),
    updateLedgerCategory: (id, changes) => optional<LedgerCategory>('update', 'ledger-category', id, changes),
    getLatestLedgerExpense: () => optional<LedgerEntry>('latest-expense', 'ledger-entry'),
    listGoals: () => rpc<GoalWithMilestones[]>('list', 'goal'),
    createGoal: goal => rpc<GoalRecord>('insert', 'goal', goal.id, goal),
    updateGoal: (goalId, input) => optional<GoalRecord>('update', 'goal', goalId, input),
    deleteGoal: goalId => rpc<boolean>('delete', 'goal', goalId),
    createMilestone: milestone => optional<Milestone>('insert', 'milestone', milestone.id, milestone),
    updateMilestone: (goalId, milestoneId, input) => optional<Milestone>('update', 'milestone', milestoneId, { ...input, goalId }),
    deleteMilestone: (goalId, milestoneId) => rpc<boolean>('delete', 'milestone', milestoneId, { goalId }),
  }
}
