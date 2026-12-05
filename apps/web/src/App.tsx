import { useLayoutEffect, useState, type ComponentType } from 'react'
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
  const [view, setView] = useState<PageId | 'add-subscription'>('home')
  const page = view === 'add-subscription' ? 'subscriptions' : view

  useLayoutEffect(() => {
    document.scrollingElement?.scrollTo({ top: 0, behavior: 'instant' })
  }, [view])

  return (
    <div className="muse-shell">
      <main>
        {page === 'home' ? (
          <HomePage onNavigate={setView} />
        ) : page === 'subscriptions' ? (
          <SubscriptionsPage initialCreate={view === 'add-subscription'} />
        ) : page === 'todos' ? (
          <TodosPage />
        ) : (
          <SchedulePage />
        )}
      </main>
      <nav
        aria-label="主要导航"
        className="muse-nav"
      >
        <ul>
          {pages.map(({ id, name, Icon }) => {
            const active = page === id
            return (
              <li key={id}>
                <button
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setView(id)}
                  className="muse-tab"
                >
                  <span className="muse-tab-icon">
                    <Icon width={20} height={20} />
                  </span>
                  <span>{name}</span>
                </button>
              </li>
            )
          })}
        </ul>
      </nav>
    </div>
  )
}
