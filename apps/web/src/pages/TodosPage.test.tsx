import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import type { Todo } from '@muse/shared'
import { TodosPage } from './TodosPage'
import '@/test/dialog'

const todos: Todo[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    title: '复习数据库原理',
    priority: '高',
    dueDate: '2026-12-07',
    done: false,
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    title: '交 IT 企业调研报告',
    priority: '中',
    dueDate: null,
    done: false,
  },
  {
    id: '33333333-3333-4333-8333-333333333333',
    title: '买火车票',
    priority: '低',
    dueDate: '2026-12-04',
    done: true,
  },
]

function mockFetch(handler: (url: string, init?: RequestInit) => unknown) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const body = handler(url, init)
    return new Response(JSON.stringify(body), { status: 200 })
  })
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

test('renders todos with priorities and due labels', async () => {
  mockFetch(url => {
    if (url === '/api/todos') return todos
    throw new Error(`unexpected ${url}`)
  })

  render(<TodosPage />)

  await waitFor(() => {
    expect(screen.getByText('复习数据库原理')).toBeTruthy()
  })
  expect(screen.getByText('交 IT 企业调研报告')).toBeTruthy()
  expect(screen.getByText('买火车票')).toBeTruthy()
  expect(screen.getByText(/2 项未完成/)).toBeTruthy()
  expect(screen.getAllByText('高').length).toBeGreaterThan(0)
  const reviewRow = screen.getByText('复习数据库原理').closest('li')
  if (!reviewRow) throw new Error('todo row not found')
  expect(within(reviewRow).getByText('高')).toBeTruthy()
  expect(screen.getByText('无截止日期')).toBeTruthy()
})

test('shows the empty state when there are no todos', async () => {
  mockFetch(url => {
    if (url === '/api/todos') return []
    throw new Error(`unexpected ${url}`)
  })

  render(<TodosPage />)

  await waitFor(() => {
    expect(screen.getByText('暂无待办')).toBeTruthy()
  })
})

test('shows an error and retry when loading fails', async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network down'))

  render(<TodosPage />)

  await waitFor(() => {
    expect(screen.getByRole('alert')).toBeTruthy()
  })
  expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
})

test('creates a todo and shows it in the list', async () => {
  const created: Todo = {
    id: '44444444-4444-4444-8444-444444444444',
    title: '准备蓝桥杯',
    priority: '高',
    dueDate: '2026-12-20',
    done: false,
  }
  let list = todos
  mockFetch((url, init) => {
    if (url === '/api/todos' && init?.method === 'POST') {
      list = [...list, created]
      return created
    }
    if (url === '/api/todos') return list
    throw new Error(`unexpected ${url}`)
  })

  const user = userEvent.setup()
  render(<TodosPage />)
  await waitFor(() => {
    expect(screen.getByText('复习数据库原理')).toBeTruthy()
  })

  await user.click(screen.getByRole('button', { name: '添加待办' }))
  const dialog = screen.getByRole('dialog', { name: '添加待办' })
  await user.type(within(dialog).getByLabelText('待办内容'), '准备蓝桥杯')
  await user.click(screen.getByRole('button', { name: '高' }))
  await user.click(screen.getByRole('button', { name: '添加' }))

  await waitFor(() => {
    expect(screen.getByText('准备蓝桥杯')).toBeTruthy()
  })
  expect(screen.getByText(/已添加待办：准备蓝桥杯/)).toBeTruthy()
  expect(document.activeElement).toBe(screen.getByRole('checkbox', { name: '准备蓝桥杯' }))
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('keeps a failed save visible after native close and allows reopening after dismissal', async () => {
  let finishSave!: (response: Response) => void
  const pending = new Promise<Response>(resolve => { finishSave = resolve })
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) =>
    init?.method === 'POST' ? pending : Response.json([]))
  const user = userEvent.setup()
  render(<TodosPage />)
  const add = await screen.findByRole('button', { name: '添加待办' })
  await user.click(add)
  const dialog = screen.getByRole<HTMLDialogElement>('dialog')
  await user.type(within(dialog).getByLabelText('待办内容'), '保存草稿')
  await user.click(within(dialog).getByRole('button', { name: '添加' }))
  dialog.close()
  fireEvent(dialog, new Event('close'))
  finishSave(Response.json({ error: '保存失败' }, { status: 503 }))
  expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveProperty('textContent', '保存失败')
  dialog.close()
  fireEvent(dialog, new Event('close'))
  await user.click(add)
  expect(within(screen.getByRole('dialog')).getByLabelText('待办内容')).toHaveProperty('value', '保存草稿')
})

