import {
  Component,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react'
import { LayoutGroup, motion } from 'motion/react'
import {
  CalendarIcon,
  CheckSquareIcon,
  HomeIcon,
  LayersIcon,
  TargetIcon,
  WalletIcon,
} from '@/components/icons'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { SPRING_CONTROL, SPRING_PILL, useSafeReducedMotion, VIEW_TRANSITION } from '@/lib/motion'
import { HomePage, type HomeNavigateTarget } from '@/pages/HomePage'
import LedgerPage from '@/pages/LedgerPage'
import { SchedulePage } from '@/pages/SchedulePage'
import { SubscriptionsPage } from '@/pages/SubscriptionsPage'
import { TodosPage } from '@/pages/TodosPage'

interface RouteErrorBoundaryProps {
  title: string
  onRetry: () => void
  children: ReactNode
}

interface RouteErrorBoundaryState {
  failed: boolean
}

class RouteErrorBoundary extends Component<RouteErrorBoundaryProps, RouteErrorBoundaryState> {
  state: RouteErrorBoundaryState = { failed: false }

  static getDerivedStateFromError(): RouteErrorBoundaryState {
    return { failed: true }
  }

  componentWillUnmount() {
    if (this.state.failed) this.props.onRetry()
  }

  handleRetry = () => {
    this.setState({ failed: false })
    this.props.onRetry()
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="module-page module-goals">
          <header className="module-head">
            <h1 className="page-title">{this.props.title}</h1>
          </header>
          <Alert variant="destructive" className="mt-6 bg-card">
            <AlertTitle>加载失败</AlertTitle>
            <AlertDescription>页面加载失败，请重试。</AlertDescription>
            <Button type="button" onClick={this.handleRetry} className="mt-3 min-h-11">重试</Button>
          </Alert>
        </div>
      )
    }
    return this.props.children
  }
}

type PageId = 'home' | 'subscriptions' | 'todos' | 'schedule' | 'ledger' | 'goals'
type View = PageId | HomeNavigateTarget

type IconComponent = ComponentType<{ width?: number; height?: number; className?: string }>

const pages: { id: PageId; name: string; Icon: IconComponent }[] = [
  { id: 'home', name: '首页', Icon: HomeIcon },
  { id: 'subscriptions', name: '订阅', Icon: LayersIcon },
  { id: 'todos', name: '待办', Icon: CheckSquareIcon },
  { id: 'schedule', name: '日程', Icon: CalendarIcon },
  { id: 'ledger', name: '记账', Icon: WalletIcon },
  { id: 'goals', name: '目标', Icon: TargetIcon },
]

const pageOrder: Record<PageId, number> = {
  home: 0,
  subscriptions: 1,
  todos: 2,
  schedule: 3,
  ledger: 4,
  goals: 5,
}

const pageTitles: Record<PageId, string> = {
  home: 'Muse Web · 仪表盘',
  subscriptions: 'Muse Web · 订阅',
  todos: 'Muse Web · 待办',
  schedule: 'Muse Web · 日程',
  ledger: 'Muse Web · 记账',
  goals: 'Muse Web · 目标',
}

function tabHref(page: PageId): string {
  return page === 'home' ? '/' : `/?tab=${page}`
}

function readPageFromUrl(): PageId {
  if (typeof window === 'undefined') return 'home'
  const tab = new URLSearchParams(window.location.search).get('tab')
  return pages.find(page => page.id === tab)?.id ?? 'home'
}

function writePageToUrl(page: PageId) {
  if (typeof window === 'undefined' || typeof window.history?.pushState !== 'function') return
  const current = readPageFromUrl()
  if (current === page) return
  try {
    const url = new URL(window.location.href)
    if (page === 'home') url.searchParams.delete('tab')
    else url.searchParams.set('tab', page)
    if (page !== 'ledger') url.searchParams.delete('month')
    if (page !== 'subscriptions') url.searchParams.delete('gmail')
    window.history.pushState({ page }, '', `${url.pathname}${url.search}${url.hash}`)
  } catch {
    // Ignore history restrictions in sandboxed iframes
  }
}

