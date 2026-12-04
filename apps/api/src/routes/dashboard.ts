import type { Subscription } from '@muse/shared'
import { Router } from 'express'
import { addDays, todayInHongKong } from '../dates.js'
import type { Store } from '../db.js'
import type { MonthlyTotal } from '../services/monthly-total.js'
import { compareTodos } from './todos.js'

export function createDashboardRouter(
  store: Store,
  monthlyTotal: (subscriptions: Subscription[]) => Promise<MonthlyTotal>,
  now: () => Date,
): Router {
  const router = Router()

  router.get('/', async (_request, response) => {
    const today = todayInHongKong(now())
    const lastDay = addDays(today, 7)
    const [todos, reminders, subscriptions] = await Promise.all([
      store.listTodos(),
      store.listReminders(),
      store.listSubscriptions(),
    ])
    const spending = await monthlyTotal(subscriptions)

    const todayTodos = todos.filter(todo => !todo.done && todo.dueDate === today).sort(compareTodos)
    const upcoming = reminders
      .map(reminder => ({
        reminder,
        // Subscription dates already contain the three-day advance.
        triggerDate: reminder.source === 'subscription' ? reminder.date : addDays(reminder.date, -reminder.daysBefore),
      }))
      .filter(({ triggerDate }) => triggerDate >= today && triggerDate <= lastDay)
      .sort((left, right) => left.triggerDate.localeCompare(right.triggerDate))
      .map(({ reminder }) => reminder)

    const upcomingSubscriptions = subscriptions
      .filter(({ status, renewalDate }) => status === 'active' && renewalDate >= today && renewalDate <= lastDay)
      .sort((left, right) => left.renewalDate.localeCompare(right.renewalDate))

    response.json({
      todayTodos,
      upcoming,
      upcomingSubscriptions,
      monthlyTotalCNY: spending.totalCNY,
      monthlyTotalComplete: spending.rateDate !== '',
    })
  })

  return router
}