test('toggles a todo to done when its title is clicked', async () => {
  const toggled: Todo = { ...todos[0], done: true }
  mockFetch((url, init) => {
    if (url === '/api/todos/11111111-1111-4111-8111-111111111111/toggle' && init?.method === 'PATCH') {
      return toggled
    }
    if (url === '/api/todos') return todos
    throw new Error(`unexpected ${url}`)
  })

  const user = userEvent.setup()
  render(<TodosPage />)
  await waitFor(() => {
    expect(screen.getByText('复习数据库原理')).toBeTruthy()
  })

  await user.click(screen.getByText('复习数据库原理'))

  await waitFor(() => {
    expect(
      screen.getByRole('checkbox', { name: '复习数据库原理' }).getAttribute('aria-checked'),
    ).toBe('true')
  })
})

test('deletes a todo after confirming', async () => {
  mockFetch((url, init) => {
    if (url === '/api/todos/22222222-2222-4222-8222-222222222222' && init?.method === 'DELETE') {
      return undefined
    }
    if (url === '/api/todos') return todos
    throw new Error(`unexpected ${url}`)
  })

  const user = userEvent.setup()
  render(<TodosPage />)
  await waitFor(() => {
    expect(screen.getByText('交 IT 企业调研报告')).toBeTruthy()
  })

  const row = screen.getByText('交 IT 企业调研报告').closest('li')
  if (!row) throw new Error('todo row not found')
  await user.click(within(row).getByRole('button', { name: '删除待办「交 IT 企业调研报告」' }))
  await user.click(screen.getByRole('button', { name: '确认删除' }))

  await waitFor(() => {
    expect(screen.queryByText('交 IT 企业调研报告')).toBeNull()
  })
  expect(screen.getByText(/已删除待办：交 IT 企业调研报告/)).toBeTruthy()
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: '待办清单' }))
})

test('keeps the checkbox state after failure and lets the user retry', async () => {
  let attempts = 0
  mockFetch((_url, init) => {
    if (init?.method !== 'PATCH') return todos
    if (++attempts === 1) throw new Error('offline')
    return { ...todos[0], done: true }
  })
  const user = userEvent.setup()
  render(<TodosPage />)
  const checkbox = await screen.findByRole('checkbox', { name: '复习数据库原理' })
  await user.click(checkbox)
  expect((await screen.findByRole('alert')).textContent).toContain('更新失败')
  expect(checkbox.getAttribute('aria-checked')).toBe('false')
  await user.click(checkbox)
  await waitFor(() => expect(checkbox.getAttribute('aria-checked')).toBe('true'))
  expect(screen.queryByRole('alert')).toBeNull()
})

test('keeps a failed deletion in place until a retry succeeds', async () => {
  let attempts = 0
  mockFetch((_url, init) => {
    if (init?.method !== 'DELETE') return todos
    if (++attempts === 1) throw new Error('offline')
    return undefined
  })
  const user = userEvent.setup()
  render(<TodosPage />)
  await user.click(await screen.findByRole('button', { name: '删除待办「买火车票」' }))
  await user.click(screen.getByRole('button', { name: '确认删除' }))
  expect((await screen.findByRole('alert')).textContent).toContain('删除失败')
  expect(screen.getByText('买火车票')).toBeTruthy()
  await user.click(screen.getByRole('button', { name: '确认删除' }))
  await waitFor(() => expect(screen.queryByText('买火车票')).toBeNull())
})

