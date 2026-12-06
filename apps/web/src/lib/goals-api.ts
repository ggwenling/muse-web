import type { Goal, GoalInput, GoalRecord, Milestone, MilestoneInput } from '@muse/shared'
import { request } from './api'

const goals = '/api/goals'

function goalPath(id: string): string {
  return `${goals}/${encodeURIComponent(id)}`
}

function milestonePath(goalId: string, milestoneId?: string): string {
  const path = `${goalPath(goalId)}/milestones`
  return milestoneId ? `${path}/${encodeURIComponent(milestoneId)}` : path
}

export function listGoals(signal?: AbortSignal): Promise<Goal[]> {
  return request(goals, { signal })
}

export function saveGoal(input: GoalInput, id?: string): Promise<GoalRecord> {
  return request(id ? goalPath(id) : goals, { method: id ? 'PUT' : 'POST', body: JSON.stringify(input) })
}

export function deleteGoal(id: string): Promise<void> {
  return request(goalPath(id), { method: 'DELETE' })
}

export function saveMilestone(input: MilestoneInput, goalId: string, id?: string): Promise<Milestone> {
  return request(milestonePath(goalId, id), { method: id ? 'PUT' : 'POST', body: JSON.stringify(input) })
}

export function deleteMilestone(goalId: string, id: string): Promise<void> {
  return request(milestonePath(goalId, id), { method: 'DELETE' })
}
