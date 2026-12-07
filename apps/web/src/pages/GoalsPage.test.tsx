import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Goal, GoalInput, Milestone, MilestoneInput } from '@muse/shared'
import { afterEach, expect, test, vi } from 'vitest'
import GoalsPage from './GoalsPage'
import '@/test/dialog'

const milestone: Milestone = { id: 'stage', goalId: 'goal', title: '第一阶段', dueDate: null, progress: 20 }
const goal: Goal = { id: 'goal', title: '学习数据库', dueDate: null, milestones: [milestone], progress: 20 }

function mockFetch(handler: (path: string, init?: RequestInit) => unknown) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const path = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url
    const result = await handler(path, init)
    if (result instanceof Response) return result
    return result === undefined ? new Response(null, { status: 204 }) : Response.json(result)
  })
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

test('adds a dated goal and a milestone without a deadline in its own goal', async () => {
  let items: Goal[] = []
  mockFetch((path, init) => {
    if (path === '/api/goals' && init?.method === 'POST') {
      const input = JSON.parse(String(init.body)) as GoalInput
      expect(input).toEqual({ title: '学习数据库', dueDate: '2026-12-30' })
      items = [{ ...input, id: goal.id, milestones: [], progress: 0 }]
      return { ...input, id: goal.id }
    }
    if (path === '/api/goals') return items
    if (path === '/api/goals/goal/milestones' && init?.method === 'POST') {
      const input = JSON.parse(String(init.body)) as MilestoneInput
      expect(input).toEqual({ title: '第一阶段', dueDate: null, progress: 20 })
      const created = { ...milestone, ...input }
      items = [{ ...items[0], milestones: [created], progress: created.progress }]
      return created
    }
    throw new Error(`Unexpected request: ${path}`)
  })
  const user = userEvent.setup()

  render(<GoalsPage />)
  await user.click(await screen.findByRole('button', { name: '新建目标' }))
  let dialog = screen.getByRole('dialog', { name: '新建目标' })
  await user.type(within(dialog).getByLabelText('标题'), '学习数据库')
  fireEvent.change(within(dialog).getByLabelText('截止日期'), { target: { value: '2026-12-30' } })
  await user.click(within(dialog).getByRole('button', { name: '添加' }))
  expect(await screen.findByRole('progressbar', { name: '学习数据库的进度' })).toHaveProperty('value', 0)
  expect(screen.getByText('2026-12-30').getAttribute('datetime')).toBe('2026-12-30')
  await user.click(screen.getByRole('button', { name: '为「学习数据库」添加里程碑' }))
  dialog = screen.getByRole('dialog', { name: '添加里程碑' })
  await user.type(within(dialog).getByLabelText('标题'), '第一阶段')
  await user.clear(within(dialog).getByLabelText('完成进度（%）'))
  await user.type(within(dialog).getByLabelText('完成进度（%）'), '20')
  await user.click(within(dialog).getByRole('button', { name: '添加' }))
  expect(await screen.findByRole('progressbar', { name: '第一阶段的进度' })).toHaveProperty('value', 20)
  expect(screen.getByRole('progressbar', { name: '学习数据库的进度' })).toHaveProperty('value', 20)
})