test('ignores N shortcut during load errors and re-announces repeated notices after auto-dismiss', async () => {
  let fail = true
  let nextId = 10
  let list: Todo[] = []
  mockFetch((url, init) => {
    if (fail) throw new Error('offline')
    if (url === '/api/todos' && init?.method === 'POST') {
      const created: Todo = { id: `new-${++nextId}`, title: '交水电费', priority: '中', dueDate: null, done: false }
      list = [...list, created]
      return created
    }
    return list
  })

  const user = userEvent.setup()
  render(<TodosPage />)

  expect(await screen.findByRole('alert')).toBeTruthy()
  await user.keyboard('n')
  fail = false
  await user.click(screen.getByRole('button', { name: '重试' }))
  expect(await screen.findByText('暂无待办')).toBeTruthy()
  expect(screen.queryByRole('dialog')).toBeNull()

  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    async function submitTodo(title: string) {
      fireEvent.click(screen.getByRole('button', { name: '添加待办' }))
      fireEvent.change(screen.getByLabelText('待办内容'), { target: { value: title } })
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: '添加' }))
        await Promise.resolve()
      })
    }

    await submitTodo('交水电费')
    expect(screen.getByText('已添加待办：交水电费')).toBeTruthy()

    const noticeNode = screen.getByText('已添加待办：交水电费').closest('p')!
    fireEvent.mouseEnter(noticeNode)
    act(() => { vi.advanceTimersByTime(6500) })
    expect(screen.getByText('已添加待办：交水电费')).toBeTruthy()
    fireEvent.mouseLeave(noticeNode)
    act(() => { vi.advanceTimersByTime(6500) })
    expect(screen.queryByText('已添加待办：交水电费')).toBeNull()

    await submitTodo('交水电费')
    expect(screen.getByText('已添加待办：交水电费')).toBeTruthy()
  } finally {
    vi.useRealTimers()
  }
})

test('does not reset the 6-second notice auto-dismiss timer on parent re-renders', async () => {
  let list: Todo[] = [...todos]
  mockFetch((url, init) => {
    if (url === '/api/todos' && init?.method === 'POST') {
      const created: Todo = { id: 'new-99', title: '交水电费', priority: '中', dueDate: null, done: false }
      list = [...list, created]
      return created
    }
    if (url === '/api/todos/1/toggle' && init?.method === 'PATCH') {
      const toggled = { ...list[0], done: !list[0].done }
      list = list.map(item => item.id === toggled.id ? toggled : item)
      return toggled
    }
    return list
  })

  render(<TodosPage />)
  expect(await screen.findByText('复习数据库原理')).toBeTruthy()

  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    fireEvent.click(screen.getByRole('button', { name: '添加待办' }))
    fireEvent.change(screen.getByLabelText('待办内容'), { target: { value: '交水电费' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '添加' }))
      await Promise.resolve()
    })
    expect(screen.getByText('已添加待办：交水电费')).toBeTruthy()

    // Cross the 950ms highlight-clear re-render and trigger another state re-render mid-window.
    act(() => { vi.advanceTimersByTime(3500) })
    expect(screen.getByText('已添加待办：交水电费')).toBeTruthy()

    await act(async () => {
      fireEvent.click(screen.getByRole('checkbox', { name: '复习数据库原理' }))
      await Promise.resolve()
    })
    expect(screen.getByText('已添加待办：交水电费')).toBeTruthy()

    // Advancing the remaining 2600ms (total 6100ms) must dismiss the notice without resetting to 6000ms.
    act(() => { vi.advanceTimersByTime(2600) })
    expect(screen.queryByText('已添加待办：交水电费')).toBeNull()
  } finally {
    vi.useRealTimers()
  }
})
