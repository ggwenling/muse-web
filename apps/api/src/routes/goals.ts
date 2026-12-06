import type { Goal, GoalInput, MilestoneInput } from '@muse/shared'
import { isDateOnly } from '../dates.js'
import type { Store } from '../db.js'
import { HttpError } from '../http-error.js'
import type { ApiRouter } from './api-router.js'

const idPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i

function readFields(body: unknown): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new HttpError(400, 'Expected an object')
  }
  return body as Record<string, unknown>
}

function readId(value: string): string {
  if (!idPattern.test(value)) throw new HttpError(404, 'Goal or milestone not found')
  return value.toLowerCase()
}

function readGoal({ title, dueDate = null }: Record<string, unknown>): GoalInput {
  if (typeof title !== 'string' || !title.trim() || title.includes('\0')) {
    throw new HttpError(400, 'Title must be nonempty text')
  }
  if (dueDate !== null && !isDateOnly(dueDate)) {
    throw new HttpError(400, 'Due date must be YYYY-MM-DD or null')
  }
  return { title: title.trim(), dueDate }
}

function readMilestone(body: unknown): MilestoneInput {
  const fields = readFields(body)
  const { progress } = fields
  if (typeof progress !== 'number' || !Number.isInteger(progress) || progress < 0 || progress > 100) {
    throw new HttpError(400, 'Progress must be a whole number from 0 to 100')
  }
  return { ...readGoal(fields), progress }
}

export function registerGoalsRoutes(router: ApiRouter, store: Store) {
  router.get('/', async (_request, response) => {
    const goals: Goal[] = (await store.listGoals()).map(goal => {
      const { milestones } = goal
      const progress = milestones.length
        ? Math.round(milestones.reduce((sum, milestone) => sum + milestone.progress, 0) / milestones.length)
        : 0
      return { ...goal, progress }
    })
    response.json(goals)
  })

  router.post('/', async (request, response) => {
    const goal = await store.createGoal({ ...readGoal(readFields(request.body)), id: crypto.randomUUID() })
    response.status(201).json(goal)
  })

  router.put('/:goalId', async (request, response) => {
    const goal = await store.updateGoal(readId(request.params.goalId), readGoal(readFields(request.body)))
    if (!goal) throw new HttpError(404, 'Goal not found')
    response.json(goal)
  })

  router.delete('/:goalId', async (request, response) => {
    if (!await store.deleteGoal(readId(request.params.goalId))) {
      throw new HttpError(404, 'Goal not found')
    }
    response.status(204).end()
  })

  router.post('/:goalId/milestones', async (request, response) => {
    const milestone = await store.createMilestone({
      ...readMilestone(request.body), id: crypto.randomUUID(), goalId: readId(request.params.goalId),
    })
    if (!milestone) throw new HttpError(404, 'Goal not found')
    response.status(201).json(milestone)
  })

  router.put('/:goalId/milestones/:milestoneId', async (request, response) => {
    const milestone = await store.updateMilestone(
      readId(request.params.goalId), readId(request.params.milestoneId), readMilestone(request.body),
    )
    if (!milestone) throw new HttpError(404, 'Milestone not found for this goal')
    response.json(milestone)
  })

  router.delete('/:goalId/milestones/:milestoneId', async (request, response) => {
    if (!await store.deleteMilestone(readId(request.params.goalId), readId(request.params.milestoneId))) {
      throw new HttpError(404, 'Milestone not found for this goal')
    }
    response.status(204).end()
  })
}
