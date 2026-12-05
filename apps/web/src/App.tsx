import { useState, type ComponentType } from 'react'
import {
  CalendarIcon,
  CheckSquareIcon,
  HomeIcon,
  LayersIcon,
} from '@/components/icons'
import { HomePage } from '@/pages/HomePage'
import { SchedulePage } from '@/pages/SchedulePage'
import { SubscriptionsPage } from '@/pages/SubscriptionsPage'
import { TodosPage } from '@/pages/TodosPage'

type PageId = 'home' | 'subscriptions' | 'todos' | 'schedule'

type IconComponent = ComponentType<{ width?: number; height?: number; className?: string }>

const pages: { id: PageId; name: string; Icon: IconComponent }[] = [
  { id: 'home', name: '首页', Icon: HomeIcon },
  { id: 'subscriptions', name: '订阅', Icon: LayersIcon },
  { id: 'todos', name: '待办', Icon: CheckSquareIcon },
  { id: 'schedule', name: '日程', Icon: CalendarIcon },
]

export default function App() {
  const [page, setPage] = useState<PageId>('home')

  return (
    <div className="min-h-screen">
      <main>
        {page === 'home' ? (
          <HomePage onNavigate={setPage} />
        ) : page === 'subscriptions' ? (
          <SubscriptionsPage />
        ) : page === 'todos' ? (
          <TodosPage />
        ) : (
          <SchedulePage />
        )}
      </main>
      <nav
        aria-label="主要导航"
        className="fixed inset-x-0 bottom-0 z-10 border-t border-slate-200 bg-white/95 backdrop-blur"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <ul className="mx-auto grid max-w-3xl grid-cols-4">
          {pages.map(({ id, name, Icon }) => {
            const active = page === id
            return (
              <li key={id}>
                <button
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setPage(id)}
                  className={`flex min-h-16 w-full flex-col items-center justify-center gap-1 py-2 text-xs ${
                    active ? 'font-semibold text-blue-600' : 'text-slate-500'
                  }`}
                >
                  <Icon width={24} height={24} />
                  {name}
                </button>
              </li>
            )
          })}
        </ul>
      </nav>
    </div>
  )
}