function viewToPage(view: View): PageId {
  return view === 'add-subscription' ? 'subscriptions'
    : view === 'add-todo' ? 'todos'
    : view === 'add-reminder' ? 'schedule'
    : view
}

export default function App() {
  const [view, setView] = useState<View>(() => readPageFromUrl())
  const [goalsRetryKey, setGoalsRetryKey] = useState(0)
  const page: PageId = viewToPage(view)
  const GoalsPage = useMemo(() => lazy(() => import('@/pages/GoalsPage')), [goalsRetryKey])

  const reduced = useSafeReducedMotion()
  const prevPage = useRef<PageId>(page)
  const hasNavigated = useRef(false)
  const direction = useRef<1 | -1>(1)
  const tabRefs = useRef<(HTMLAnchorElement | null)[]>([])

  if (prevPage.current !== page) {
    direction.current = pageOrder[page] >= pageOrder[prevPage.current] ? 1 : -1
    prevPage.current = page
    hasNavigated.current = true
  }

  const navigate = useCallback((next: View) => {
    setView(next)
    writePageToUrl(viewToPage(next))
  }, [])

  useEffect(() => {
    function onPopState() {
      setView(readPageFromUrl())
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        if (event.defaultPrevented || document.querySelector('dialog[open]')) return
        const index = Number(event.key) - 1
        if (index >= 0 && index < pages.length) {
          event.preventDefault()
          navigate(pages[index].id)
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [navigate])

  useLayoutEffect(() => {
    document.scrollingElement?.scrollTo({ top: 0, behavior: 'instant' })
  }, [view])

  useLayoutEffect(() => {
    document.title = pageTitles[page]
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#13110F')
  }, [page])

  function handleNavClick(event: MouseEvent<HTMLAnchorElement>, id: PageId) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return
    }
    event.preventDefault()
    navigate(id)
  }

  function handleNavKeyDown(event: KeyboardEvent<HTMLElement>, index: number) {
    let nextIndex = -1
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (index + 1) % pages.length
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (index - 1 + pages.length) % pages.length
    } else if (event.key === 'Home') {
      nextIndex = 0
    } else if (event.key === 'End') {
      nextIndex = pages.length - 1
    }
    if (nextIndex !== -1) {
      event.preventDefault()
      tabRefs.current[nextIndex]?.focus()
      navigate(pages[nextIndex].id)
    }
  }

  return (
    <div className={page === 'home' ? 'muse-shell is-home' : 'muse-shell'}>
      <a href="#main-content" className="skip-link">跳到主要内容</a>
      <main id="main-content" tabIndex={-1}>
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
            <HomePage onNavigate={navigate} />
          ) : page === 'subscriptions' ? (
            <SubscriptionsPage initialCreate={view === 'add-subscription'} />
          ) : page === 'todos' ? (
            <TodosPage initialCreate={view === 'add-todo'} />
          ) : page === 'schedule' ? (
            <SchedulePage initialCreate={view === 'add-reminder'} />
          ) : page === 'ledger' ? (
            <LedgerPage />
          ) : (
            <RouteErrorBoundary title="目标" onRetry={() => setGoalsRetryKey(key => key + 1)}>
              <Suspense fallback={<p className="p-4" role="status">加载目标中…</p>}>
                <GoalsPage />
              </Suspense>
            </RouteErrorBoundary>
          )}
        </motion.div>
      </main>
      <LayoutGroup id="muse-nav">
        <nav
          aria-label="主要"
          className="muse-nav"
        >
          <ul>
            {pages.map(({ id, name, Icon }, index) => {
              const active = page === id
              return (
                <li key={id}>
                  <a
                    ref={node => { tabRefs.current[index] = node }}
                    href={tabHref(id)}
                    aria-current={active ? 'page' : undefined}
                    onClick={event => handleNavClick(event, id)}
                    onKeyDown={event => handleNavKeyDown(event, index)}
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
                  </a>
                </li>
              )
            })}
          </ul>
        </nav>
      </LayoutGroup>
    </div>
  )
}
