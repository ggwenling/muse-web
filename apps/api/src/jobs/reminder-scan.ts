import type { ReminderEvent, Subscription } from '@muse/shared'
import { addDays } from '../dates.js'
import type { Store } from '../db.js'

const reminderLeadDays = 3
const scanInterval = 60 * 60 * 1000

export function subscriptionReminder(subscription: Subscription): ReminderEvent | undefined {
  if (subscription.status !== 'active') return undefined

  return {
    id: subscription.id,
    title: `${subscription.name}续费`,
    date: addDays(subscription.renewalDate, -reminderLeadDays),
    daysBefore: reminderLeadDays,
    source: 'subscription',
    sourceId: subscription.id,
  }
}

export function startReminderScan(store: Pick<Store, 'syncSubscriptionReminders'>): () => void {
  let running = false

  async function scan() {
    if (running) return
    running = true
    try {
      await store.syncSubscriptionReminders()
    } catch (error) {
      console.error('Subscription reminder scan failed:', error)
    } finally {
      running = false
    }
  }

  void scan()
  const timer = setInterval(() => void scan(), scanInterval)
  timer.unref()
  return () => clearInterval(timer)
}
