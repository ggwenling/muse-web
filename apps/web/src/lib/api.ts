import type { ReminderEvent, Subscription, Todo } from '@muse/shared'

export interface MonthlyTotal {
  totalCNY: number
  byCategory: Record<string, number>
  rateDate: string
}

export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  })
  if (response.status === 204) return undefined as T
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const message =
      body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
        ? body.error
        : `请求失败（${response.status}）`
    throw new ApiError(response.status, message)
  }
  return body as T
}

export function isAbortError(cause: unknown): boolean {
  return cause instanceof DOMException && cause.name === 'AbortError'
}

export function getBrowserAccount(signal: AbortSignal): Promise<{ email: string } | null> {
  return request<{ email: string } | null>('/auth/session', { signal })
}

export type SubscriptionInput = Omit<Subscription, 'id'>

export function listSubscriptions(signal?: AbortSignal): Promise<Subscription[]> {
  return request<Subscription[]>('/api/subscriptions', signal ? { signal } : undefined)
}

export function getMonthlyTotal(signal?: AbortSignal): Promise<MonthlyTotal> {
  return request<MonthlyTotal>('/api/subscriptions/monthly-total', signal ? { signal } : undefined)
}

export function createSubscription(input: SubscriptionInput): Promise<Subscription> {
  return request<Subscription>('/api/subscriptions', {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export function updateSubscription(id: string, input: Partial<SubscriptionInput>): Promise<Subscription> {
  return request<Subscription>(`/api/subscriptions/${id}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  })
}

export function deleteSubscription(id: string): Promise<void> {
  return request<void>(`/api/subscriptions/${id}`, { method: 'DELETE' })
}

export type TodoInput = Omit<Todo, 'id'>

export function listTodos(signal?: AbortSignal): Promise<Todo[]> {
  return request<Todo[]>('/api/todos', signal ? { signal } : undefined)
}

export function createTodo(input: TodoInput): Promise<Todo> {
  return request<Todo>('/api/todos', { method: 'POST', body: JSON.stringify(input) })
}

export function updateTodo(id: string, input: Partial<TodoInput>): Promise<Todo> {
  return request<Todo>(`/api/todos/${id}`, { method: 'PUT', body: JSON.stringify(input) })
}

export function toggleTodo(id: string): Promise<Todo> {
  return request<Todo>(`/api/todos/${id}/toggle`, { method: 'PATCH' })
}

export function deleteTodo(id: string): Promise<void> {
  return request<void>(`/api/todos/${id}`, { method: 'DELETE' })
}

export function listReminders(signal?: AbortSignal): Promise<ReminderEvent[]> {
  return request<ReminderEvent[]>('/api/reminders', signal ? { signal } : undefined)
}

export function createReminder(input: {
  title: string
  date: string
  daysBefore: number
}): Promise<ReminderEvent> {
  return request<ReminderEvent>('/api/reminders', {
    method: 'POST',
    body: JSON.stringify({ ...input, source: 'manual', sourceId: null }),
  })
}

export function deleteReminder(id: string): Promise<void> {
  return request<void>(`/api/reminders/${id}`, { method: 'DELETE' })
}

export interface DashboardData {
  todayTodos: Todo[]
  upcoming: ReminderEvent[]
  upcomingSubscriptions: Subscription[]
  monthlyTotalCNY: number
  monthlyTotalComplete: boolean
}

export function getDashboard(signal?: AbortSignal): Promise<DashboardData> {
  return request<DashboardData>('/api/dashboard', signal ? { signal } : undefined)
}