test('uses the updated API aggregate on the same page after saving milestone progress', async () => {
  const second = { ...milestone, id: 'stage-2', title: '第二阶段', progress: 70 }
  let current = { ...goal, milestones: [milestone, second], progress: 45 }
  const fetch = mockFetch((path, init) => {
    if (path === '/api/goals') return [current]
    if (path === '/api/goals/goal/milestones/stage' && init?.method === 'PUT') {
      expect(JSON.parse(String(init.body))).toEqual({ title: '第一阶段', dueDate: null, progress: 80 })
      const updated = { ...milestone, progress: 80 }
      current = { ...current, milestones: [updated, second], progress: 75 }
      return updated
    }
    throw new Error(`Unexpected request: ${path}`)
  })
  const user = userEvent.setup()
  const location = window.location.href

  render(<GoalsPage />)
  const goalProgress = await screen.findByRole('progressbar', { name: '学习数据库的进度' })
  expect(goalProgress).toHaveProperty('value', 45)
  await user.click(screen.getByRole('button', { name: '编辑里程碑「第一阶段」' }))
  const dialog = screen.getByRole('dialog', { name: '编辑里程碑' })
  const progress = within(dialog).getByLabelText('完成进度（%）')
  await user.clear(progress)
  await user.type(progress, '80')
  await user.click(within(dialog).getByRole('button', { name: '保存' }))

  await waitFor(() => expect(goalProgress).toHaveProperty('value', 75))
  expect(screen.getByRole('progressbar', { name: '学习数据库的进度' })).toBe(goalProgress)
  expect(screen.getByRole('progressbar', { name: '第一阶段的进度' })).toHaveProperty('value', 80)
  expect(fetch.mock.calls.filter(([path]) => path === '/api/goals')).toHaveLength(2)
  expect(window.location.href).toBe(location)
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('warns that deleting a goal also removes milestones and waits for confirmation', async () => {
  let goals = [goal]
  const fetch = mockFetch((path, init) => {
    if (path === '/api/goals') return goals
    if (path === '/api/goals/goal' && init?.method === 'DELETE') {
      goals = []
      return undefined
    }
    throw new Error(`Unexpected request: ${path}`)
  })
  const user = userEvent.setup()

  render(<GoalsPage />)
  const remove = await screen.findByRole('button', { name: '删除目标「学习数据库」' })
  await user.click(remove)
  expect(screen.getByText('删除此目标也会删除其全部里程碑。')).toBeTruthy()
  expect(fetch.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false)
  await user.click(screen.getByRole('button', { name: '确认删除' }))
  expect(await screen.findByText('暂无目标')).toBeTruthy()
  expect(screen.queryByText('第一阶段')).toBeNull()
})

test('retries reading after a save without sending the write twice', async () => {
  let attempts = 0
  let current = goal
  const fetch = mockFetch((path, init) => {
    if (path === '/api/goals') {
      if (++attempts === 2) return Response.json({ error: '读取失败' }, { status: 503 })
      return [current]
    }
    if (path === '/api/goals/goal' && init?.method === 'PUT') {
      current = { ...goal, ...JSON.parse(String(init.body)) }
      return { id: current.id, title: current.title, dueDate: current.dueDate }
    }
    throw new Error(`Unexpected request: ${path}`)
  })
  const user = userEvent.setup()

  render(<GoalsPage />)
  await user.click(await screen.findByRole('button', { name: '编辑目标「学习数据库」' }))
  const dialog = screen.getByRole('dialog', { name: '编辑目标' })
  await user.clear(within(dialog).getByLabelText('标题'))
  await user.type(within(dialog).getByLabelText('标题'), '复习数据库')
  await user.click(within(dialog).getByRole('button', { name: '保存' }))
  expect(await screen.findByText('改动已保存。读取失败')).toBeTruthy()
  await user.click(screen.getByRole('button', { name: '重试' }))
  expect(await screen.findByRole('heading', { name: '复习数据库' })).toBeTruthy()
  expect(fetch.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(1)
})

test('links validation error and moves focus to title input on blank submit', async () => {
  mockFetch(path => {
    if (path === '/api/goals') return []
    throw new Error(`Unexpected request: ${path}`)
  })
  const user = userEvent.setup()

  render(<GoalsPage />)
  await user.click(await screen.findByRole('button', { name: '新建目标' }))
  const dialog = screen.getByRole('dialog', { name: '新建目标' })
  const titleInput = within(dialog).getByLabelText('标题')
  expect(titleInput.getAttribute('autocomplete')).toBe('off')
  await user.type(titleInput, '   ')
  await user.click(within(dialog).getByRole('button', { name: '添加' }))

  const alert = within(dialog).getByRole('alert')
  expect(alert.id).toBe('goals-form-error')
  expect(alert.textContent).toBe('请填写标题')
  expect(titleInput.getAttribute('aria-invalid')).toBe('true')
  expect(titleInput.getAttribute('aria-describedby')).toBe('goals-form-error')
  expect(document.activeElement).toBe(titleInput)

  await user.type(titleInput, '读完一本书')
  expect(titleInput.getAttribute('aria-invalid')).toBe('false')
  expect(within(dialog).queryByRole('alert')).toBeNull()
})

test('opens new goal dialog with N shortcut only when idle without load errors', async () => {
  let fail = true
  mockFetch(path => {
    if (fail) throw new Error('offline')
    if (path === '/api/goals') return [goal]
    throw new Error(`Unexpected request: ${path}`)
  })
  const user = userEvent.setup()

  render(<GoalsPage />)
  expect(await screen.findByRole('alert')).toBeTruthy()
  await user.keyboard('n')
  expect(screen.queryByRole('dialog')).toBeNull()

  fail = false
  await user.click(screen.getByRole('button', { name: '重试' }))
  expect(await screen.findByRole('heading', { name: '学习数据库' })).toBeTruthy()

  fireEvent.keyDown(window, { key: 'n', ctrlKey: true })
  expect(screen.queryByRole('dialog')).toBeNull()

  await user.keyboard('n')
  expect(screen.getByRole('dialog', { name: '新建目标' })).toBeTruthy()
})
