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
