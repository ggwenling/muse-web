import { useLayoutEffect, useRef, useState, type ComponentType } from 'react'
import { LayoutGroup, motion } from 'motion/react'
import {
  CalendarIcon,
  CheckSquareIcon,
  HomeIcon,
  LayersIcon,
} from '@/components/icons'
import { SPRING_CONTROL, SPRING_PILL, useSafeReducedMotion, VIEW_TRANSITION } from '@/lib/motion'
import { HomePage, type HomeNavigateTarget } from '@/pages/HomePage'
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

const pageOrder: Record<PageId, number> = {
  home: 0,
  subscriptions: 1,
  todos: 2,
  schedule: 3,
}

export default function App() {
  const [view, setView] = useState<'home' | HomeNavigateTarget>('home')
  const page: PageId = view === 'add-subscription' ? 'subscriptions'
    : view === 'add-todo' ? 'todos'
    : view === 'add-reminder' ? 'schedule'
    : view

  const reduced = useSafeReducedMotion()
  const prevPage = useRef<PageId>(page)
  const hasNavigated = useRef(false)
  const direction = useRef<1 | -1>(1)

  if (prevPage.current !== page) {
    direction.current = pageOrder[page] >= pageOrder[prevPage.current] ? 1 : -1
    prevPage.current = page
    hasNavigated.current = true
  }

  useLayoutEffect(() => {
    document.scrollingElement?.scrollTo({ top: 0, behavior: 'instant' })
  }, [view])

  useLayoutEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#13110F')
  }, [page])

  return (
    <div className={page === 'home' ? 'muse-shell is-home' : 'muse-shell'}>
      <main>
        <motion.div
          key={page}
          className="muse-stage"
          initial={
            hasNavigated.current
              ? reduced
                ? { opacity: 0 }
                : { opacity: 0, x: direction.current * 18, filter: 'blur(4px)' }
              : false
          }
          animate={reduced ? { opacity: 1 } : { opacity: 1, x: 0, filter: 'blur(0px)' }}
          transition={reduced ? { duration: 0.14 } : VIEW_TRANSITION}
        >
          {page === 'home' ? (
            <HomePage onNavigate={setView} />
          ) : page === 'subscriptions' ? (
            <SubscriptionsPage initialCreate={view === 'add-subscription'} />
          ) : page === 'todos' ? (
            <TodosPage initialCreate={view === 'add-todo'} />
          ) : (
            <SchedulePage initialCreate={view === 'add-reminder'} />
          )}
        </motion.div>
      </main>
      <LayoutGroup id="muse-nav">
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
                    {active && (
                      <motion.span
                        layoutId="muse-nav-pill"
                        className="muse-tab-pill"
                        aria-hidden="true"
                        transition={SPRING_PILL}
                      />
                    )}
                    <motion.span
                      className="muse-tab-icon"
                      animate={reduced ? undefined : { y: active ? -1 : 0, scale: active ? 1.06 : 1 }}
                      transition={SPRING_CONTROL}
                    >
                      <Icon width={20} height={20} />
                    </motion.span>
                    <span className="muse-tab-label">{name}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </nav>
      </LayoutGroup>
    </div>
  )
}
