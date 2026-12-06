export type SubscriptionCategory = 'AI' | '视频' | '音乐' | '云盘' | '工具' | '其他'

export interface Subscription {
  id: string
  name: string
  price: number
  currency: string
  cycle: '月' | '年'
  renewalDate: string
  category: SubscriptionCategory
  source: string
  status: 'active' | 'cancelled'
}

export interface Todo {
  id: string
  title: string
  priority: '高' | '中' | '低'
  dueDate: string | null
  done: boolean
}

export interface ReminderEvent {
  id: string
  title: string
  date: string
  daysBefore: number
  source: 'subscription' | 'todo' | 'manual'
  sourceId: string | null
}

export interface LedgerEntryInput {
  type: 'income' | 'expense'
  amount: number
  currency: string
  categoryId: string
  date: string
  note: string
}

export interface LedgerEntry extends LedgerEntryInput {
  id: string
  createdAt: string
  cnyRate: number | null
  rateDate: string | null
}

export interface LedgerCategory {
  id: string
  name: string
  archived: boolean
}

export interface LedgerMonth {
  entries: LedgerEntry[]
  incomeCny: number
  expenseCny: number
  missingCurrencies: string[]
}

export interface GoalInput {
  title: string
  dueDate: string | null
}

export interface GoalRecord extends GoalInput {
  id: string
}

export interface MilestoneInput extends GoalInput {
  progress: number
}

export interface Milestone extends MilestoneInput {
  id: string
  goalId: string
}

export interface Goal extends GoalRecord {
  milestones: Milestone[]
  progress: number
}

export interface GmailSuggestion {
  id: string
  name: string
  price: number
  currency: string
  cycle: '月' | '年'
  renewalDate: string
  category: Subscription['category']
  confidence: 'rule' | 'gemini'
}

export interface GmailStatus {
  configured: boolean
  connectedEmail: string | null
  geminiAvailable: boolean
}
